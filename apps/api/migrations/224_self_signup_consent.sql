ALTER TABLE self_signup_requests ADD COLUMN consent_evidence JSONB
  CHECK (consent_evidence IS NULL OR (jsonb_typeof(consent_evidence)='object' AND octet_length(consent_evidence::text)<=32768));
