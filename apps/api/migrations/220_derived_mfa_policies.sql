-- Optional module tables may be absent on installations without Community or
-- People Records. Core authentication still needs an authoritative policy lookup.
CREATE FUNCTION group_mfa_policy_storage_available() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT to_regclass('public.group_type_definitions') IS NOT NULL
    AND to_regclass('public.group_member_type_roles') IS NOT NULL
    AND EXISTS(SELECT 1 FROM pg_attribute
      WHERE attrelid=to_regclass('public.group_type_role_definitions') AND attname='mfa_required' AND NOT attisdropped)
    AND EXISTS(SELECT 1 FROM pg_attribute
      WHERE attrelid=to_regclass('public.group_type_role_definitions') AND attname='mfa_policy_revision' AND NOT attisdropped)
$$;
CREATE FUNCTION person_mfa_policy_storage_available() RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT to_regclass('public.person_mfa_policies') IS NOT NULL
$$;

-- Return exact qualifying sources, not user roles alone. The ordered signature
-- also distinguishes different qualifying assignments and revisions even when
-- an account still has another required role.
CREATE FUNCTION account_group_mfa_signature(account_id uuid) RETURNS text[] LANGUAGE plpgsql VOLATILE AS $$
DECLARE signature text[];
BEGIN
  IF NOT group_mfa_policy_storage_available() THEN RETURN ARRAY[]::text[]; END IF;
  EXECUTE $query$
    SELECT COALESCE(array_agg(source_key ORDER BY source_key),ARRAY[]::text[]) FROM (
      SELECT DISTINCT assignment.department_id::text||':'||assignment.contact_id::text||':'||assignment.group_id::text||':'
             ||definition.id::text||':'||definition.mfa_policy_revision::text AS source_key
        FROM app_users account
        JOIN department_memberships link ON link.user_id=account.id AND link.contact_id IS NOT NULL
        JOIN contacts person ON person.id=link.contact_id AND person.department_id=link.department_id AND person.archived_at IS NULL
        JOIN group_member_type_roles assignment ON assignment.department_id=link.department_id AND assignment.contact_id=link.contact_id
        JOIN group_members member ON member.group_id=assignment.group_id AND member.contact_id=assignment.contact_id AND member.status='active'
        JOIN church_groups grp ON grp.id=assignment.group_id AND grp.department_id=assignment.department_id
          AND grp.status='active' AND grp.source_system IS NULL
        JOIN group_type_role_definitions definition ON definition.id=assignment.group_type_role_id
          AND definition.department_id=assignment.department_id AND definition.archived_at IS NULL AND definition.mfa_required
        JOIN group_type_definitions kind ON kind.id=definition.group_type_id AND kind.department_id=definition.department_id
          AND kind.legacy_label=grp.group_type AND kind.archived_at IS NULL
        WHERE account.id=$1 AND NOT account.is_service_user AND NOT account.is_demo_account
          AND lower(btrim(member.role))=CASE definition.kind WHEN 'leadership' THEN 'leader' ELSE 'member' END
    ) sources
  $query$ INTO signature USING account_id;
  RETURN signature;
END;
$$;

CREATE FUNCTION account_person_mfa_signature(account_id uuid) RETURNS text[] LANGUAGE plpgsql VOLATILE AS $$
DECLARE signature text[];
BEGIN
  IF NOT person_mfa_policy_storage_available() THEN RETURN ARRAY[]::text[]; END IF;
  EXECUTE $query$
    SELECT COALESCE(array_agg(source_key ORDER BY source_key),ARRAY[]::text[]) FROM (
      SELECT DISTINCT policy.department_id::text||':'||policy.contact_id::text||':'||policy.revision::text AS source_key
        FROM app_users account
        JOIN department_memberships link ON link.user_id=account.id AND link.contact_id IS NOT NULL
        JOIN contacts person ON person.id=link.contact_id AND person.department_id=link.department_id
        JOIN person_mfa_policies policy ON policy.department_id=link.department_id AND policy.contact_id=link.contact_id AND policy.required
       WHERE account.id=$1 AND NOT account.is_service_user AND NOT account.is_demo_account
    ) sources
  $query$ INTO signature USING account_id;
  RETURN signature;
