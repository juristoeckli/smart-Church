ALTER TABLE church_calendar_appointment_templates
  ADD COLUMN timing JSONB,
  ADD CONSTRAINT church_calendar_template_timing_check CHECK (
    timing IS NULL OR (jsonb_typeof(timing) = 'object' AND octet_length(timing::text) <= 4096)
  );
