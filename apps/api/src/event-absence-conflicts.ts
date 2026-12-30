import { lastDutyDate } from "./volunteer-availability-sql.js";
import type { Pool, PoolClient } from "pg";
import { dutyFeedStatusSql, identifiableAssignmentSql } from "./modules/churchtools-sync/visible-staffing.js";
import { concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel } from "./modules/churchtools-sync/event-assignee.js";
import { canonicalTimeZone } from "./calendar-time.js";
import { volunteerEventWindow } from "./volunteer-absence-time.js";

type Period = { absenceStartsOn: string; absenceEndsOn: string; absenceStartsAtUtc: string | null; absenceEndsAtUtc: string | null; reason: string | null };
type DutyConflict = {
  calendarKey?: string; contactId: string; eventId: string; eventDate: string; eventTitle: string; isAllDay: boolean; startTime: string | null; endTime: string | null;
  location: string | null; room: string | null; role: string; category: string | null; personName: string;
  roleNumber: number; responseStatus: string; periods: Period[] | null;
};

export async function readDutyConflicts(db: Pool | PoolClient, departmentId: string, from: string, to: string,
  { eventId, dayKey, calendarKeys, role, response, category, q, calendar, limit, offset, overnightOnly = false, dutiesOnly = false }: { dutiesOnly?: boolean; overnightOnly?: boolean; calendarKeys?: string[]; response?: "pending" | "accepted" | "assigned"; role?: string; eventId?: string; dayKey?: string; category?: string; q?: string; calendar: boolean; limit: number | null; offset: number }) {
  const { rows: timedEvents } = await db.query<{ id: string; date: string; allDay: boolean; from: string | null; to: string | null; zone: string }>(`
    SELECT event.id,event.event_date::text AS date,event.is_all_day AS "allDay",
           to_char(event.start_time,'HH24:MI:SS') AS "from",to_char(event.end_time,'HH24:MI:SS') AS "to",location.time_zone AS zone
      FROM service_events event
      JOIN departments location ON location.id=event.department_id
     WHERE event.department_id=$1 AND event.cancelled_at IS NULL AND event.event_date BETWEEN $2::date AND $3::date
       AND ($4::uuid IS NULL OR event.id=$4)
       ${overnightOnly ? `AND ${lastDutyDate("event")} > event.event_date` : ""}
       AND EXISTS (SELECT 1 FROM event_volunteer_absences absence WHERE absence.department_id=$1
         AND absence.starts_at IS NOT NULL
         AND absence.starts_at < ((${lastDutyDate("event")} + 1)::timestamp AT TIME ZONE location.time_zone)
         AND absence.ends_at > (event.event_date::timestamp AT TIME ZONE location.time_zone)
         AND EXISTS (SELECT 1 FROM jsonb_array_elements(event.positions) AS assigned(role)
           WHERE assigned.role->>'contactId'=absence.contact_id::text))`,
    [departmentId, from, to, eventId ?? null]);
  const windows = timedEvents.flatMap(event => {
    const zone = canonicalTimeZone(event.zone);
    if (!zone) return [];
    const window = volunteerEventWindow(event.date, event.allDay, event.from, event.to, zone);
    return window.startsAtUtc ? [{ id: event.id, starts_at: window.startsAtUtc, ends_at: window.endsAtUtc }] : [];
  });
  const result = await db.query<DutyConflict>(
    `SELECT CASE WHEN $16::text[] IS NOT NULL THEN encode(sha256(convert_to($1::uuid::text || ':' || person.id::text || ':' || event.event_date::text,'UTF8')),'hex') END AS "calendarKey",
            event.id AS "eventId",event.event_date::text AS "eventDate",event.title AS "eventTitle",
            event.is_all_day AS "isAllDay",event.location,event.room,
            CASE WHEN NOT event.is_all_day THEN to_char(event.start_time,'HH24:MI') END AS "startTime",
            CASE WHEN NOT event.is_all_day THEN to_char(event.end_time,'HH24:MI') END AS "endTime",
            role_item.value->>'name' AS role,NULLIF(trim(role_item.value->>'category'),'') AS category,role_item.position_number::int AS "roleNumber",person.id AS "contactId",concat_ws(' ',person.first_name,person.last_name) AS "personName",
            ${dutyFeedStatusSql("role_item.value")} AS "responseStatus",absence.id AS "absenceId",absence.starts_on::text AS "absenceStartsOn",
            absence.ends_on::text AS "absenceEndsOn",absence.reason,
            absence.starts_at AS "absenceStartsAtUtc",absence.ends_at AS "absenceEndsAtUtc", absence.periods
       FROM service_events event
       JOIN departments location ON location.id=event.department_id
       CROSS JOIN LATERAL jsonb_array_elements(event.positions) WITH ORDINALITY AS role_item(value,position_number)
       JOIN contacts person ON person.department_id=event.department_id
        AND ${identifiableAssignmentSql("role_item.value", "$10", "$11")}
        AND person.id::text=role_item.value->>'contactId' AND person.archived_at IS NULL
       LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=(role_item.position_number-1)::int AND response.contact_id=person.id
       LEFT JOIN jsonb_to_recordset($5::jsonb) AS event_window(id uuid,starts_at timestamptz,ends_at timestamptz) ON event_window.id=event.id
       JOIN LATERAL (
         SELECT matched.*,
           json_agg(json_build_object('absenceStartsOn',starts_on::text,'absenceEndsOn',ends_on::text,
             'absenceStartsAtUtc',starts_at,'absenceEndsAtUtc',ends_at,'reason',reason))
             FILTER (WHERE $9::boolean) OVER (ORDER BY starts_on,ends_on,starts_at,ends_at,id
               ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING) AS periods
         FROM (
         SELECT personal.id,personal.starts_on,personal.ends_on,personal.reason,NULL::timestamptz AS starts_at,NULL::timestamptz AS ends_at
           FROM event_person_absences personal
          WHERE personal.department_id=event.department_id AND personal.contact_id=person.id AND personal.status='active'
            AND event.event_date <= personal.ends_on AND ${lastDutyDate("event")} >= personal.starts_on
         UNION ALL
         SELECT volunteer.id,
                COALESCE((volunteer.starts_at AT TIME ZONE location.time_zone)::date,volunteer.starts_on),
                COALESCE(((volunteer.ends_at - interval '1 microsecond') AT TIME ZONE location.time_zone)::date,volunteer.ends_on),
                NULL::text,volunteer.starts_at,volunteer.ends_at
           FROM event_volunteer_absences volunteer
          WHERE volunteer.department_id=event.department_id AND volunteer.contact_id=person.id
            AND ((volunteer.starts_at IS NULL AND event.event_date <= volunteer.ends_on AND ${lastDutyDate("event")} >= volunteer.starts_on
              AND NOT EXISTS (
              SELECT 1 FROM event_person_absences personal WHERE personal.department_id=volunteer.department_id
                AND personal.contact_id=volunteer.contact_id AND personal.status='active'
                AND personal.starts_on=volunteer.starts_on AND personal.ends_on=volunteer.ends_on
            )) OR (volunteer.starts_at IS NOT NULL AND volunteer.ends_at>event_window.starts_at
              AND (CASE WHEN event_window.ends_at IS NULL THEN volunteer.starts_at<=event_window.starts_at
                ELSE volunteer.starts_at<event_window.ends_at END)))
         ) matched
         ORDER BY starts_on,ends_on,starts_at,ends_at,id
         LIMIT CASE WHEN $9::boolean OR $17::boolean THEN 1 END
       ) absence ON true
      WHERE event.department_id=$1 AND event.cancelled_at IS NULL AND event.event_date BETWEEN $2::date AND $3::date
        AND ($12::uuid IS NULL OR event.id=$12)
        ${overnightOnly ? `AND ${lastDutyDate("event")} > event.event_date AND absence.starts_on > event.event_date` : ""}
        AND ($4::text IS NULL OR lower(trim(role_item.value->>'category'))=lower($4))
        AND (NOT $9::boolean OR ${dutyFeedStatusSql("role_item.value")} <> 'declined')
        AND ($15::text IS NULL OR ${dutyFeedStatusSql("role_item.value")}=$15)
        AND ($14::text IS NULL OR lower(trim(role_item.value->>'name'))=lower($14))
        AND ($16::text[] IS NULL OR encode(sha256(convert_to($1::uuid::text || ':' || person.id::text || ':' || event.event_date::text,'UTF8')),'hex')=ANY($16))
        AND ($13::text IS NULL OR encode(sha256(convert_to($1::uuid::text || ':' || person.id::text || ':' || $2::date::text,'UTF8')),'hex')=$13)
        AND ($6::text IS NULL OR strpos(lower(concat_ws(' ',person.first_name,person.last_name)),lower($6))>0
          OR (NOT $9::boolean AND (strpos(lower(event.title),lower($6))>0 OR strpos(lower(role_item.value->>'name'),lower($6))>0
          OR strpos(lower(role_item.value->>'category'),lower($6))>0
          OR strpos(lower(event.location),lower($6))>0 OR strpos(lower(event.room),lower($6))>0)))
      ORDER BY event.event_date,event.start_time,lower(role_item.value->>'name'),person.last_name,person.first_name,event.id,role_item.position_number,absence.id
      LIMIT $7 OFFSET $8`,
    [departmentId, from, to, category?.trim() || null, JSON.stringify(windows), q?.trim() || null, limit, offset, calendar,
      concealedChurchToolsAssigneeLabel, unresolvedChurchToolsAssigneeLabel, eventId ?? null, dayKey ?? null, role?.trim() || null, response ?? null, calendarKeys ?? null, dutiesOnly],
  );
  return result.rows;
}

