ALTER TABLE event_position_responses
  ADD COLUMN IF NOT EXISTS last_unanswered_reminder_email_sent_at TIMESTAMPTZ;
