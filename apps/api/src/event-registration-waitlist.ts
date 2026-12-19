import type { PoolClient } from "pg";

export const eventWaitlistModes = ["manual", "automatic", "disabled"] as const;
export type EventWaitlistMode = typeof eventWaitlistModes[number];

// The caller holds the event lock. A running sum enforces FIFO without splitting
// parties or promoting a smaller party past one which does not fit.
export async function promoteAutomaticEventWaitlist(client: Pick<PoolClient, "query">, eventIds: string | string[]) {
  const selected = typeof eventIds === "string" ? [eventIds] : eventIds;
  if (!selected.length) return new Map<string, string[]>();
  const { rows } = await client.query<{ id: string; event_id: string }>(
    `WITH eligible_event AS (
       SELECT event.id,event.registration_capacity
         FROM service_events event JOIN departments department ON department.id=event.department_id
         LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
        WHERE event.id=ANY($1::uuid[]) AND event.registration_waitlist_mode='automatic'
          AND event.source_system IS NULL AND event.cancelled_at IS NULL
          AND event.event_date >= (statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
     ), seats_left AS (
       SELECT event.id,event.registration_capacity - count(registration.id) AS available
         FROM eligible_event event
         LEFT JOIN event_registrations registration ON registration.event_id=event.id AND registration.status='registered'
        GROUP BY event.id,event.registration_capacity
     ), parties AS (
       SELECT event.id AS event_id,COALESCE(registration.party_id,registration.id) AS party,
              min(registration.registered_at) AS joined_at,count(*) AS size
         FROM event_registrations registration JOIN eligible_event event ON event.id=registration.event_id
        WHERE registration.status='waitlisted'
        GROUP BY event.id,COALESCE(registration.party_id,registration.id)
     ), queue AS (
       SELECT event_id,party,sum(size) OVER (PARTITION BY event_id ORDER BY joined_at,party) AS seats_needed FROM parties
     )
     UPDATE event_registrations registration SET status='registered'
       FROM queue,seats_left
      WHERE registration.event_id=seats_left.id AND registration.event_id=queue.event_id AND registration.status='waitlisted'
        AND COALESCE(registration.party_id,registration.id)=queue.party
        AND (seats_left.available IS NULL OR queue.seats_needed <= seats_left.available)
      RETURNING registration.id,registration.event_id`,
    [selected],
  );
  const promotedByEvent = new Map<string, string[]>();
  for (const row of rows) {
    const ids = promotedByEvent.get(row.event_id) ?? [];
    ids.push(row.id);
    promotedByEvent.set(row.event_id, ids);
  }
  return promotedByEvent;
}

export async function countRegisteredEventAttendees(client: Pick<PoolClient, "query">, eventId: string) {
  const { rows: [count] } = await client.query<{ count: number }>(
    "SELECT count(*)::int AS count FROM event_registrations WHERE event_id=$1 AND status='registered'", [eventId],
  );
  return count.count;
}

export function registrationCapacityIncreased(previous: number | null, next: number | null | undefined) {
  return previous !== null && (next == null || next > previous);
}

export async function lockEventForRegistrationReceipt(client: Pick<PoolClient, "query">, receiptHash: string) {
  const { rows: [event] } = await client.query<{ id: string }>(
    `SELECT event.id FROM service_events event JOIN event_registrations registration ON registration.event_id=event.id
      WHERE registration.cancellation_token_hash=$1 FOR UPDATE OF event`, [receiptHash],
  );
  return event?.id;
}
