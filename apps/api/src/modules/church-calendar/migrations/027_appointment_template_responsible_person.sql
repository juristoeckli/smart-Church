ALTER TABLE church_calendar_appointment_templates
  ADD COLUMN IF NOT EXISTS responsible_contact_id UUID REFERENCES contacts(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS church_calendar_appointment_template_responsible_person_idx
  ON church_calendar_appointment_templates(responsible_contact_id) WHERE responsible_contact_id IS NOT NULL;
