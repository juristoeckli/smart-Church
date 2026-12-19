ALTER TABLE service_events
  ADD COLUMN IF NOT EXISTS registration_opens_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS registration_closes_at TIMESTAMPTZ,
  ADD CONSTRAINT service_events_registration_window_check CHECK (
    (registration_opens_at IS NULL OR isfinite(registration_opens_at))
    AND (registration_closes_at IS NULL OR isfinite(registration_closes_at))
    AND (registration_opens_at IS NULL OR registration_closes_at IS NULL OR registration_opens_at < registration_closes_at)
  );
