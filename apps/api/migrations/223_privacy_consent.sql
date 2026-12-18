-- Installation-wide consent settings and site-scoped evidence.
CREATE TABLE installation_privacy_consent_versions (
  installation_id UUID NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision>0),
  minimum_age INTEGER NOT NULL CHECK (minimum_age BETWEEN 0 AND 25),
  manual_required BOOLEAN NOT NULL,
  api_required BOOLEAN NOT NULL,
  public_required BOOLEAN NOT NULL,
  prompt_existing BOOLEAN NOT NULL,
  notice_text TEXT NOT NULL CHECK (length(notice_text)<=8000),
  self_text TEXT NOT NULL CHECK (length(self_text)<=8000),
  guardian_text TEXT NOT NULL CHECK (length(guardian_text)<=8000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  actor_user_id UUID NOT NULL,
  PRIMARY KEY(installation_id,revision),
  CHECK (NOT (public_required OR prompt_existing) OR (btrim(notice_text)<>'' AND btrim(self_text)<>''
    AND (NOT prompt_existing OR btrim(guardian_text)<>'')))
);

CREATE TABLE privacy_consent_records (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  contact_id UUID,
  user_id UUID,
  source TEXT NOT NULL CHECK (source IN ('manual','api','self-signup','group-signup','self','guardian')),
  status TEXT NOT NULL CHECK (status IN ('granted','withdrawn')),
  actor_user_id UUID,
  evidence JSONB NOT NULL CHECK (jsonb_typeof(evidence)='object' AND octet_length(evidence::text)<=30000),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  CHECK ((contact_id IS NULL)<>(user_id IS NULL)),
  FOREIGN KEY(contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE,
  FOREIGN KEY(user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);
CREATE INDEX privacy_consent_records_contact_idx
  ON privacy_consent_records(department_id,contact_id,recorded_at DESC,id) WHERE contact_id IS NOT NULL;
CREATE INDEX privacy_consent_records_account_idx
  ON privacy_consent_records(department_id,user_id,recorded_at DESC,id) WHERE user_id IS NOT NULL;
