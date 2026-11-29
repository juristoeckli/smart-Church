CREATE TABLE IF NOT EXISTS module_notification_confirmed_duty_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  lead_hours integer NOT NULL CHECK (lead_hours BETWEEN 1 AND 168)
);