END;
$$;

CREATE FUNCTION account_group_mfa_required(account_id uuid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT cardinality(account_group_mfa_signature(account_id))>0
$$;
CREATE FUNCTION account_person_mfa_required(account_id uuid) RETURNS boolean LANGUAGE sql VOLATILE AS $$
  SELECT cardinality(account_person_mfa_signature(account_id))>0
$$;

-- Serialize all policy-source mutations within a location before reading their
-- original state, including changes that have no linked account yet. At READ
-- COMMITTED the subsequent queries see any source change that just committed.
CREATE FUNCTION lock_account_mfa_policy_locations(department_ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE location_id uuid;
BEGIN
  IF NOT group_mfa_policy_storage_available() AND NOT person_mfa_policy_storage_available() THEN RETURN; END IF;
  FOR location_id IN SELECT DISTINCT id FROM unnest(department_ids) ids(id) WHERE id IS NOT NULL ORDER BY id LOOP
    PERFORM pg_advisory_xact_lock(hashtextextended('account-mfa-policy:'||location_id::text,0));
  END LOOP;
END;
$$;

-- Track the original policy signature once per affected account in this
-- transaction. Deferred comparison handles cascades, bulk edits and replica
-- delete/reinsert without revoking credentials for an unchanged final state.
CREATE FUNCTION remember_account_mfa_policy_state(account_ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF COALESCE(cardinality(account_ids),0)=0 OR (NOT group_mfa_policy_storage_available() AND NOT person_mfa_policy_storage_available()) THEN RETURN; END IF;
  IF to_regclass('pg_temp.account_mfa_policy_before') IS NULL THEN
    CREATE TEMP TABLE account_mfa_policy_before (
      user_id uuid PRIMARY KEY, group_signature text[] NOT NULL, person_signature text[] NOT NULL
    ) ON COMMIT DROP;
  END IF;
  INSERT INTO pg_temp.account_mfa_policy_before(user_id,group_signature,person_signature)
    SELECT candidate.id,account_group_mfa_signature(candidate.id),account_person_mfa_signature(candidate.id)
      FROM (SELECT DISTINCT id FROM unnest(account_ids) ids(id) WHERE id IS NOT NULL) candidate
      WHERE NOT EXISTS(SELECT 1 FROM pg_temp.account_mfa_policy_before before_row WHERE before_row.user_id=candidate.id)
      ORDER BY candidate.id
    ON CONFLICT(user_id) DO NOTHING;
END;
$$;

CREATE FUNCTION remember_linked_contact_mfa_policy(department_ids uuid[],contact_ids uuid[]) RETURNS void LANGUAGE plpgsql AS $$
DECLARE accounts uuid[];
BEGIN
  IF COALESCE(cardinality(contact_ids),0)=0 THEN RETURN; END IF;
  PERFORM lock_account_mfa_policy_locations(department_ids);
  SELECT array_agg(DISTINCT link.user_id) INTO accounts
    FROM department_memberships link
   WHERE link.department_id=ANY(department_ids) AND link.contact_id=ANY(contact_ids);
  PERFORM remember_account_mfa_policy_state(accounts);
END;
$$;

CREATE FUNCTION flush_account_mfa_policy_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changed_accounts uuid[];
BEGIN
  IF to_regclass('pg_temp.account_mfa_policy_before') IS NULL THEN RETURN NULL; END IF;
  SELECT array_agg(before_row.user_id ORDER BY before_row.user_id) INTO changed_accounts
    FROM pg_temp.account_mfa_policy_before before_row
    WHERE before_row.group_signature IS DISTINCT FROM account_group_mfa_signature(before_row.user_id)
       OR before_row.person_signature IS DISTINCT FROM account_person_mfa_signature(before_row.user_id);

  IF COALESCE(cardinality(changed_accounts),0)>0 THEN
    -- Use the same account lock as TOTP consumption and session issuance.
    -- Deterministic order prevents multi-account policy updates from locking
    -- the same accounts in opposite orders. Personal MFA revision remains
    -- source-authoritative and unchanged by these derived policies.
    PERFORM id FROM app_users WHERE id=ANY(changed_accounts) AND NOT is_service_user AND NOT is_demo_account
      ORDER BY id FOR UPDATE;
    DELETE FROM auth_sessions session USING app_users account
      WHERE session.user_id=account.id AND account.id=ANY(changed_accounts)
        AND NOT account.is_service_user AND NOT account.is_demo_account;
    DELETE FROM auth_mfa_pending pending USING app_users account
      WHERE pending.user_id=account.id AND account.id=ANY(changed_accounts)
        AND NOT account.is_service_user AND NOT account.is_demo_account;
    UPDATE app_users SET api_key_hash=NULL WHERE id=ANY(changed_accounts)
      AND NOT is_service_user AND NOT is_demo_account AND api_key_hash IS NOT NULL;
  END IF;
  DELETE FROM pg_temp.account_mfa_policy_before;
  RETURN NULL;
END;
$$;

CREATE FUNCTION track_account_mfa_membership_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.user_id,OLD.department_id,OLD.contact_id) IS NOT DISTINCT FROM (NEW.user_id,NEW.department_id,NEW.contact_id) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN
    IF OLD.contact_id IS NOT NULL THEN
      PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id]);
      PERFORM remember_account_mfa_policy_state(ARRAY[OLD.user_id]);
    END IF;
    RETURN OLD;
  ELSIF TG_OP='INSERT' THEN
    IF NEW.contact_id IS NOT NULL THEN
      PERFORM lock_account_mfa_policy_locations(ARRAY[NEW.department_id]);
      PERFORM remember_account_mfa_policy_state(ARRAY[NEW.user_id]);
    END IF;
  ELSE
    IF OLD.contact_id IS NOT NULL OR NEW.contact_id IS NOT NULL THEN
      PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id,NEW.department_id]);
      PERFORM remember_account_mfa_policy_state(ARRAY[OLD.user_id,NEW.user_id]);
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_account_mfa_membership_change
  BEFORE INSERT OR UPDATE OR DELETE ON department_memberships FOR EACH ROW EXECUTE FUNCTION track_account_mfa_membership_change();
