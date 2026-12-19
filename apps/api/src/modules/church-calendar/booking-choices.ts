import type { Pool } from "pg";

export function bookingCoverage(booking: { starts_at: Date; ends_at: Date },
  window: { startsAtUtc: string; endsAtUtc: string } | null | undefined) {
  if (!window) return "unknown";
  const start = Date.parse(window.startsAtUtc), end = Date.parse(window.endsAtUtc);
  const from = booking.starts_at.getTime(), to = booking.ends_at.getTime();
  if (![start,end,from,to].every(Number.isFinite) || end < start || to <= from) return "unknown";
  if (to <= start || (start === end ? from > start : from >= end)) return "outside";
  return from <= start && to >= end ? "full" : "partial";
}

export async function calendarBookingChoices(pool: Pick<Pool, "query">, departmentId: string, viewer: string | null,
  manager: boolean, query = "", offset = 0) {
  const { rows } = await pool.query(
    `WITH zone AS MATERIALIZED (
       SELECT COALESCE(t.name,'UTC') AS name FROM departments d
       LEFT JOIN pg_timezone_names t ON t.name=d.time_zone WHERE d.id=$1
     )
     SELECT b.id,b.purpose,r.name,zone.name AS time_zone,
              to_char(local_time.starts,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
              to_char(local_time.ends,'YYYY-MM-DD"T"HH24:MI:SS') AS ends_at,
              (extract(epoch FROM (local_time.starts - (b.starts_at AT TIME ZONE 'UTC')))/60)::int AS start_offset,
              (extract(epoch FROM (local_time.ends - (b.ends_at AT TIME ZONE 'UTC')))/60)::int AS end_offset
       FROM resource_bookings b JOIN bookable_resources r ON r.id=b.resource_id AND r.department_id=b.department_id
       CROSS JOIN zone
       CROSS JOIN LATERAL (SELECT b.starts_at AT TIME ZONE zone.name AS starts, b.ends_at AT TIME ZONE zone.name AS ends) local_time
      WHERE b.department_id=$1 AND b.status='approved' AND ($2 OR b.requested_by=$3)
        AND (($4='' AND b.starts_at>=now()-interval '90 days') OR
             ($4<>'' AND strpos(lower(r.name || ' ' || b.purpose || ' ' || to_char(local_time.starts,'YYYY-MM-DD HH24:MI') || ' ' || to_char(local_time.ends,'YYYY-MM-DD HH24:MI')),lower($4))>0))
      ORDER BY b.starts_at,r.name,b.id LIMIT 51 OFFSET $5`,
    [departmentId,manager,viewer,query.trim(),offset]);
  return { items: rows.slice(0,50), more: rows.length>50 };
}

export async function updateCalendarSeriesResources(db: Pick<Pool, "query">, id: string, resourceIds: string[], actor: string, canManageResources: boolean) {
  await db.query(`DELETE FROM church_calendar_resource_links link
    USING resource_bookings booking, bookable_resources resource
    WHERE link.appointment_id=$1 AND link.occurrence_start IS NULL AND booking.id=link.resource_booking_id
      AND resource.id=booking.resource_id AND resource.department_id=booking.department_id
      AND booking.status='approved' AND NOT (link.resource_booking_id=ANY($2::uuid[]))
      AND (booking.requested_by=$3 OR $4)`, [id, resourceIds, actor, canManageResources]);
  if (resourceIds.length) await db.query(
    `INSERT INTO church_calendar_resource_links(appointment_id,resource_booking_id,created_by)
     SELECT $1,booking_id,$3 FROM unnest($2::uuid[]) booking(booking_id) ON CONFLICT DO NOTHING`, [id, resourceIds, actor],
  );
}
