ALTER TABLE event_position_responses
  ADD COLUMN IF NOT EXISTS last_confirmed_reminder_email_sent_at TIMESTAMPTZ;
