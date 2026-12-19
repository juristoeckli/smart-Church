CREATE TABLE service_qualification_verification_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  qualification_id UUID NOT NULL,
  actor_user_id UUID REFERENCES app_users(id) ON DELETE SET NULL,
  reviewer TEXT NOT NULL CHECK (length(btrim(reviewer)) BETWEEN 1 AND 160),
  action TEXT NOT NULL CHECK (action IN ('verified','updated','cleared')),
  issuer TEXT CHECK (length(btrim(issuer)) BETWEEN 1 AND 120),
  reference TEXT CHECK (length(btrim(reference)) BETWEEN 1 AND 240),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (department_id,contact_id,qualification_id)
    REFERENCES contact_service_qualifications(department_id,contact_id,qualification_id) ON DELETE CASCADE,
  CHECK ((action='cleared' AND reference IS NULL AND issuer IS NULL) OR (action<>'cleared' AND reference IS NOT NULL))
);

CREATE INDEX service_qualification_verification_history_grant_idx
  ON service_qualification_verification_history(department_id,qualification_id,contact_id,recorded_at DESC,id DESC);

INSERT INTO service_qualification_verification_history(department_id,contact_id,qualification_id,actor_user_id,reviewer,action,issuer,reference,recorded_at)
SELECT department_id,contact_id,qualification_id,verified_by,verification_reviewer,'verified',verification_issuer,verification_reference,verified_at
  FROM contact_service_qualifications WHERE verified_at IS NOT NULL;
