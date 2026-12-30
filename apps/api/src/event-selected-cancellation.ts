import type { PoolClient } from "pg";

export type SelectedCancellationEvent = { id: string; title: string; eventDate: string; startTime: string; registrationCount?: number; rosterRevision?: string };

export type CancellationReview = { id: string; rosterRevision: string; registrationCount?: number };

// Compare only active occurrences. Cancelled dates are not part of the update.
export function matchesCancellationReview(review: CancellationReview[], locked: {
  id: string; roster_revision: string; cancelled_at: Date | null;
}[]) {
  const current = locked.filter(row => !row.cancelled_at);
  const expected = new Map(review.map(item => [item.id.toLowerCase(), item.rosterRevision]));
  return expected.size === review.length && current.length === review.length &&
    current.every(row => expected.get(row.id) === row.roster_revision);
}

// Called in the lifecycle transaction. Take all locks in the same order, then compare
// the locked records with what the planner actually reviewed before writing anything.
export async function lockSelectedCancellations(client: PoolClient, departmentId: string, anchor: string,
  selection?: SelectedCancellationEvent[]) {
  if (!selection || selection.length < 2 || selection.length > 50) return null;
  const expected = new Map(selection.map(event => [event.id.toLowerCase(), event]));
  if (expected.size !== selection.length || !expected.has(anchor.toLowerCase())) return null;
  const { rows } = await client.query<SelectedCancellationEvent>(
    `SELECT id,title,event_date::text AS "eventDate",left(start_time::text,5) AS "startTime",
            extract(epoch FROM updated_at)::text AS "rosterRevision"
       FROM service_events
      WHERE department_id=$1 AND id=ANY($2::uuid[]) AND source_system IS NULL AND cancelled_at IS NULL
      ORDER BY id FOR UPDATE`, [departmentId, [...expected.keys()]]);
  if (rows.length !== expected.size || rows.some(row => {
    const event = expected.get(row.id);
    return !event || row.title !== event.title || row.eventDate !== event.eventDate || row.startTime !== event.startTime ||
      (event.rosterRevision !== undefined && event.rosterRevision !== row.rosterRevision);
  })) return null;
  return await matchesRegistrationCounts(client, selection) ? rows.map(row => row.id) : null;
}

export async function matchesRegistrationCounts(client: PoolClient, selection: { id: string; registrationCount?: number }[]) {
  // Read after the event locks so registrations committed while waiting are visible.
  if (selection.some(item => item.registrationCount !== undefined)) {
    const registrations = await client.query<{ event_id: string; count: number }>(
      `SELECT event_id, count(*)::int AS count FROM event_registrations
       WHERE event_id=ANY($1::uuid[]) AND status='registered' GROUP BY event_id`, [selection.map(item => item.id)]);
    const counts = new Map(registrations.rows.map(item => [item.event_id, item.count]));
    if (selection.some(item => item.registrationCount !== (counts.get(item.id.toLowerCase()) ?? 0))) return false;
  }
  return true;
}
