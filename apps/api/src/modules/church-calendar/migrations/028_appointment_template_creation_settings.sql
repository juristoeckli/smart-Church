ALTER TABLE church_calendar_appointment_templates
  ADD COLUMN creation_settings JSONB NOT NULL DEFAULT '{}'::JSONB,
  ADD CONSTRAINT church_calendar_template_creation_settings_check CHECK (
    CASE WHEN jsonb_typeof(creation_settings) = 'object' THEN
      octet_length(creation_settings::text) <= 8192
      AND creation_settings - ARRAY['signup','event','resources'] = '{}'::JSONB
      AND (NOT (creation_settings ? 'signup') OR jsonb_typeof(creation_settings->'signup') IN ('object','null'))
      AND (NOT (creation_settings ? 'event') OR jsonb_typeof(creation_settings->'event') IN ('object','null'))
      AND (NOT (creation_settings ? 'resources') OR CASE WHEN jsonb_typeof(creation_settings->'resources') = 'array'
        THEN jsonb_array_length(creation_settings->'resources') <= 20 ELSE false END)
    ELSE false END
  );
