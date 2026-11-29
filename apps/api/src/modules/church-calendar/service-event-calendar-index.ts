import type { Pool } from "pg";
import { calendarOccurrenceExists, type Recurrence } from "../../calendar-occurrences.js";

type ServiceEventCalendarLink = {
  eventId: string;
  calendarId: string;
  calendarName: string;
  appointmentId: string;
  title: string;
  originalStartAt: string;
  starts_at: string;
  recurrence: Recurrence | null;
  overrideStart: string | null;
  extra: boolean;
};

export async function loadServiceEventCalendarLinks(db: Pick<Pool, "query">, departmentId: string, eventId: string | null, userId: string, canViewGroupCalendars: boolean) {
  const { rows } = await db.query<ServiceEventCalendarLink>(`
    WITH candidates AS (
      SELECT service_event_id AS event_id,appointment_id,occurrence_start
        FROM church_calendar_event_generations
       WHERE department_id=$1 AND service_event_id IS NOT NULL AND ($2::uuid IS NULL OR service_event_id=$2)
      UNION
      SELECT linked_event_id,id,starts_at FROM church_calendar_appointments
       WHERE department_id=$1 AND linked_event_id IS NOT NULL AND ($2::uuid IS NULL OR linked_event_id=$2)
      UNION
      SELECT CASE WHEN exception.overrides->>'linkedEventId' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
                  THEN (exception.overrides->>'linkedEventId')::uuid END, exception.appointment_id, exception.original_start
        FROM church_calendar_appointment_exceptions exception
        JOIN church_calendar_appointments appointment ON appointment.id=exception.appointment_id AND appointment.department_id=$1
       WHERE exception.overrides->>'linkedEventId' IS NOT NULL
         AND ($2::uuid IS NULL OR exception.overrides->>'linkedEventId'=$2::uuid::text)
    )
    SELECT event.id AS "eventId",calendar.id AS "calendarId",calendar.name AS "calendarName",
           appointment.id AS "appointmentId",COALESCE(exception.overrides->>'title',appointment.title) AS title,
           to_char(candidate.occurrence_start,'YYYY-MM-DD"T"HH24:MI:SS') AS "originalStartAt",
           to_char(appointment.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,appointment.recurrence,
           exception.overrides->>'startsAt' AS "overrideStart",extra.starts_at IS NOT NULL AS extra
      FROM candidates candidate
      JOIN service_events event ON event.department_id=$1 AND event.id=candidate.event_id
        AND ($2::uuid IS NULL OR event.id=$2)
      JOIN church_calendar_appointments appointment ON appointment.id=candidate.appointment_id AND appointment.department_id=event.department_id
      JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
      LEFT JOIN church_calendar_appointment_exceptions exception ON exception.appointment_id=appointment.id AND exception.original_start=candidate.occurrence_start
      LEFT JOIN church_calendar_extra_dates extra ON extra.appointment_id=appointment.id AND extra.starts_at=candidate.occurrence_start
     WHERE appointment.archived_at IS NULL AND calendar.archived_at IS NULL
       AND (CASE WHEN exception.overrides ? 'linkedEventId' THEN exception.overrides->>'linkedEventId'
                 ELSE appointment.linked_event_id::text END)=event.id::text
       AND NOT COALESCE(exception.cancelled,false)
       AND (calendar.scope='community' OR calendar.owner_user_id=$3 OR (calendar.scope='group' AND ($4 OR EXISTS (
         SELECT 1 FROM department_memberships membership JOIN group_members member ON member.contact_id=membership.contact_id
          WHERE membership.user_id=$3 AND membership.department_id=$1 AND member.group_id=calendar.group_id AND member.status='active'
       ))))
     ORDER BY candidate.occurrence_start,appointment.id`, [departmentId, eventId, userId, canViewGroupCalendars]);
  return rows.filter(row => row.extra || calendarOccurrenceExists(row, row.originalStartAt));
}

export function buildServiceEventCalendarIndex(occurrences: readonly ServiceEventCalendarLink[]) {
  const calendarNames = new Map<string, string>();
  const calendarsByEvent = new Map<string, Set<string>>();
  for (const { eventId, calendarId, calendarName } of occurrences) {
    calendarNames.set(calendarId, calendarName);
    const calendarIds = calendarsByEvent.get(eventId) ?? new Set<string>();
    calendarIds.add(calendarId);
    calendarsByEvent.set(eventId, calendarIds);
  }
  return {
    calendars: Array.from(calendarNames, ([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)),
    links: Array.from(calendarsByEvent, ([eventId, calendarIds]) =>
      Array.from(calendarIds, calendarId => ({ eventId, calendarId }))).flat(),
  };
}
