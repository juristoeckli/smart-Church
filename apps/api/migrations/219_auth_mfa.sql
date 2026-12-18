ALTER TABLE app_users
  ADD COLUMN mfa_required boolean NOT NULL DEFAULT false,
  ADD COLUMN mfa_secret text,
  ADD COLUMN mfa_last_used_step bigint CHECK (mfa_last_used_step>=0),
  ADD COLUMN mfa_recovery_hashes jsonb NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN mfa_revision integer NOT NULL DEFAULT 0 CHECK (mfa_revision>=0),
  ADD COLUMN mfa_recovery_generation integer NOT NULL DEFAULT 0 CHECK (mfa_recovery_generation>=0),
  ADD COLUMN mfa_failed_attempts integer NOT NULL DEFAULT 0 CHECK (mfa_failed_attempts BETWEEN 0 AND 20),
  ADD COLUMN mfa_locked_until timestamptz,
  ADD CONSTRAINT app_users_mfa_secret_format CHECK (mfa_secret IS NULL OR mfa_secret ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{27}\.[A-Za-z0-9_-]{22}$'),
  ADD CONSTRAINT app_users_mfa_recovery_shape CHECK (jsonb_typeof(mfa_recovery_hashes)='array' AND jsonb_array_length(mfa_recovery_hashes)<=10),
  ADD CONSTRAINT app_users_mfa_unenrolled CHECK (mfa_secret IS NOT NULL OR (mfa_last_used_step IS NULL AND mfa_recovery_hashes='[]'::jsonb)),
  ADD CONSTRAINT app_users_mfa_generation CHECK (mfa_recovery_generation<=mfa_revision AND (mfa_secret IS NULL OR mfa_recovery_generation>0) AND (NOT mfa_required OR mfa_revision>0)),
  ADD CONSTRAINT app_users_mfa_service_account CHECK (NOT is_service_user OR (NOT mfa_required AND mfa_secret IS NULL AND mfa_failed_attempts=0 AND mfa_locked_until IS NULL));

ALTER TABLE auth_sessions
  ADD COLUMN mfa_revision integer NOT NULL DEFAULT 0 CHECK (mfa_revision>=0),
  ADD COLUMN mfa_verified boolean NOT NULL DEFAULT false;

-- Challenges are local and short-lived, and never replicate. A user has at
-- most one outstanding password-verified challenge; its raw token is never stored.
CREATE TABLE auth_mfa_pending (
  user_id uuid PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  kind text NOT NULL CHECK (kind IN ('login','required_enrollment','settings_enrollment')),
  seed_cipher text CHECK (seed_cipher IS NULL OR seed_cipher ~ '^v1\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{27}\.[A-Za-z0-9_-]{22}$'),
  expected_revision integer NOT NULL CHECK (expected_revision>=0),
  password_fingerprint text NOT NULL CHECK (password_fingerprint ~ '^[0-9a-f]{64}$'),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  CHECK ((kind='login')=(seed_cipher IS NULL))
);
CREATE INDEX auth_mfa_pending_expiry_idx ON auth_mfa_pending(expires_at);

-- Administrative or personal factor changes retain only historical account
-- identifiers and action, never passwords, tokens, OTPs, or recovery codes.
CREATE TABLE auth_mfa_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id uuid NOT NULL,
  target_user_id uuid NOT NULL,
  action text NOT NULL CHECK (action IN ('enrolled','disabled','recovery-rotated','required-enabled','required-disabled','reset')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX auth_mfa_audit_target_idx ON auth_mfa_audit(target_user_id,created_at DESC,id DESC);
