export const eventCommunityCalendarTablesSql = `SELECT
  to_regclass('public.church_calendar_appointments') IS NOT NULL AND
  to_regclass('public.church_calendar_calendars') IS NOT NULL AS appointments,
  to_regclass('public.church_calendar_event_generations') IS NOT NULL AS generations`;

export function eventCommunityCalendarLinksSql(appointments: boolean, generations: boolean) {
  const select = `calendar.id AS calendar_id, calendar.name AS calendar_name`;
  const community = `JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id
    AND calendar.department_id=appointment.department_id AND calendar.scope='community' AND calendar.archived_at IS NULL
    WHERE appointment.department_id=$1 AND appointment.archived_at IS NULL`;
  const direct = `SELECT DISTINCT appointment.linked_event_id AS event_id, ${select}
    FROM church_calendar_appointments appointment JOIN relevant_events e ON e.event_id=appointment.linked_event_id
    ${community}`;
  const generated = `SELECT generation.service_event_id AS event_id, ${select}
    FROM church_calendar_event_generations generation JOIN relevant_events e ON e.event_id=generation.service_event_id
    JOIN church_calendar_appointments appointment ON appointment.id=generation.appointment_id
      AND appointment.department_id=generation.department_id ${community}`;
  return !appointments ? "SELECT NULL::uuid AS event_id, NULL::uuid AS calendar_id, NULL::text AS calendar_name WHERE false"
    : generations ? `${direct} UNION ${generated}` : direct;
}
