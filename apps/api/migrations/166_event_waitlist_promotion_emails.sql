ALTER TABLE event_registrations ADD COLUMN promotion_email_opted_in_at TIMESTAMPTZ;

CREATE TABLE event_waitlist_promotion_emails (
  registration_id UUID PRIMARY KEY REFERENCES event_registrations(id) ON DELETE CASCADE,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254 AND recipient_email=lower(btrim(recipient_email))),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','sent','skipped','failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 8),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX event_waitlist_promotion_emails_pending_idx
  ON event_waitlist_promotion_emails(department_id,next_attempt_at,registration_id)
  WHERE status IN ('pending','failed') AND attempt_count<8;

CREATE FUNCTION queue_event_waitlist_promotion_email() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO event_waitlist_promotion_emails(registration_id,department_id,recipient_email)
  SELECT NEW.id,event.department_id,lower(btrim(NEW.email))
    FROM service_events event JOIN departments department ON department.id=event.department_id
    LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
   WHERE event.id=NEW.event_id AND event.cancelled_at IS NULL
     AND event.event_date >= (now() AT TIME ZONE COALESCE(zone.name,'UTC'))::date
     AND length(btrim(NEW.email)) BETWEEN 3 AND 254
  ON CONFLICT(registration_id) DO NOTHING;
  RETURN NEW;
END
$$;

CREATE TRIGGER event_waitlist_promotion_email
AFTER UPDATE OF status ON event_registrations
FOR EACH ROW WHEN (OLD.status='waitlisted' AND NEW.status='registered' AND NEW.promotion_email_opted_in_at IS NOT NULL)
EXECUTE FUNCTION queue_event_waitlist_promotion_email();
