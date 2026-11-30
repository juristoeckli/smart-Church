ALTER TABLE app_users
  ADD COLUMN IF NOT EXISTS is_demo_account BOOLEAN NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS app_users_demo_account_idx
  ON app_users (id) WHERE is_demo_account;
