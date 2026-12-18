CREATE TABLE person_mfa_policies (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  contact_id uuid NOT NULL,
  required boolean NOT NULL,
  revision integer NOT NULL CHECK (revision>0),
  PRIMARY KEY (department_id, contact_id),
  FOREIGN KEY (contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE
);

CREATE TABLE person_mfa_policy_audit (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE RESTRICT,
  contact_id uuid NOT NULL,
  actor_user_id uuid NOT NULL,
  required boolean NOT NULL,
  revision integer NOT NULL CHECK (revision>0),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX person_mfa_policy_audit_contact_idx ON person_mfa_policy_audit(department_id,contact_id,created_at DESC);
CREATE TRIGGER person_mfa_policy_tracking
  BEFORE INSERT OR UPDATE OR DELETE ON person_mfa_policies
  FOR EACH ROW EXECUTE FUNCTION track_person_mfa_policy_change();
CREATE CONSTRAINT TRIGGER person_mfa_policy_commit
  AFTER INSERT OR UPDATE OR DELETE ON person_mfa_policies
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();
