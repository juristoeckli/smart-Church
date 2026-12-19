ALTER TABLE church_calendar_appointments
  ADD COLUMN description_markdown TEXT,
  ADD CONSTRAINT church_calendar_appointments_description_markdown_check
    CHECK (description_markdown IS NULL OR length(description_markdown) BETWEEN 1 AND 8000);

ALTER TABLE church_calendar_appointment_templates
  ADD COLUMN description_markdown TEXT,
  ADD CONSTRAINT church_calendar_templates_description_markdown_check
    CHECK (description_markdown IS NULL OR length(description_markdown) BETWEEN 1 AND 8000);

ALTER TABLE church_calendar_appointment_exceptions
  ADD CONSTRAINT church_calendar_exception_description_markdown_check CHECK (
    NOT (overrides ? 'descriptionMarkdown')
    OR jsonb_typeof(overrides->'descriptionMarkdown') = 'null'
    OR (
      jsonb_typeof(overrides->'descriptionMarkdown') = 'string'
      AND length(overrides->>'descriptionMarkdown') BETWEEN 1 AND 8000
    )
  );

CREATE FUNCTION clear_stale_calendar_description_markdown()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.description IS DISTINCT FROM OLD.description
     AND NEW.description_markdown IS NOT DISTINCT FROM OLD.description_markdown THEN
    NEW.description_markdown := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER church_calendar_appointment_description_markdown_refresh
BEFORE UPDATE OF description ON church_calendar_appointments
FOR EACH ROW EXECUTE FUNCTION clear_stale_calendar_description_markdown();

CREATE TRIGGER church_calendar_template_description_markdown_refresh
BEFORE UPDATE OF description ON church_calendar_appointment_templates
FOR EACH ROW EXECUTE FUNCTION clear_stale_calendar_description_markdown();
