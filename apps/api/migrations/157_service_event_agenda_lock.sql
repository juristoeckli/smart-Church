ALTER TABLE service_events ADD COLUMN agenda_locked BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE service_events ADD CONSTRAINT service_event_agenda_owner_only CHECK (NOT agenda_locked OR shared_agenda_source_id IS NULL);

CREATE FUNCTION guard_service_event_agenda_lock()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  source_locked BOOLEAN;
BEGIN
  IF OLD.agenda_locked AND (NEW.time_plan IS DISTINCT FROM OLD.time_plan OR NEW.shared_agenda_source_id IS DISTINCT FROM OLD.shared_agenda_source_id) THEN
    RAISE EXCEPTION 'Unlock the run sheet before editing it.' USING ERRCODE='23514',CONSTRAINT='service_event_agenda_locked';
  END IF;
  IF OLD.shared_agenda_source_id IS NOT NULL AND NEW.shared_agenda_source_id=OLD.shared_agenda_source_id
    AND (NEW.time_plan IS DISTINCT FROM OLD.time_plan OR NEW.shared_agenda_hidden_item_ids IS DISTINCT FROM OLD.shared_agenda_hidden_item_ids) THEN
    SELECT agenda_locked INTO source_locked FROM service_events
     WHERE id=OLD.shared_agenda_source_id AND department_id=OLD.department_id FOR SHARE;
    IF source_locked THEN
      RAISE EXCEPTION 'Unlock the shared run sheet before editing it.' USING ERRCODE='23514',CONSTRAINT='service_event_agenda_locked';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER service_event_guard_agenda_lock
BEFORE UPDATE OF time_plan,shared_agenda_source_id,shared_agenda_hidden_item_ids ON service_events
FOR EACH ROW EXECUTE FUNCTION guard_service_event_agenda_lock();
