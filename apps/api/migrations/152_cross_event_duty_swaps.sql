ALTER TABLE event_position_swap_requests
  ADD COLUMN target_event_id UUID REFERENCES service_events(id) ON DELETE CASCADE,
  DROP CONSTRAINT event_position_swap_requests_check,
  ADD CONSTRAINT event_position_swap_distinct_slots_check CHECK (
    (target_event_id IS NULL AND from_position_index <> to_position_index)
    OR (target_event_id IS NOT NULL AND target_event_id <> event_id)
  );

DROP INDEX event_position_swap_pending_pair_idx;
CREATE UNIQUE INDEX event_position_swap_pending_pair_idx
  ON event_position_swap_requests(event_id, from_position_index, COALESCE(target_event_id, event_id), to_position_index)
  WHERE status = 'pending';

CREATE INDEX event_position_swap_target_event_idx ON event_position_swap_requests(target_event_id)
  WHERE target_event_id IS NOT NULL;
