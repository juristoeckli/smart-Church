CREATE TABLE church_calendar_event_chat_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  calendar_ids uuid[] NOT NULL CHECK (cardinality(calendar_ids) <= 100 AND array_position(calendar_ids,NULL::uuid) IS NULL),
  activate_days_before smallint NOT NULL CHECK (activate_days_before BETWEEN 0 AND 365),
  deactivate_days_after smallint NOT NULL CHECK (deactivate_days_after BETWEEN 0 AND 365),
  updated_by uuid REFERENCES app_users(id) ON DELETE SET NULL
);

CREATE INDEX church_calendar_event_chat_appointment_idx
  ON church_calendar_appointments(calendar_id, starts_at) WHERE archived_at IS NULL;
