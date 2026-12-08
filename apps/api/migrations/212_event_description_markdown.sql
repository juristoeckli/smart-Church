ALTER TABLE service_events
  ADD COLUMN IF NOT EXISTS description_markdown TEXT,
  ADD CONSTRAINT service_events_description_markdown_check CHECK (
    description_markdown IS NULL
    OR (source_system IS NULL AND length(description_markdown) BETWEEN 1 AND 2000)
  );

CREATE FUNCTION clear_stale_service_event_description_markdown()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source_system IS NOT NULL OR (
    NEW.description IS DISTINCT FROM OLD.description
    AND NEW.description_markdown IS NOT DISTINCT FROM OLD.description_markdown
  ) THEN
    NEW.description_markdown := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER service_event_clear_stale_description_markdown
BEFORE UPDATE OF description, source_system ON service_events
FOR EACH ROW EXECUTE FUNCTION clear_stale_service_event_description_markdown();
