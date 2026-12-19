-- Configurable consent recording methods, with stable codes and recorded labels.
CREATE TABLE installation_privacy_consent_methods (
  installation_id uuid NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  code text NOT NULL CHECK (code ~ '^[a-z][a-z0-9-]{0,63}$'),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  active boolean NOT NULL DEFAULT true,
  built_in boolean NOT NULL DEFAULT false,
  revision integer NOT NULL DEFAULT 1 CHECK (revision>0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_user_id uuid,
  PRIMARY KEY(installation_id,code),
  CHECK (NOT built_in OR active)
);
CREATE UNIQUE INDEX installation_privacy_consent_active_method_label_idx
  ON installation_privacy_consent_methods(installation_id,lower(label)) WHERE active;
INSERT INTO installation_privacy_consent_methods(installation_id,code,label,built_in)
SELECT installation.id,method.code,method.label,true
FROM installations installation CROSS JOIN (VALUES
  ('group-form','Group registration form'),
  ('direct-online','Direct online consent'),
  ('written','Written consent outside Smart-Church'),
  ('oral-checkin','Verbal consent at check-in')
) method(code,label) WHERE installation.is_current;
ALTER TABLE privacy_consent_records DROP CONSTRAINT privacy_consent_records_source_check;
ALTER TABLE privacy_consent_records ADD CONSTRAINT privacy_consent_records_source_check
  CHECK (source IN ('manual','api','self-signup','group-signup','self','guardian','churchtools-import'));