export async function absenceConflictReport(db: Pool | PoolClient, departmentId: string, from: string, to: string,
  category?: string, q?: string, includeEventRef = false, role?: string, state?: string) {
  const response = state === "confirmed" ? "accepted" : state === "requested" ? "pending" : state === "assigned" ? "assigned" : undefined;
  const conflicts = await readDutyConflicts(db, departmentId, from, to, { category, q, role, response, calendar: true, limit: 5001, offset: 0 });
  if (conflicts.length > 5000) throw new Error("Choose a shorter date range. This report contains more than 5,000 conflicting duties.");
  return conflicts.map(row => {
    const periods = row.periods ?? [];
    return {
      ...(includeEventRef ? { eventRef: row.eventId } : {}),
      eventDate: row.eventDate, eventTitle: row.eventTitle,
      time: row.isAllDay ? "All day" : [row.startTime, row.endTime].filter(Boolean).join(" - ")
        + (row.startTime && row.endTime && row.endTime < row.startTime ? " (+1 day)" : ""),
      location: row.location, room: row.room, roleNumber: row.roleNumber, role: row.role, category: row.category, person: row.personName,
      response: row.responseStatus === "accepted" ? "confirmed" : row.responseStatus === "assigned" ? "assigned" : "requested",
      absenceStartsOn: periods.map(p => p.absenceStartsOn).join("\n"),
      absenceEndsOn: periods.map(p => p.absenceEndsOn).join("\n"),
      reason: periods.map(p => p.reason ?? "-").join("\n"),
      times: periods.map(p => p.absenceStartsAtUtc && p.absenceEndsAtUtc
        ? new Date(p.absenceStartsAtUtc).toISOString() + " - " + new Date(p.absenceEndsAtUtc).toISOString()
        : "All day").join("\n"),
    };
  });
}
