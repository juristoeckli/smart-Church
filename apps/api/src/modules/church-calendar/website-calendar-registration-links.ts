import type { PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import {
  publicRegistrationWindow, registrationStateSql, registrationTimeZoneJoinSql, registrationTimeZoneSql,
  type PublicRegistrationWindow,
} from "../../event-registration-window.js";
import { signupState } from "../community/signup-policy.js";
import type { WebsiteCalendarReference } from "./website-calendar-occurrences.js";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const wallFormat = 'YYYY-MM-DD"T"HH24:MI:SS';

export type RegistrationLinks = { groupHref: string | null; eventHref: string | null };
type NativeSignup = { groupId: string | null; eventId: string | null };
type AppointmentLinks = WebsiteCalendarReference & NativeSignup;

function asUuid(value: unknown) {
  return typeof value === "string" && uuid.test(value) ? value.toLowerCase() : null;
}

function occurrenceKey({ appointmentId, originalStart }: WebsiteCalendarReference) {
  return appointmentId + ":" + originalStart;
}

async function readGroupHrefs(client: PoolClient, departmentId: string, groupIds: string[], clock: Date) {
  const hrefs = new Map<string, string>();
  if (!groupIds.length) return hrefs;

  const { rows: [schema] } = await client.query<{ ready: boolean }>(
    `SELECT count(*)=2 AS ready FROM pg_attribute
      WHERE attrelid=to_regclass('public.group_signup_forms') AND NOT attisdropped AND attname IN ('opens_at','closes_at')`,
  );
  if (!schema?.ready) return hrefs;

  const { rows } = await client.query<{ id: string; token: string; opensAt: Date | null; closesAt: Date | null }>(
    `SELECT groups.id,groups.public_signup_token AS token,form.opens_at AS "opensAt",form.closes_at AS "closesAt"
         FROM church_groups groups LEFT JOIN group_signup_forms form
           ON form.department_id=groups.department_id AND form.group_id=groups.id
        WHERE groups.department_id=$1 AND groups.id=ANY($2::uuid[]) AND groups.status='active'
          AND groups.source_system IS NULL AND groups.public_signup_enabled AND groups.public_signup_token IS NOT NULL
          AND (groups.visibility IS NULL OR groups.visibility='public')`,
    [departmentId, groupIds],
  );
  for (const row of rows) {
    const token = asUuid(row.token);
    if (token && signupState(row.opensAt, row.closesAt, clock.getTime()) === "open") hrefs.set(row.id, "/join-group/" + token);
  }
  return hrefs;
}

async function readEventHrefs(client: PoolClient, departmentId: string, eventIds: string[]) {
  const hrefs = new Map<string, string>();
  if (!eventIds.length) return hrefs;
  const { rows } = await client.query<PublicRegistrationWindow & { id: string; token: string }>(
    `SELECT event.id,event.registration_token AS token,${registrationStateSql} AS registration_state,
              ${registrationTimeZoneSql} AS registration_time_zone,event.registration_opens_at,event.registration_closes_at,
              event.registration_waitlist_mode,event.registration_capacity,
              CASE WHEN event.registration_waitlist_mode='disabled' AND event.registration_capacity IS NOT NULL
                THEN (SELECT count(*)::int FROM event_registrations attendee WHERE attendee.event_id=event.id AND attendee.status='registered')
                ELSE 0 END AS registered_count
         FROM service_events event ${registrationTimeZoneJoinSql}
        WHERE event.department_id=$1 AND event.id=ANY($2::uuid[]) AND event.source_system IS NULL
          AND event.cancelled_at IS NULL AND event.registration_enabled AND event.registration_token IS NOT NULL`,
    [departmentId, eventIds],
  );
  for (const row of rows) {
    const token = asUuid(row.token);
    if (token && publicRegistrationWindow(row).registrationState === "open") hrefs.set(row.id, "/register/" + token);
  }
  return hrefs;
}

/** Resolve form links after the caller has cleared the website content for publication. */
export async function readWebsiteCalendarDirectRegistrationLinks(
  client: PoolClient, departmentId: string, entries: readonly (NativeSignup & { key: string })[], clock: Date,
): Promise<Map<string, RegistrationLinks>> {
  const result = new Map<string, RegistrationLinks>();
  const links = entries.map(row => ({ ...row, groupId: asUuid(row.groupId), eventId: asUuid(row.eventId) }));
  const groupIds = [...new Set(links.flatMap(row => row.groupId === null ? [] : [row.groupId]))];
  const eventIds = [...new Set(links.flatMap(row => row.eventId === null ? [] : [row.eventId]))];
  const groups = await readGroupHrefs(client, departmentId, groupIds, clock);
  const events = await readEventHrefs(client, departmentId, eventIds);
  for (const row of links) {
    const groupHref = row.groupId === null ? null : groups.get(row.groupId) ?? null;
    const eventHref = row.eventId === null ? null : events.get(row.eventId) ?? null;
    if (groupHref || eventHref) result.set(row.key, { groupHref, eventHref });
  }
  return result;
}

/** Resolve capabilities only for occurrences already cleared by the public page, in the caller's read transaction. */
export async function readWebsiteCalendarRegistrationLinks(
  client: PoolClient, departmentId: string, occurrences: readonly WebsiteCalendarReference[], clock: Date,
): Promise<Map<string, RegistrationLinks>> {
  const unique = new Map<string, WebsiteCalendarReference>();
  for (const occurrence of occurrences) {
    const appointmentId = asUuid(occurrence.appointmentId);
    const { originalStart } = occurrence;
    if (!appointmentId || cleanLocalDateTime(originalStart) !== originalStart) continue;
    const reference = { appointmentId, originalStart };
    unique.set(occurrenceKey(reference), reference);
  }
  const references = [...unique.values()];
  if (!references.length) return new Map();

  const { rows } = await client.query<AppointmentLinks>(
    `SELECT appointment.id AS "appointmentId",to_char(reference.original_start,'${wallFormat}') AS "originalStart",
              CASE WHEN exception.overrides ? 'signupGroupId' THEN exception.overrides->>'signupGroupId'
                   ELSE appointment.signup_group_id::text END AS "groupId",
              CASE WHEN exception.overrides ? 'linkedEventId' THEN exception.overrides->>'linkedEventId'
                   ELSE appointment.linked_event_id::text END AS "eventId"
         FROM unnest($2::uuid[],$3::timestamp[]) AS reference(appointment_id,original_start)
         JOIN church_calendar_appointments appointment ON appointment.id=reference.appointment_id AND appointment.department_id=$1
         JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
         JOIN departments site ON site.id=appointment.department_id
         LEFT JOIN church_calendar_appointment_exceptions exception
           ON exception.appointment_id=appointment.id AND exception.original_start=reference.original_start
        WHERE calendar.scope='community' AND calendar.archived_at IS NULL AND 'church-calendar'=ANY(site.enabled_modules)
          AND appointment.archived_at IS NULL AND NOT appointment.internal_only
          AND NOT COALESCE(exception.cancelled,false)
          AND (exception.overrides->'internalOnly') IS DISTINCT FROM 'true'::jsonb
          AND EXISTS (SELECT 1 FROM church_calendar_public_feeds feed
            WHERE feed.department_id=calendar.department_id AND feed.calendar_id=calendar.id AND feed.revoked_at IS NULL)`,
    [departmentId, references.map(row => row.appointmentId), references.map(row => row.originalStart)],
  );

  return readWebsiteCalendarDirectRegistrationLinks(client, departmentId, rows.map(row => ({ ...row, key: occurrenceKey(row) })), clock);
}
