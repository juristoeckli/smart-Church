import type { PoolClient } from "pg";
import { customFieldVisibilities } from "./field-privacy.js";

type NoteRow = Record<string, unknown>;
type Db = Pick<PoolClient, "query">;
export const peopleNoteVisibilityPayloadVersion = 8;
export const peopleNoteVisibilityAdapterVersion = "16";
export const legacyNoteVisibility = "people_managers";
const invalid = "People Records snapshot rows for notes are invalid.";
const foreign = "A People Records note refers to a missing or out-of-location contact or record.";
const legacyOmission = "The incoming standby snapshot omits existing People Records note audiences.";
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const actorIds = ["created_by", "edited_by", "archived_by", "created_actor_id", "edited_actor_id", "archived_actor_id"] as const;
const actorNames = ["created_actor_name", "edited_actor_name", "archived_actor_name"] as const;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuidPattern.test(value);
}

function text(value: unknown): value is string {
  return typeof value === "string" && !/[\x00\p{Cs}]/u.test(value);
}

function timestamp(value: unknown) {
  if (value instanceof Date) return Number.isFinite(value.getTime());
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}(?:\d{3})?Z$/.test(value)) return false;
  const millis = value.slice(0, 23) + "Z";
  const parsed = new Date(millis);
  return Number.isFinite(parsed.getTime()) && millis === parsed.toISOString();
}

export function validatePeopleNoteRows(rows: readonly NoteRow[], version: number) {
  const ids = new Set<string>();
  for (const row of rows) {
    if (!isUuid(row.id) || ids.has(row.id) || !isUuid(row.contact_id) || !text(row.body)
      || Array.from(row.body).length < 1 || Array.from(row.body).length > 4000
      || typeof row.revision !== "number" || !Number.isInteger(row.revision) || row.revision < 1 || row.revision > 2_147_483_647
      || !timestamp(row.created_at) || (row.edited_at !== null && !timestamp(row.edited_at))
      || (row.archived_at !== null && !timestamp(row.archived_at))
      || actorIds.some(field => row[field] !== null && !isUuid(row[field]))
      || actorNames.some(field => row[field] !== null && !text(row[field]))
      || (version >= peopleNoteVisibilityPayloadVersion && !customFieldVisibilities.some(value => value === row.visibility))) throw new Error(invalid);
    ids.add(row.id);
  }
}

export function peopleNoteWithDefaultVisibility(row: NoteRow) {
  return Object.hasOwn(row, "visibility") ? row : { ...row, visibility: legacyNoteVisibility };
}

/** The Core snapshot must carry each note's contact in the same source location. */
export function assertPeopleNoteDependencies(rows: readonly NoteRow[], sourceDepartmentId: string, contacts: unknown) {
  if (!rows.length) return;
  const needed = new Set(rows.map(row => row.contact_id));
  const seen = new Set<unknown>();
  for (const row of Array.isArray(contacts) ? contacts : []) {
    if (!row || typeof row !== "object" || !needed.has(row.id)) continue;
    if (row.department_id !== sourceDepartmentId || seen.has(row.id)) throw new Error(foreign);
    seen.add(row.id);
  }
  if (seen.size !== needed.size) throw new Error(foreign);
}

/** IDs are globally unique; an incoming note must never claim another location's records. */
export async function checkPeopleNoteScope(client: Db, departmentId: string, rows: readonly NoteRow[]) {
  if (!rows.length) return;
  const { rowCount } = await client.query(`
    SELECT 1 FROM contacts WHERE id=ANY($2::uuid[]) AND department_id<>$1
    UNION ALL SELECT 1 FROM people_record_private_notes WHERE id=ANY($3::uuid[]) AND department_id<>$1 LIMIT 1`,
    [departmentId, [...new Set(rows.map(row => row.contact_id))], rows.map(row => row.id)]);
  if (rowCount) throw new Error(foreign);
}

/** A pre-v8 peer cannot describe the wider private-people audience, including archived notes. */
export async function protectPeopleNoteVisibility(client: Db, departmentId: string, version: number) {
  if (version >= peopleNoteVisibilityPayloadVersion) return;
  const { rowCount } = await client.query(
    "SELECT 1 FROM people_record_private_notes WHERE department_id=$1 AND visibility='private_people' LIMIT 1", [departmentId]);
  if (rowCount) throw new Error(legacyOmission);
}
