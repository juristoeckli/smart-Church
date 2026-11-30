import type { PoolClient } from "pg";

type ReplacedAssignment = { event_id: string; position_index: number; contact_id: string };
type CancelledSwap = {
  id: string; event_id: string; from_position_index: number; requester_contact_id: string;
  target_event_id: string; target_contact_id: string;
};

export async function cancelConflictingDutySwaps(
  client: Pick<PoolClient, "query">, departmentId: string, acceptedId: string, replacements: readonly ReplacedAssignment[],
) {
  // The caller holds locks on both changed events. Lock competing rows in a stable
  // order, including when another acceptance touches different events but the same offers.
  const { rows } = await client.query<CancelledSwap>(`WITH replaced AS (
    SELECT * FROM jsonb_to_recordset($3::jsonb) AS slot(event_id uuid,position_index integer,contact_id uuid)
  ), conflicting AS (
    SELECT swap.id FROM event_position_swap_requests swap
    JOIN service_events source ON source.id=swap.event_id AND source.department_id=$1
    JOIN service_events target ON target.id=COALESCE(swap.target_event_id,swap.event_id) AND target.department_id=$1
    WHERE swap.status='pending' AND swap.id<>$2 AND EXISTS (
      SELECT 1 FROM replaced slot WHERE
        (slot.event_id=source.id AND slot.position_index=swap.from_position_index AND slot.contact_id=swap.requester_contact_id)
        OR (slot.event_id=target.id AND slot.position_index=swap.to_position_index AND slot.contact_id=swap.target_contact_id)
    )
    ORDER BY swap.id FOR UPDATE OF swap
  )
  UPDATE event_position_swap_requests swap SET status='cancelled',responded_at=now()
    FROM conflicting WHERE swap.id=conflicting.id
    RETURNING swap.id,swap.event_id,swap.from_position_index,swap.requester_contact_id,
      COALESCE(swap.target_event_id,swap.event_id) AS target_event_id,swap.target_contact_id`,
  [departmentId, acceptedId, JSON.stringify(replacements)]);
  return rows;
}
