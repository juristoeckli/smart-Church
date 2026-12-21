-- A note belongs to a role slot, not to whichever team later occupies its array index.
-- Keep detached notes tied to the event, outside the visible roster and its unique slots.
ALTER TABLE event_position_staff_notes
  DROP CONSTRAINT event_position_staff_notes_pkey,
  ADD COLUMN note_id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ADD CONSTRAINT event_position_staff_notes_slot UNIQUE (event_id, position_index);
ALTER TABLE event_position_staff_notes ALTER COLUMN position_index DROP NOT NULL;

CREATE FUNCTION staff_note_slots(roster jsonb)
RETURNS TABLE (idx integer, role_name text, category text, role_id text, occurrence bigint)
LANGUAGE sql IMMUTABLE AS $$
  SELECT idx, role_name, category, role_id,
         row_number() OVER (PARTITION BY role_name, category, role_id ORDER BY idx)
  FROM (
    SELECT (ordinality - 1)::integer AS idx, btrim(slot->>'name') AS role_name,
           btrim(coalesce(slot->>'category','')) AS category,
           lower(coalesce(slot->>'staffingRoleId','')) AS role_id
    FROM jsonb_array_elements(roster) WITH ORDINALITY AS slots(slot, ordinality)
  ) named
$$;

CREATE FUNCTION move_event_staff_notes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  moved_ids bigint[];
  new_indexes integer[];
BEGIN
  IF NOT EXISTS (SELECT FROM event_position_staff_notes WHERE event_id = NEW.id AND position_index IS NOT NULL) THEN
    RETURN NEW;
  END IF;
  -- Resolve both sides before freeing any slots, so swaps cannot collide.
  SELECT array_agg(n.note_id ORDER BY n.note_id), array_agg(dest.idx ORDER BY n.note_id)
    INTO moved_ids, new_indexes
    FROM event_position_staff_notes n
    LEFT JOIN staff_note_slots(OLD.positions) src
      ON src.idx = n.position_index AND src.role_name = n.position_name
    LEFT JOIN staff_note_slots(NEW.positions) dest
      ON (dest.role_name, dest.category, dest.role_id, dest.occurrence)
       = (src.role_name, src.category, src.role_id, src.occurrence)
    WHERE n.event_id = NEW.id AND n.position_index IS NOT NULL AND dest.idx IS DISTINCT FROM n.position_index;
  IF moved_ids IS NOT NULL THEN
    UPDATE event_position_staff_notes SET position_index = NULL WHERE note_id = ANY(moved_ids);
    UPDATE event_position_staff_notes n SET position_index = remap.idx
      FROM unnest(moved_ids, new_indexes) AS remap(id, idx)
      WHERE n.note_id = remap.id AND remap.idx IS NOT NULL;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER move_event_staff_notes_after_roster_change
AFTER UPDATE OF positions ON service_events
FOR EACH ROW WHEN (OLD.positions IS DISTINCT FROM NEW.positions)
EXECUTE FUNCTION move_event_staff_notes();
