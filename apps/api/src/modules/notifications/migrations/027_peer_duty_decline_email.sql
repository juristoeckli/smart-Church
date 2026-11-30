CREATE TABLE IF NOT EXISTS module_notification_peer_duty_decline_settings (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS module_notification_peer_duty_declines (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  decline_id uuid NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  recipient_contact_id uuid NOT NULL,
  queued_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  state text NOT NULL CHECK (state IN ('pending','claimed','sent','uncertain','skipped')),
  PRIMARY KEY (department_id,decline_id,recipient_user_id)
);

CREATE INDEX IF NOT EXISTS module_notification_peer_duty_declines_pending_idx
  ON module_notification_peer_duty_declines(department_id,queued_at,decline_id,recipient_user_id)
  WHERE state='pending';
