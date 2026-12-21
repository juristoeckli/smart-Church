import type { PoolClient } from "pg";
import { addDays, localDateTime, startOfDay } from "../../calendar-occurrences.js";
import { appointmentInstants, appointmentWallTime } from "../../calendar-time.js";
import { lockResourceBookingKey } from "../../resource-booking-policy.js";
import type { ChurchToolsBookingHistory } from "./booking-history.js";

const statuses = [null, "requested", "approved", "declined"] as const;

export function churchToolsBookingOccurrences(bookings: readonly ChurchToolsBookingHistory[], timeZone: string) {
  return bookings.flatMap(booking => booking.occurrences.map(occurrence => {
    let startsAt = new Date(occurrence.startDate).toISOString();
    let endsAt = new Date(occurrence.endDate).toISOString();
    if (booking.allDay && ((occurrence.startDate.length === 10 && occurrence.endDate.length === 10) || startsAt === endsAt)) {
      const startDay = occurrence.startDate.length === 10 ? occurrence.startDate : appointmentWallTime(Date.parse(startsAt), timeZone).slice(0, 10);
      const endDay = occurrence.endDate.length === 10 ? occurrence.endDate : appointmentWallTime(Date.parse(endsAt), timeZone).slice(0, 10);
      const bounds = appointmentInstants(
        localDateTime(startOfDay(startDay)),
        localDateTime(addDays(startOfDay(endDay), 1)), timeZone,
      );
      if (!bounds) throw new Error("ChurchTools returned an invalid all-day booking.");
      startsAt = bounds.startsAtUtc;
      endsAt = bounds.endsAtUtc;
    }
    const status = statuses[booking.statusId];
    if (!status || startsAt >= endsAt || booking.quantity > 10000) throw new Error("ChurchTools returned an invalid resource booking.");
    return {
      source_id: `${booking.sourceId}:${startsAt}`,
      resource_source_id: booking.resourceSourceId,
      purpose: booking.title?.trim().slice(0, 240) || "ChurchTools booking",
      subtitle: booking.subtitle?.slice(0, 240) ?? "",
      description: booking.description?.slice(0, 2000) ?? "",
      starts_at: startsAt,
      ends_at: endsAt,
      status,
      quantity: booking.quantity,
    };
  }));
}

export async function syncChurchToolsResourceBookings(
  db: PoolClient, departmentId: string, instanceUrl: string, resources: readonly string[],
  bookings: readonly ChurchToolsBookingHistory[], from: string, to: string, timeZone: string,
) {
  const occurrences = churchToolsBookingOccurrences(bookings, timeZone);
  const { rows: linked } = await db.query<{ id: string; source_id: string }>(
    `SELECT id,source_id FROM bookable_resources WHERE department_id=$1 AND source_system='churchtools'
      AND source_id=ANY($2::text[]) ORDER BY id`, [departmentId, resources],
  );
  const linkedSourceIds = new Set(linked.map(resource => resource.source_id));
  if (occurrences.some(occurrence => !linkedSourceIds.has(occurrence.resource_source_id))) {
    throw new Error("A ChurchTools booking refers to a resource that could not be synchronized.");
  }
  for (const resource of linked) await lockResourceBookingKey(db, departmentId, resource.id);
  const window = appointmentInstants(`${from}T00:00:00`, localDateTime(addDays(startOfDay(to), 1)), timeZone);
  if (!window) throw new Error("Invalid ChurchTools booking synchronization dates.");

  await db.query(`INSERT INTO resource_bookings
      (id,department_id,resource_id,requested_by,requester_actor_name,purpose,subtitle,description,starts_at,ends_at,status,quantity,source_system,source_instance_url,source_id)
    SELECT gen_random_uuid(),$1,resource.id,NULL,'ChurchTools',incoming.purpose,incoming.subtitle,incoming.description,
      incoming.starts_at,incoming.ends_at,incoming.status,incoming.quantity,'churchtools',$2,incoming.source_id
    FROM jsonb_to_recordset($3::jsonb) AS incoming(source_id text,resource_source_id text,purpose text,subtitle text,description text,
      starts_at timestamptz,ends_at timestamptz,status text,quantity integer)
    JOIN bookable_resources resource ON resource.department_id=$1 AND resource.source_system='churchtools' AND resource.source_id=incoming.resource_source_id
    ON CONFLICT (department_id,source_instance_url,source_id) WHERE source_system='churchtools' DO UPDATE SET
      resource_id=EXCLUDED.resource_id,purpose=EXCLUDED.purpose,subtitle=EXCLUDED.subtitle,description=EXCLUDED.description,
      starts_at=EXCLUDED.starts_at,ends_at=EXCLUDED.ends_at,status=EXCLUDED.status,quantity=EXCLUDED.quantity,updated_at=now()
    WHERE (resource_bookings.resource_id,resource_bookings.purpose,resource_bookings.subtitle,resource_bookings.description,
      resource_bookings.starts_at,resource_bookings.ends_at,resource_bookings.status,resource_bookings.quantity)
      IS DISTINCT FROM (EXCLUDED.resource_id,EXCLUDED.purpose,EXCLUDED.subtitle,EXCLUDED.description,
        EXCLUDED.starts_at,EXCLUDED.ends_at,EXCLUDED.status,EXCLUDED.quantity)`, [departmentId, instanceUrl, JSON.stringify(occurrences)]);

  // A complete snapshot can remove occurrences from the fetched interval. Keep
  // their IDs for linked calendars and history, and release their reservations.
  await db.query(`UPDATE resource_bookings SET status='cancelled',updated_at=now()
    WHERE department_id=$1 AND source_system='churchtools' AND status<>'cancelled'
      AND ends_at>$3 AND starts_at<$4 AND (source_instance_url<>$2 OR
        (resource_id=ANY($5::uuid[]) AND source_id<>ALL($6::text[])))`,
  [departmentId, instanceUrl, window.startsAtUtc, window.endsAtUtc, linked.map(resource => resource.id), occurrences.map(occurrence => occurrence.source_id)]);
  return occurrences.length;
}
