CREATE TABLE website_contact_forms (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID PRIMARY KEY,
  key TEXT NOT NULL CHECK (length(key) BETWEEN 1 AND 64 AND key ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title) AND title !~ '[[:cntrl:]]'),
  store_inbox BOOLEAN NOT NULL,
  retention_days INTEGER NOT NULL CHECK (retention_days BETWEEN 1 AND 365),
  email_recipients TEXT[] NOT NULL CHECK (cardinality(email_recipients) <= 20 AND array_position(email_recipients,NULL) IS NULL),
  email_subject TEXT NOT NULL CHECK (length(email_subject) <= 160 AND email_subject=btrim(email_subject)
    AND email_subject !~ '[[:cntrl:]]' AND (cardinality(email_recipients)=0 OR length(email_subject)>0)),
  archived_at TIMESTAMPTZ,
  UNIQUE (department_id,id),
  UNIQUE (department_id,key)
);

CREATE INDEX website_contact_forms_browse_idx ON website_contact_forms(department_id,(archived_at IS NOT NULL),lower(title),key);

CREATE TABLE website_contact_submissions (
  department_id UUID NOT NULL,
  id UUID NOT NULL,
  form_id UUID NOT NULL,
  -- Keep provenance even when a previously published page is deleted.
  page_id UUID NOT NULL,
  first_name TEXT NOT NULL CHECK (length(first_name) BETWEEN 1 AND 80 AND first_name=btrim(first_name) AND first_name !~ '[[:cntrl:]]'),
  last_name TEXT NOT NULL CHECK (length(last_name) BETWEEN 1 AND 80 AND last_name=btrim(last_name) AND last_name !~ '[[:cntrl:]]'),
  email TEXT NOT NULL CHECK (length(email) BETWEEN 3 AND 254 AND email=btrim(email) AND email !~ '[[:cntrl:]]'),
  message TEXT NOT NULL CHECK (length(message) BETWEEN 1 AND 4000 AND translate(message,chr(9)||chr(10),'') !~ '[[:cntrl:]]'),
  keep_inbox BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL CHECK (expires_at > created_at AND expires_at <= created_at + interval '365 days'),
  PRIMARY KEY (department_id,id),
  FOREIGN KEY (department_id,form_id) REFERENCES website_contact_forms(department_id,id) ON DELETE CASCADE
);

CREATE INDEX website_contact_submissions_inbox_idx ON website_contact_submissions(department_id,form_id,created_at DESC,id)
  WHERE keep_inbox;
CREATE INDEX website_contact_submissions_expiry_idx ON website_contact_submissions(department_id,expires_at);

CREATE TABLE website_contact_form_deliveries (
  department_id UUID NOT NULL,
  submission_id UUID NOT NULL,
  recipient_email TEXT NOT NULL CHECK (length(recipient_email) BETWEEN 3 AND 254
    AND recipient_email=btrim(recipient_email) AND recipient_email !~ '[[:cntrl:]]'),
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 160 AND subject=btrim(subject) AND subject !~ '[[:cntrl:]]'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','claimed','sent','failed','skipped')),
  attempt_count INTEGER NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  claimed_at TIMESTAMPTZ,
  sent_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,submission_id,recipient_email),
  FOREIGN KEY (department_id,submission_id) REFERENCES website_contact_submissions(department_id,id) ON DELETE CASCADE
);

CREATE INDEX website_contact_form_deliveries_ready_idx ON website_contact_form_deliveries(next_attempt_at,department_id)
  WHERE status IN ('pending','failed');
CREATE INDEX website_contact_form_deliveries_claim_idx ON website_contact_form_deliveries(claimed_at,department_id)
  WHERE status='claimed';

CREATE TABLE website_contact_form_rate_buckets (
  department_id UUID NOT NULL,
  form_id UUID NOT NULL,
  bucket TEXT NOT NULL CHECK (bucket='site' OR bucket ~ '^[0-9a-f]{64}$'),
  window_start TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts > 0),
  PRIMARY KEY (department_id,form_id,bucket,window_start),
  FOREIGN KEY (department_id,form_id) REFERENCES website_contact_forms(department_id,id) ON DELETE CASCADE
);

CREATE INDEX website_contact_form_rate_buckets_age_idx ON website_contact_form_rate_buckets(department_id,window_start);
