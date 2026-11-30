ALTER TABLE service_staffing_roles
  ADD COLUMN IF NOT EXISTS allow_self_claim boolean NOT NULL DEFAULT false;

ALTER TABLE service_staffing_role_candidate_groups
  ADD COLUMN IF NOT EXISTS self_claim_allowed boolean NOT NULL DEFAULT false;
