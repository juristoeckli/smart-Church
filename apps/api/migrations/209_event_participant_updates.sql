CREATE TABLE event_participant_update_batches (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  event_id UUID NOT NULL,
  subject TEXT NOT NULL CHECK (length(btrim(subject)) BETWEEN 1 AND 120 AND length(subject) <= 120 AND subject !~ '[[:cntrl:]]'),
  body TEXT NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000 AND length(body) <= 2000),
  audience TEXT NOT NULL CHECK (audience IN ('registered','waitlisted','both')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  preview_key TEXT NOT NULL CHECK (preview_key ~ '^[0-9a-f]{64}$'),
  UNIQUE (department_id,id),
  UNIQUE (department_id,event_id,preview_key),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);

CREATE INDEX event_participant_update_batches_history_idx
  ON event_participant_update_batches(department_id,event_id,created_at DESC,id DESC);

CREATE TABLE event_participant_update_deliveries (
  batch_id UUID NOT NULL,
  department_id UUID NOT NULL,
  recipient_email TEXT NOT NULL CHECK (
    length(recipient_email) BETWEEN 3 AND 254
    AND recipient_email = lower(btrim(recipient_email))
    AND recipient_email ~ '^[^@[:space:][:cntrl:]]+@[^@[:space:][:cntrl:]]+$'
  ),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','sent','skipped','uncertain')),
  sent_at TIMESTAMPTZ,
  CHECK ((status = 'sent') = (sent_at IS NOT NULL)),
  PRIMARY KEY (batch_id,recipient_email),
  FOREIGN KEY (department_id,batch_id) REFERENCES event_participant_update_batches(department_id,id) ON DELETE CASCADE
);

CREATE INDEX event_participant_update_deliveries_pending_idx
  ON event_participant_update_deliveries(department_id,batch_id,recipient_email)
  WHERE status = 'pending';
