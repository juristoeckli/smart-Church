import type { PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import type { WebsiteCalendarReference } from "./website-calendar-occurrences.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const wallFormat = 'YYYY-MM-DD"T"HH24:MI:SS';

export type WebsiteCalendarTopicChoice = { key: string; name: string };

export function normalizeWebsiteCalendarTopicKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  return key && key.length <= 40 && !/[,\x00-\x1f\x7f]/.test(key) ? key : null;
}

export function isWebsiteCalendarTopicKey(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsiteCalendarTopicKey(value) === value;
}

export async function readWebsiteCalendarTopicChoices(
  client: PoolClient, departmentId: string, approvedKeys: readonly string[],
): Promise<WebsiteCalendarTopicChoice[]> {
  const keys = [...new Set(approvedKeys.filter(isWebsiteCalendarTopicKey))];
  if (!keys.length) return [];
  const { rows } = await client.query<WebsiteCalendarTopicChoice>(
    `SELECT tag_key AS key,name FROM church_calendar_tag_definitions
        WHERE department_id=$1 AND tag_key=ANY($2::text[])`,
    [departmentId, keys],
  );
  const active = new Map(rows.map(row => [row.key, row]));
  return keys.flatMap(key => active.get(key) ?? []);
}

/** The caller supplies exact occurrences already authorized for public display in the same read transaction. */
export async function readWebsiteCalendarOccurrenceTopicKeys(
  client: PoolClient, departmentId: string, occurrences: readonly WebsiteCalendarReference[], approvedKeys: readonly string[],
): Promise<Map<string, string[]>> {
  const references = new Map<string, WebsiteCalendarReference>();
  for (const occurrence of occurrences) {
    const { originalStart } = occurrence;
    if (!uuid.test(occurrence.appointmentId) || cleanLocalDateTime(originalStart) !== originalStart) continue;
    const appointmentId = occurrence.appointmentId.toLowerCase();
    references.set(appointmentId + ":" + originalStart, { appointmentId, originalStart });
  }
  if (!references.size) return new Map();
  const active = (await readWebsiteCalendarTopicChoices(client, departmentId, approvedKeys)).map(choice => choice.key);
  if (!active.length) return new Map();

  const selected = [...references.values()];
  const { rows } = await client.query<WebsiteCalendarReference & { tags: unknown[] }>(
    `SELECT appointment.id AS "appointmentId",to_char(reference.original_start,'${wallFormat}') AS "originalStart",
              CASE WHEN jsonb_typeof(exception.overrides->'tags')='array' THEN exception.overrides->'tags'
                   ELSE to_jsonb(appointment.tags) END AS tags
         FROM unnest($2::uuid[],$3::timestamp[]) AS reference(appointment_id,original_start)
         JOIN church_calendar_appointments appointment ON appointment.id=reference.appointment_id AND appointment.department_id=$1
         JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
         JOIN departments site ON site.id=calendar.department_id
         LEFT JOIN church_calendar_appointment_exceptions exception
           ON exception.appointment_id=appointment.id AND exception.original_start=reference.original_start
        WHERE calendar.scope='community' AND calendar.archived_at IS NULL AND 'church-calendar'=ANY(site.enabled_modules)
          AND appointment.archived_at IS NULL AND NOT appointment.internal_only
          AND NOT COALESCE(exception.cancelled,false) AND (exception.overrides->'internalOnly') IS DISTINCT FROM 'true'::jsonb
          AND EXISTS (SELECT 1 FROM church_calendar_public_feeds feed
            WHERE feed.department_id=calendar.department_id AND feed.calendar_id=calendar.id AND feed.revoked_at IS NULL)`,
    [departmentId, selected.map(row => row.appointmentId), selected.map(row => row.originalStart)],
  );

  return new Map(rows.map(row => {
    const keys = new Set(row.tags.map(normalizeWebsiteCalendarTopicKey));
    return [row.appointmentId + ":" + row.originalStart, active.filter(key => keys.has(key))];
  }));
}
