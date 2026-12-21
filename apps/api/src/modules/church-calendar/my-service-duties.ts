import { identifiableAssignmentSql } from "../churchtools-sync/visible-staffing.js";
export { staffingPrivacyLabels } from "../churchtools-sync/visible-staffing.js";
import { appointmentWallTime } from "../../calendar-time.js";

export type LinkedServiceTiming = {
  service_date: string; service_start: string; service_end: string | null;
  service_all_day: boolean; registration_time_zone: string;
};

export function linkedServiceTiming(event: LinkedServiceTiming, occurrence: string, allDay: boolean,
  instants: { startsAtUtc: string; endsAtUtc: string } | null) {
  const zone = event.registration_time_zone;
  const localStart = instants ? appointmentWallTime(Date.parse(instants.startsAtUtc),zone) : occurrence;
  const localEnd = instants ? appointmentWallTime(Date.parse(instants.endsAtUtc),zone) : null;
  const dateChanged = localStart.slice(0,10) !== event.service_date;
  const endDate = event.service_end && event.service_end < event.service_start
    ? new Date(Date.parse(event.service_date + "T00:00:00Z") + 86400000).toISOString().slice(0,10)
    : event.service_date;
  const timeChanged = allDay !== event.service_all_day || (!allDay && (!localEnd
    || event.service_start !== localStart.slice(11,16)
    || (event.service_end !== null && endDate + "T" + event.service_end !== localEnd.slice(0,16))));
  return {
    date: event.service_date, timeZone: zone,
    start: event.service_all_day ? null : event.service_start,
    end: event.service_all_day ? null : event.service_end,
    mismatch: dateChanged ? "date" : timeChanged ? "time" : null,
  };
}

export type CalendarDuty = { name: string; status: "accepted" | "declined" | "pending" };

// Correlated with the linked event, scoped to the signed-in department member.
export const myServiceDutiesSql = `(
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'name',trim(slot.item->>'name'),
    'status',COALESCE(response.status,slot.item->>'sourceResponseStatus','pending')
  ) ORDER BY slot.ordinal),'[]'::jsonb)
  FROM department_memberships viewer
  JOIN contacts person ON person.id=viewer.contact_id AND person.department_id=viewer.department_id AND person.archived_at IS NULL
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array'
    THEN event.positions ELSE '[]'::jsonb END) WITH ORDINALITY slot(item,ordinal)
  LEFT JOIN event_position_responses response ON response.event_id=event.id
    AND response.position_index=slot.ordinal-1 AND response.contact_id=person.id
  WHERE viewer.department_id=event.department_id AND viewer.user_id=$3
    AND event.cancelled_at IS NULL AND lower(slot.item->>'contactId')=person.id::text
    AND ${identifiableAssignmentSql("slot.item", "$4", "$5")}
    AND NULLIF(trim(slot.item->>'name'),'') IS NOT NULL
)`;
