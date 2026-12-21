import { appointmentInstants, appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import { linkedServiceTiming, type LinkedServiceTiming } from "./my-service-duties.js";
import type { Pool } from "pg";
import { calendarOccurrenceExists, cleanLocalDateTime, type Recurrence } from "../../calendar-occurrences.js";

import { calendarAppointmentAudienceSql } from "./appointment-audience.js";

type ServiceEventCalendarLink = {
  eventId: string;
  calendarId: string;
  calendarName: string;
  tags: unknown;
  appointmentId: string;
  title: string;
  originalStartAt: string;
  starts_at: string;
  recurrence: Recurrence | null;
  overrideStart: string | null;
  overrideEnd?: string | null;
  occurrenceEnd?: string | null;
  service?: LinkedServiceTiming;
  cancelled?: boolean;
  appointmentZone?: string | null;
  locationZone?: string | null;
  allDay: boolean;
  extra: boolean;
  signupGroup: { id: string; name: string } | null;
  publicSignup: { name: string; token: string } | null;
};

type EventCalendarExportFilter = { calendarIds: readonly string[]; from: string; to: string };

export async function loadServiceEventCalendarLinks(db: Pick<Pool, "query">, departmentId: string, eventId: string | null, userId: string, canViewGroupCalendars: boolean, canManageSignupGroups = false, exportFilter?: EventCalendarExportFilter) {
  const { rows } = await db.query<ServiceEventCalendarLink>(`
    WITH candidates AS (
      SELECT service_event_id AS event_id,appointment_id,occurrence_start
        FROM church_calendar_event_generations
       WHERE department_id=$1 AND service_event_id IS NOT NULL AND ($2::uuid IS NULL OR service_event_id=$2)
      UNION
      SELECT linked_event_id,id,starts_at FROM church_calendar_appointments
       WHERE department_id=$1 AND linked_event_id IS NOT NULL AND ($2::uuid IS NULL OR linked_event_id=$2)
      UNION
      SELECT CASE WHEN exception.overrides->>'linkedEventId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                  THEN (exception.overrides->>'linkedEventId')::uuid END, exception.appointment_id, exception.original_start
        FROM church_calendar_appointment_exceptions exception
        JOIN church_calendar_appointments appointment ON appointment.id=exception.appointment_id AND appointment.department_id=$1
       WHERE exception.overrides->>'linkedEventId' IS NOT NULL
         AND ($2::uuid IS NULL OR lower(exception.overrides->>'linkedEventId')=$2::uuid::text)
    )
    SELECT event.id AS "eventId",calendar.id AS "calendarId",calendar.name AS "calendarName",
           CASE WHEN jsonb_typeof(exception.overrides->'tags')='array'
                THEN exception.overrides->'tags' ELSE to_jsonb(appointment.tags) END AS tags,
           appointment.id AS "appointmentId",COALESCE(exception.overrides->>'title',appointment.title) AS title,
           to_char(candidate.occurrence_start,'YYYY-MM-DD"T"HH24:MI:SS') AS "originalStartAt",
           to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,appointment.recurrence,
           CASE WHEN jsonb_typeof(exception.overrides->'allDay')='boolean'
             THEN (exception.overrides->>'allDay')::boolean ELSE appointment.all_day END AS "allDay",
           appointment.time_zone AS "appointmentZone",department.time_zone AS "locationZone",
           ${!eventId && !exportFilter ? `jsonb_build_object(
             'service_date',to_char(event.event_date,'YYYY-MM-DD'),
             'service_start',to_char(event.start_time,'HH24:MI'),
             'service_end',to_char(event.end_time,'HH24:MI'),
             'service_all_day',event.is_all_day,
             'registration_time_zone',COALESCE(department.time_zone,'UTC')) AS service,
             event.cancelled_at IS NOT NULL AS cancelled,` : ""}
           ${!exportFilter ? `exception.overrides->>'endsAt' AS "overrideEnd",
             to_char(COALESCE(extra.ends_at,candidate.occurrence_start + (appointment.ends_at - appointment.starts_at)),
               'YYYY-MM-DD"T"HH24:MI:SS') AS "occurrenceEnd",` : ""}
           exception.overrides->>'startsAt' AS "overrideStart",extra.starts_at IS NOT NULL AS extra,
           CASE WHEN $5 AND smart_church_group_visible(signup_group.id,signup_group.department_id,$3)
             THEN jsonb_build_object('id',signup_group.id,'name',signup_group.name) END AS "signupGroup",
           CASE WHEN signup_group.status='active' AND signup_group.source_system IS NULL
                  AND signup_group.public_signup_enabled AND signup_group.public_signup_token IS NOT NULL
                  AND event.cancelled_at IS NULL AND calendar.scope<>'personal'
                  AND NOT appointment.internal_only AND COALESCE(exception.overrides->'internalOnly','false'::jsonb)<>'true'::jsonb
             THEN jsonb_build_object('name',CASE WHEN smart_church_group_visible(signup_group.id,signup_group.department_id,$3)
                     THEN signup_group.name ELSE 'Registration' END,'token',signup_group.public_signup_token) END AS "publicSignup"
      FROM candidates candidate
      JOIN service_events event ON event.department_id=$1 AND event.id=candidate.event_id
        AND ($2::uuid IS NULL OR event.id=$2)
      JOIN departments department ON department.id=event.department_id
      JOIN church_calendar_appointments appointment ON appointment.id=candidate.appointment_id AND appointment.department_id=event.department_id
      JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
      LEFT JOIN church_calendar_appointment_exceptions exception ON exception.appointment_id=appointment.id AND exception.original_start=candidate.occurrence_start
      LEFT JOIN church_calendar_extra_dates extra ON extra.appointment_id=appointment.id AND extra.starts_at=candidate.occurrence_start
      LEFT JOIN church_groups signup_group ON $2::uuid IS NOT NULL AND signup_group.department_id=appointment.department_id
        AND signup_group.status<>'archived'
        AND signup_group.id::text=(CASE WHEN exception.overrides ? 'signupGroupId' THEN exception.overrides->>'signupGroupId'
                                        ELSE appointment.signup_group_id::text END)
     WHERE appointment.archived_at IS NULL AND calendar.archived_at IS NULL
       AND ($6::uuid[] IS NULL OR calendar.id=ANY($6))
       AND ($7::date IS NULL OR (event.cancelled_at IS NULL AND event.event_date BETWEEN $7::date AND $8::date))
       AND (CASE WHEN exception.overrides ? 'linkedEventId' THEN lower(exception.overrides->>'linkedEventId')
                 ELSE appointment.linked_event_id::text END)=event.id::text
       AND NOT COALESCE(exception.cancelled,false)
       AND ${calendarAppointmentAudienceSql("$1", "$3", "$4")}
     ORDER BY candidate.occurrence_start,appointment.id`, [
    departmentId, eventId, userId, canViewGroupCalendars, canManageSignupGroups,
    exportFilter?.calendarIds ?? null, exportFilter?.from ?? null, exportFilter?.to ?? null,
  ]);
  return rows.filter(row => row.extra || calendarOccurrenceExists(row, row.originalStartAt));
}

export function calendarLinksForService(rows: readonly ServiceEventCalendarLink[]) {
  return rows.map(row => {
    const source = cleanLocalDateTime(row.overrideStart) ?? row.originalStartAt;
    const zone = !row.allDay && row.appointmentZone && canonicalTimeZone(row.appointmentZone);
    const end = row.allDay ? null : cleanLocalDateTime(row.overrideEnd ?? null) ?? cleanLocalDateTime(row.occurrenceEnd ?? null);
    const locationZone = canonicalTimeZone(row.locationZone) ?? "UTC";
    const range = zone && end ? appointmentInstants(source, end, zone) : null;
    const instant = range ?? (zone ? appointmentInstants(source, source, zone) : null);
    const startsAt = instant ? appointmentWallTime(Date.parse(instant.startsAtUtc), locationZone) : source;
    const endsAt = range ? appointmentWallTime(Date.parse(range.endsAtUtc), locationZone)
      : !zone && end && end >= source ? end : null;
    return {
      appointmentId: row.appointmentId, title: row.title, calendarName: row.calendarName,
      originalStartAt: row.originalStartAt, date: startsAt.slice(0, 10),
      time: row.allDay ? "" : startsAt.slice(11, 16),
      ...(endsAt ? { endDate: endsAt.slice(0,10), endTime: endsAt.slice(11,16) } : {}),
      ...(row.signupGroup ? { signupGroup: row.signupGroup } : {}),
      ...(row.publicSignup ? { publicSignup: row.publicSignup } : {}),
    };
  }).sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time) || a.title.localeCompare(b.title));
}

