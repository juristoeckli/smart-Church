CREATE TABLE event_cancellation_emails (
  cancellation_id UUID NOT NULL REFERENCES service_event_lifecycle_audit(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254 AND recipient_email=lower(btrim(recipient_email))),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','skipped','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (cancellation_id,recipient_email)
);

CREATE INDEX event_cancellation_emails_pending_idx
  ON event_cancellation_emails(department_id,next_attempt_at,cancellation_id,recipient_email)
  WHERE status IN ('pending','failed') AND attempt_count<8;
