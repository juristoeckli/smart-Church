CREATE TABLE service_agenda_group_notes (
  department_id UUID NOT NULL,
  event_id UUID NOT NULL,
  agenda_item_id UUID NOT NULL,
  category_key TEXT NOT NULL CHECK (char_length(category_key) BETWEEN 1 AND 80 AND category_key=lower(btrim(category_key))),
  note TEXT NOT NULL CHECK (char_length(note) BETWEEN 1 AND 4000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id,agenda_item_id,category_key),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);

CREATE INDEX service_agenda_group_notes_department_idx ON service_agenda_group_notes(department_id,event_id);

CREATE FUNCTION ensure_service_agenda_item_ids()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_system IS NULL AND NEW.shared_agenda_source_id IS NULL AND jsonb_typeof(NEW.time_plan)='array' THEN
    NEW.time_plan := identify_shared_agenda_items(NEW.time_plan);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER service_event_ensure_agenda_item_ids
BEFORE INSERT OR UPDATE OF time_plan ON service_events
FOR EACH ROW EXECUTE FUNCTION ensure_service_agenda_item_ids();

CREATE FUNCTION remove_orphan_service_agenda_group_notes()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM service_agenda_group_notes note
   WHERE note.event_id=NEW.id AND note.department_id=NEW.department_id
     AND (NEW.shared_agenda_source_id IS NOT NULL OR NOT EXISTS (
       SELECT 1 FROM jsonb_array_elements(NEW.time_plan) item
        WHERE item->>'agendaItemId'=note.agenda_item_id::text));
  RETURN NULL;
END;
$$;

CREATE TRIGGER service_event_prune_agenda_group_notes
AFTER UPDATE OF time_plan,shared_agenda_source_id ON service_events
FOR EACH ROW WHEN (OLD.time_plan IS DISTINCT FROM NEW.time_plan OR OLD.shared_agenda_source_id IS DISTINCT FROM NEW.shared_agenda_source_id)
EXECUTE FUNCTION remove_orphan_service_agenda_group_notes();

UPDATE service_events event SET time_plan=event.time_plan
WHERE event.source_system IS NULL AND event.shared_agenda_source_id IS NULL
  AND jsonb_typeof(event.time_plan)='array'
  AND (SELECT count(DISTINCT CASE WHEN item->>'agendaItemId' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    THEN lower(item->>'agendaItemId') END) FROM jsonb_array_elements(event.time_plan) item) < jsonb_array_length(event.time_plan);