function scheduleIssue(row: ServiceEventCalendarLink) {
  if (!row.service) return null;
  const start = cleanLocalDateTime(row.overrideStart) ?? row.originalStartAt;
  const end = cleanLocalDateTime(row.overrideEnd) ?? cleanLocalDateTime(row.occurrenceEnd);
  const zone = row.appointmentZone || row.service.registration_time_zone;
  const instants = !row.allDay && end ? appointmentInstants(start, end, zone) : null;
  const kind = row.cancelled ? "cancelled" : linkedServiceTiming(row.service, start, row.allDay, instants).mismatch;
  if (!kind) return null;
  const local = instants ? appointmentWallTime(Date.parse(instants.startsAtUtc), row.service.registration_time_zone) : start;
  const localEnd = instants ? appointmentWallTime(Date.parse(instants.endsAtUtc), row.service.registration_time_zone) : null;
  return { kind, target: { kind, calendarName: row.calendarName,
    end: localEnd?.slice(0,16), appointmentId: row.appointmentId, originalStartAt: row.originalStartAt,
    date: local.slice(0,10), time: row.allDay ? "" : local.slice(11,16), title: row.title } };
}

export function buildServiceEventCalendarIndex(occurrences: readonly ServiceEventCalendarLink[]) {
  const calendarNames = new Map<string, string>();
  const links = new Map<string, { eventId: string; calendarId: string; tags: Map<string, string> }>();
  type Target = NonNullable<ReturnType<typeof scheduleIssue>>["target"];
  const scheduleIssues = new Map<string, { eventId: string; calendarId: string; kind: string; tags: string[]; targets: Target[] }>();
  for (const row of occurrences) {
    const { eventId, calendarId, calendarName, tags } = row;
    const issue = scheduleIssue(row);
    if (issue) {
      const labels = Array.isArray(tags) ? tags.filter((tag): tag is string => typeof tag === "string").sort() : [];
      const key = JSON.stringify([eventId, calendarId, issue.kind, labels]);
      const group = scheduleIssues.get(key) ?? { eventId, calendarId, kind: issue.kind, tags: labels, targets: [] as Target[] };
      group.targets.push(issue.target);
      scheduleIssues.set(key, group);
    }
    calendarNames.set(calendarId, calendarName);
    const key = eventId + ":" + calendarId;
    const link = links.get(key) ?? { eventId, calendarId, tags: new Map<string, string>() };
    if (Array.isArray(tags)) {
      for (const tag of tags) {
        if (typeof tag !== "string") continue;
        const label = tag.trim();
        const tagKey = label.toLowerCase();
        if (label && !link.tags.has(tagKey)) link.tags.set(tagKey, label);
      }
    }
    links.set(key, link);
  }
  return {
    scheduleIssues: [...scheduleIssues.values()],
    calendars: Array.from(calendarNames, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    links: Array.from(links.values(), ({ eventId, calendarId, tags }) => ({
      eventId, calendarId, tags: [...tags.values()].sort((a, b) => a.localeCompare(b)),
    })),
  };
}

export async function searchCalendarEvents(pool: Pick<Pool, "query">, departmentId: string, q: string, offset: number, selected: string) {
  const page = await pool.query(
    `SELECT id,title,event_date::text,to_char(start_time,'HH24:MI') AS time,location,cancelled_at IS NOT NULL AS cancelled FROM service_events
     WHERE department_id=$1 AND strpos(lower(title || ' ' || location || ' ' || event_date::text || ' ' || to_char(start_time,'HH24:MI')),lower($2)) > 0
     ORDER BY event_date DESC,start_time,title,id LIMIT 51 OFFSET $3`, [departmentId, q.trim(), Number(offset)]);
  const current = selected ? (await pool.query(
    `SELECT id,title,event_date::text,to_char(start_time,'HH24:MI') AS time,location,cancelled_at IS NOT NULL AS cancelled FROM service_events WHERE department_id=$1 AND id::text=$2`, [departmentId, selected])).rows[0] : null;
  return { items: page.rows.slice(0, 50), more: page.rows.length > 50, current: current ?? null };
}
