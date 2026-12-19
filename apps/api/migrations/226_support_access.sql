-- Named support operators are restricted to explicitly granted installation-local access.
ALTER TABLE app_users ADD COLUMN support_managed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE app_users ADD CONSTRAINT support_managed_personal_account
  CHECK (NOT support_managed OR (role='user' AND NOT is_service_user AND NOT is_demo_account
    AND NOT COALESCE('server_manage'=ANY(server_permissions),false)));

CREATE TABLE installation_support_state (
  installation_id UUID PRIMARY KEY REFERENCES installations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision>=0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE installation_support_requester_versions (
  installation_id UUID NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision>0),
  requester_user_ids UUID[] NOT NULL CHECK (cardinality(requester_user_ids) BETWEEN 1 AND 50),
  actor_user_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(installation_id,revision)
);

CREATE TABLE installation_support_access_grants (
  id UUID PRIMARY KEY,
  installation_id UUID NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  operator_user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  granted_by_user_id UUID NOT NULL,
  reason TEXT NOT NULL DEFAULT '' CHECK (length(reason)<=1000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  revoked_by_user_id UUID,
  CHECK (expires_at>created_at),
  CHECK (revoked_at IS NOT NULL OR revoked_by_user_id IS NULL)
);
CREATE INDEX installation_support_access_operator_idx
  ON installation_support_access_grants(installation_id,operator_user_id,expires_at DESC)
  WHERE revoked_at IS NULL;

CREATE TABLE installation_support_access_audit (
  id UUID PRIMARY KEY,
  installation_id UUID NOT NULL REFERENCES installations(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision>0),
  action TEXT NOT NULL CHECK (action IN ('requesters_updated','operator_marked','operator_unmarked','access_granted','access_revoked')),
  actor_user_id UUID,
  operator_user_id UUID,
  grant_id UUID,
  detail JSONB NOT NULL DEFAULT '{}'::jsonb CHECK(jsonb_typeof(detail)='object'),
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX installation_support_access_audit_idx
  ON installation_support_access_audit(installation_id,occurred_at DESC,id);

CREATE FUNCTION account_support_access_deadline(account_id UUID) RETURNS TIMESTAMPTZ LANGUAGE sql VOLATILE AS $$
  SELECT grant_row.expires_at
    FROM installation_support_access_grants grant_row
    JOIN installations installation ON installation.id=grant_row.installation_id AND installation.is_current
    JOIN app_users account ON account.id=grant_row.operator_user_id
    WHERE grant_row.operator_user_id=account_id AND account.support_managed
      AND grant_row.revoked_at IS NULL AND grant_row.expires_at>clock_timestamp()
    ORDER BY grant_row.expires_at DESC,grant_row.id DESC LIMIT 1
$$;

CREATE FUNCTION account_support_access_generation(account_id UUID) RETURNS TEXT LANGUAGE sql VOLATILE AS $$
  SELECT grant_row.id::text
    FROM installation_support_access_grants grant_row
    JOIN installations installation ON installation.id=grant_row.installation_id AND installation.is_current
    JOIN app_users account ON account.id=grant_row.operator_user_id
    WHERE grant_row.operator_user_id=account_id AND account.support_managed
      AND grant_row.revoked_at IS NULL AND grant_row.expires_at>clock_timestamp()
    ORDER BY grant_row.expires_at DESC,grant_row.id DESC LIMIT 1
$$;

CREATE FUNCTION account_support_access_allowed(account_id UUID) RETURNS BOOLEAN LANGUAGE sql VOLATILE AS $$
  SELECT COALESCE((SELECT NOT account.support_managed OR account_support_access_deadline(account.id) IS NOT NULL
    FROM app_users account WHERE account.id=account_id),false)
$$;
