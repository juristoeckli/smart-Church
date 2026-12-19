-- Explicit, site-scoped verification of guardian consent authority for People contacts.
CREATE TABLE privacy_consent_guardian_authorizations (
  department_id uuid NOT NULL,
  child_contact_id uuid NOT NULL,
  guardian_user_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  active boolean NOT NULL,
  guardian_display_name text NOT NULL CHECK (length(guardian_display_name) BETWEEN 1 AND 200),
  actor_user_id uuid,
  reason text NOT NULL CHECK (reason IN ('verified','revoked','membership_removed','merged')),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (department_id,child_contact_id,guardian_user_id),
  FOREIGN KEY (child_contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE,
  CHECK (reason <> 'verified' OR active),
  CHECK (reason NOT IN ('revoked','membership_removed') OR NOT active)
);
CREATE INDEX privacy_consent_guardian_active_idx
  ON privacy_consent_guardian_authorizations(department_id,guardian_user_id,child_contact_id) WHERE active;

CREATE TABLE privacy_consent_guardian_authorization_history (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id uuid NOT NULL,
  child_contact_id uuid NOT NULL,
  original_child_contact_id uuid NOT NULL,
  guardian_user_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  active boolean NOT NULL,
  guardian_display_name text NOT NULL CHECK (length(guardian_display_name) BETWEEN 1 AND 200),
  actor_user_id uuid,
  reason text NOT NULL CHECK (reason IN ('verified','revoked','membership_removed','merged')),
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  FOREIGN KEY (child_contact_id,department_id) REFERENCES contacts(id,department_id) ON DELETE CASCADE,
  CHECK (reason <> 'verified' OR active),
  CHECK (reason NOT IN ('revoked','membership_removed') OR NOT active)
);
CREATE INDEX privacy_consent_guardian_history_contact_idx
  ON privacy_consent_guardian_authorization_history(department_id,child_contact_id,recorded_at DESC,id);

-- Retain verification history after an account leaves the site, but expire its
-- authority immediately. Recreating the membership does not reactivate it.
CREATE FUNCTION revoke_privacy_guardian_membership() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('smart_church.redundancy_restore', TRUE) = 'on' THEN RETURN OLD; END IF;
  WITH revoked AS (
    UPDATE privacy_consent_guardian_authorizations
       SET active=false,revision=LEAST(revision::bigint+1,2147483647)::integer,
           actor_user_id=NULL,reason='membership_removed',updated_at=clock_timestamp()
       WHERE department_id=OLD.department_id AND guardian_user_id=OLD.user_id AND active
       RETURNING *
  )
  INSERT INTO privacy_consent_guardian_authorization_history(
    department_id,child_contact_id,original_child_contact_id,guardian_user_id,revision,active,
    guardian_display_name,actor_user_id,reason,recorded_at
  )
  SELECT department_id,child_contact_id,child_contact_id,guardian_user_id,revision,active,
    guardian_display_name,actor_user_id,reason,updated_at FROM revoked;
  RETURN OLD;
END
$$;
CREATE TRIGGER revoke_privacy_guardian_on_membership_delete
  AFTER DELETE ON department_memberships FOR EACH ROW
  EXECUTE FUNCTION revoke_privacy_guardian_membership();
