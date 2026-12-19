CREATE TABLE installation_privacy_notice_settings (
  installation_id uuid PRIMARY KEY REFERENCES installations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL CHECK(revision>0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE TABLE privacy_notice_jobs (
  id uuid PRIMARY KEY,
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  contact_id uuid,
  user_id uuid,
  recipient_hash text NOT NULL CHECK(recipient_hash ~ '^[0-9a-f]{64}$'),
  policy_revision integer NOT NULL CHECK(policy_revision>0),
  status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','claimed','sent','skipped','failed','uncertain')),
  attempt_count integer NOT NULL DEFAULT 0 CHECK(attempt_count BETWEEN 0 AND 8),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  next_attempt_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  claimed_at timestamptz,
  completed_at timestamptz,
  CHECK((contact_id IS NULL)<>(user_id IS NULL)),
  CHECK((status IN ('pending','claimed'))=(completed_at IS NULL)),
  CHECK(status<>'claimed' OR (claimed_at IS NOT NULL AND attempt_count>0)),
  FOREIGN KEY(contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX privacy_notice_jobs_contact ON privacy_notice_jobs(department_id,contact_id) WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX privacy_notice_jobs_user ON privacy_notice_jobs(department_id,user_id) WHERE user_id IS NOT NULL;
CREATE INDEX privacy_notice_jobs_due ON privacy_notice_jobs(department_id,next_attempt_at) WHERE status='pending';
CREATE INDEX privacy_notice_jobs_claimed ON privacy_notice_jobs(department_id,claimed_at) WHERE status='claimed';
