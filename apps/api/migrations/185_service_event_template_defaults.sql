ALTER TABLE service_plan_templates
  ADD COLUMN event_defaults JSONB CHECK (event_defaults IS NULL OR jsonb_typeof(event_defaults) = 'object');
