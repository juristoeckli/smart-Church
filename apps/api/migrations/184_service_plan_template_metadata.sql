ALTER TABLE service_plan_templates
  ADD COLUMN calendar_id UUID,
  ADD COLUMN sermon_series TEXT NOT NULL DEFAULT '' CHECK (char_length(sermon_series) <= 160);

CREATE INDEX service_plan_templates_department_calendar_idx
  ON service_plan_templates(department_id,calendar_id) WHERE active AND calendar_id IS NOT NULL;
