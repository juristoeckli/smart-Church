-- Local, installation-wide declaration versions retain the exact wording accepted.
CREATE TABLE installation_confidentiality_versions (
  installation_id UUID NOT NULL REFERENCES installations(id) ON DELETE RESTRICT,
  revision INTEGER NOT NULL CHECK (revision>=0),
  enabled BOOLEAN NOT NULL,
  text TEXT NOT NULL CHECK (char_length(text)<=20000 AND octet_length(text)<=80000),
  created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  actor_user_id UUID,
  PRIMARY KEY (installation_id,revision),
  CHECK (NOT enabled OR btrim(text,E' \n\r\t')<>''),
  CHECK (revision>0 OR (NOT enabled AND text='' AND actor_user_id IS NULL))
);

INSERT INTO installation_confidentiality_versions(installation_id,revision,enabled,text)
SELECT id,0,false,'' FROM installations WHERE is_current;

CREATE TABLE installation_confidentiality_acceptances (
  installation_id UUID NOT NULL,
  user_id UUID NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  accepted_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(installation_id,user_id,revision),
  FOREIGN KEY (installation_id,revision) REFERENCES installation_confidentiality_versions(installation_id,revision) ON DELETE RESTRICT,
  CHECK (revision>0)
);
CREATE INDEX installation_confidentiality_acceptance_user_idx
  ON installation_confidentiality_acceptances(user_id);

CREATE FUNCTION preserve_confidentiality_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Confidentiality history is immutable.' USING ERRCODE='23514';
END;
$$;
CREATE TRIGGER preserve_confidentiality_versions BEFORE UPDATE OR DELETE ON installation_confidentiality_versions
FOR EACH ROW EXECUTE FUNCTION preserve_confidentiality_history();
CREATE TRIGGER preserve_confidentiality_acceptances BEFORE UPDATE ON installation_confidentiality_acceptances
FOR EACH ROW EXECUTE FUNCTION preserve_confidentiality_history();

CREATE FUNCTION account_confidentiality_required(account_id uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT COALESCE((
    SELECT NOT account.is_service_user AND NOT account.is_demo_account AND policy.enabled
      AND NOT EXISTS (SELECT 1 FROM installation_confidentiality_acceptances acceptance
        WHERE acceptance.installation_id=policy.installation_id AND acceptance.user_id=account.id AND acceptance.revision=policy.revision)
    FROM app_users account
    CROSS JOIN LATERAL (
      SELECT version.installation_id,version.revision,version.enabled
      FROM installation_confidentiality_versions version JOIN installations installation ON installation.id=version.installation_id
      WHERE installation.is_current ORDER BY version.revision DESC LIMIT 1
    ) policy WHERE account.id=account_id
  ),false)
$$;
