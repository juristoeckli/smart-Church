import type { PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import { publicHttpsUrl } from "./website-calendar-occurrences.js";
import { isWebsiteCalendarTopicKey } from "./website-calendar-topics.js";

type Db = Pick<PoolClient, "query">;
type Row = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const wall = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{6}$/;
const instant = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
export const websiteCalendarManualScopeError = "A standalone Website Calendar appointment references registration at another location.";

function validTime(value: unknown, pattern: RegExp): value is string {
  return typeof value === "string" && pattern.test(value) && !value.startsWith("0000-") && cleanLocalDateTime(value) !== null;
}

function plainText(value: unknown, maxLength: number, multiline = false): value is string {
  return typeof value === "string" && value.trim() === value && [...value].length <= maxLength
    && !/\p{Cc}/u.test(multiline ? value.replace(/[\t\n]/g, "") : value);
}

function optionalId(value: unknown) {
  return value === null || (typeof value === "string" && uuid.test(value));
}

export function validateWebsiteCalendarManualSnapshot(rows: Row[]) {
  if (rows.length > 100_000 || new Set(rows.map(row => row.id)).size !== rows.length || rows.some(row => {
    const { id, revision, title, description, place, url, all_day, starts_at, ends_at, topic_keys,
      group_id, event_id, published_at } = row;
    return typeof id !== "string" || !uuid.test(id)
      || typeof revision !== "number" || !Number.isInteger(revision) || revision <= 0 || revision > 2_147_483_647
      || !plainText(title, 160) || !plainText(description, 2000, true) || !plainText(place, 200)
      || (url !== null && (typeof url !== "string" || url.length > 2000 || publicHttpsUrl(url) !== url))
      || typeof all_day !== "boolean" || !validTime(starts_at, wall) || !validTime(ends_at, wall) || starts_at >= ends_at
      || (all_day && (!starts_at.endsWith(" 00:00:00.000000") || !ends_at.endsWith(" 00:00:00.000000")))
      || !Array.isArray(topic_keys) || topic_keys.length > 100 || new Set(topic_keys).size !== topic_keys.length
      || !topic_keys.every(isWebsiteCalendarTopicKey) || !optionalId(group_id) || !optionalId(event_id)
      || (published_at !== null && (!title || !validTime(published_at, instant)));
  })) throw new Error("The standalone Website Calendar snapshot has invalid or duplicate appointments.");
}

export async function assertWebsiteCalendarManualReferences(db: Db, departmentId: string, rows: Row[]) {
  const groups = [...new Set(rows.flatMap(row => typeof row.group_id === "string" ? [row.group_id] : []))];
  const events = [...new Set(rows.flatMap(row => typeof row.event_id === "string" ? [row.event_id] : []))];
  if (!groups.length && !events.length) return;
  // Deleted references remain available to the same-location editor. The visitor resolver never turns them into actions.
  const foreign = await db.query(`
    SELECT 1 FROM church_groups WHERE id=ANY($2::uuid[]) AND department_id<>$1
    UNION ALL SELECT 1 FROM service_events WHERE id=ANY($3::uuid[]) AND department_id<>$1
    LIMIT 1`, [departmentId, groups, events]);
  if (foreign.rowCount) throw new Error(websiteCalendarManualScopeError);
}

export async function protectExistingWebsiteCalendarManualAppointments(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM church_calendar_website_manual_appointments WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (result.rowCount) throw new Error("The older Church Calendar snapshot omits this location’s standalone Website Calendar appointments.");
}
