ALTER TABLE contact_service_qualifications
  ADD COLUMN verified_at TIMESTAMPTZ,
  ADD COLUMN verified_by UUID REFERENCES app_users(id) ON DELETE SET NULL,
  ADD COLUMN verification_reviewer TEXT,
  ADD COLUMN verification_issuer TEXT,
  ADD COLUMN verification_reference TEXT,
  ADD CONSTRAINT contact_service_qualification_verification_valid CHECK (
    (verified_at IS NULL AND verified_by IS NULL AND verification_reviewer IS NULL
      AND verification_issuer IS NULL AND verification_reference IS NULL)
    OR (verified_at IS NOT NULL AND verification_reviewer IS NOT NULL AND verification_reference IS NOT NULL
      AND length(btrim(verification_reviewer)) BETWEEN 1 AND 160
      AND length(btrim(verification_reference)) BETWEEN 1 AND 240
      AND (verification_issuer IS NULL OR length(btrim(verification_issuer)) BETWEEN 1 AND 120))
  );
