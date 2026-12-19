CREATE TABLE IF NOT EXISTS module_notification_duty_request_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  delay_hours integer NOT NULL CHECK (delay_hours BETWEEN 1 AND 720)
);

CREATE TABLE IF NOT EXISTS module_notification_duty_request_reminders (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  event_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  assigned_at timestamptz NOT NULL,
  state text NOT NULL CHECK (state IN ('claimed','sent','uncertain')),
  PRIMARY KEY (department_id,event_id,recipient_user_id,assigned_at)
);
