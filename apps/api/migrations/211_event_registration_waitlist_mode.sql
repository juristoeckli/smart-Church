ALTER TABLE service_events
  ADD COLUMN IF NOT EXISTS registration_waitlist_mode TEXT NOT NULL DEFAULT 'manual',
  ADD CONSTRAINT service_events_registration_waitlist_mode_check
    CHECK (registration_waitlist_mode IN ('manual','automatic','disabled'));
