ALTER TABLE group_type_role_definitions
  ADD COLUMN mfa_required boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_policy_revision integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT group_type_role_mfa_policy_revision_valid
    CHECK (mfa_policy_revision BETWEEN 0 AND revision AND (NOT mfa_required OR mfa_policy_revision>0));