CREATE CONSTRAINT TRIGGER flush_account_mfa_membership_change
  AFTER INSERT OR UPDATE OR DELETE ON department_memberships DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

CREATE FUNCTION track_contact_mfa_policy_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.id,OLD.department_id,OLD.archived_at) IS NOT DISTINCT FROM (NEW.id,NEW.department_id,NEW.archived_at) THEN RETURN NEW; END IF;
  IF TG_OP='DELETE' THEN
    PERFORM remember_linked_contact_mfa_policy(ARRAY[OLD.department_id],ARRAY[OLD.id]); RETURN OLD;
  ELSIF TG_OP='INSERT' THEN
    PERFORM remember_linked_contact_mfa_policy(ARRAY[NEW.department_id],ARRAY[NEW.id]);
  ELSE
    PERFORM remember_linked_contact_mfa_policy(ARRAY[OLD.department_id,NEW.department_id],ARRAY[OLD.id,NEW.id]);
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_contact_mfa_policy_change
  BEFORE INSERT OR UPDATE OR DELETE ON contacts FOR EACH ROW EXECUTE FUNCTION track_contact_mfa_policy_change();
CREATE CONSTRAINT TRIGGER flush_contact_mfa_policy_change
  AFTER INSERT OR UPDATE OR DELETE ON contacts DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

-- Registered on person_mfa_policies by the optional People migration.
CREATE FUNCTION track_person_mfa_policy_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.department_id,OLD.contact_id,OLD.required,OLD.revision) IS NOT DISTINCT FROM (NEW.department_id,NEW.contact_id,NEW.required,NEW.revision) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN
    PERFORM remember_linked_contact_mfa_policy(ARRAY[OLD.department_id],ARRAY[OLD.contact_id]); RETURN OLD;
  ELSIF TG_OP='INSERT' THEN
    PERFORM remember_linked_contact_mfa_policy(ARRAY[NEW.department_id],ARRAY[NEW.contact_id]);
  ELSE
    PERFORM remember_linked_contact_mfa_policy(ARRAY[OLD.department_id,NEW.department_id],ARRAY[OLD.contact_id,NEW.contact_id]);
  END IF;
  RETURN NEW;
END;
$$;
