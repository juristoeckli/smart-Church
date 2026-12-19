-- Capture candidate accounts before changing group policy or qualification.
-- Compare their exact policy sources only after all changes/cascades in this
-- transaction. The common core trigger revokes credentials atomically at commit.
CREATE FUNCTION track_group_type_role_mfa_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE role_ids uuid[]; accounts uuid[];
BEGIN
  IF TG_OP='UPDATE' AND (OLD.id,OLD.department_id,OLD.group_type_id,OLD.kind,OLD.archived_at,OLD.mfa_required,OLD.mfa_policy_revision)
      IS NOT DISTINCT FROM (NEW.id,NEW.department_id,NEW.group_type_id,NEW.kind,NEW.archived_at,NEW.mfa_required,NEW.mfa_policy_revision) THEN
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN
    role_ids:=ARRAY[OLD.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id]);
  ELSIF TG_OP='INSERT' THEN
    role_ids:=ARRAY[NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[NEW.department_id]);
  ELSE
    role_ids:=ARRAY[OLD.id,NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id,NEW.department_id]);
  END IF;
  SELECT array_agg(DISTINCT link.user_id) INTO accounts
    FROM group_member_type_roles assignment JOIN department_memberships link
      ON link.department_id=assignment.department_id AND link.contact_id=assignment.contact_id
   WHERE assignment.group_type_role_id=ANY(role_ids);
  PERFORM remember_account_mfa_policy_state(accounts);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_group_type_role_mfa_change
  BEFORE INSERT OR UPDATE OR DELETE ON group_type_role_definitions FOR EACH ROW EXECUTE FUNCTION track_group_type_role_mfa_change();
CREATE CONSTRAINT TRIGGER flush_group_type_role_mfa_change
  AFTER INSERT OR UPDATE OR DELETE ON group_type_role_definitions DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

CREATE FUNCTION track_group_type_mfa_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE type_ids uuid[]; accounts uuid[];
BEGIN
  IF TG_OP='UPDATE' AND (OLD.id,OLD.department_id,OLD.legacy_label,OLD.archived_at)
      IS NOT DISTINCT FROM (NEW.id,NEW.department_id,NEW.legacy_label,NEW.archived_at) THEN RETURN NEW; END IF;
  IF TG_OP='DELETE' THEN
    type_ids:=ARRAY[OLD.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id]);
  ELSIF TG_OP='INSERT' THEN
    type_ids:=ARRAY[NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[NEW.department_id]);
  ELSE
    type_ids:=ARRAY[OLD.id,NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id,NEW.department_id]);
  END IF;
  SELECT array_agg(DISTINCT link.user_id) INTO accounts
    FROM group_type_role_definitions definition
    JOIN group_member_type_roles assignment
      ON assignment.department_id=definition.department_id AND assignment.group_type_role_id=definition.id
    JOIN department_memberships link
      ON link.department_id=assignment.department_id AND link.contact_id=assignment.contact_id
   WHERE definition.group_type_id=ANY(type_ids);
  PERFORM remember_account_mfa_policy_state(accounts);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_group_type_mfa_change
  BEFORE INSERT OR UPDATE OR DELETE ON group_type_definitions FOR EACH ROW EXECUTE FUNCTION track_group_type_mfa_change();
CREATE CONSTRAINT TRIGGER flush_group_type_mfa_change
  AFTER INSERT OR UPDATE OR DELETE ON group_type_definitions DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

CREATE FUNCTION track_group_membership_role_mfa_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND (OLD.department_id,OLD.group_id,OLD.contact_id,OLD.group_type_role_id)
      IS NOT DISTINCT FROM (NEW.department_id,NEW.group_id,NEW.contact_id,NEW.group_type_role_id) THEN RETURN NEW; END IF;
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
CREATE TRIGGER track_group_membership_role_mfa_change
  BEFORE INSERT OR UPDATE OR DELETE ON group_member_type_roles FOR EACH ROW EXECUTE FUNCTION track_group_membership_role_mfa_change();
CREATE CONSTRAINT TRIGGER flush_group_membership_role_mfa_change
  AFTER INSERT OR UPDATE OR DELETE ON group_member_type_roles DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

CREATE FUNCTION track_group_member_mfa_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE group_ids uuid[]; contact_ids uuid[]; location_ids uuid[]; accounts uuid[];
BEGIN
  IF TG_OP='UPDATE' AND (OLD.group_id,OLD.contact_id,OLD.status,OLD.role)
      IS NOT DISTINCT FROM (NEW.group_id,NEW.contact_id,NEW.status,NEW.role) THEN RETURN NEW; END IF;
  IF TG_OP='DELETE' THEN group_ids:=ARRAY[OLD.group_id]; contact_ids:=ARRAY[OLD.contact_id];
  ELSIF TG_OP='INSERT' THEN group_ids:=ARRAY[NEW.group_id]; contact_ids:=ARRAY[NEW.contact_id];
  ELSE group_ids:=ARRAY[OLD.group_id,NEW.group_id]; contact_ids:=ARRAY[OLD.contact_id,NEW.contact_id]; END IF;
  SELECT array_agg(DISTINCT department_id) INTO location_ids FROM (
    SELECT department_id FROM church_groups WHERE id=ANY(group_ids)
    UNION
    SELECT department_id FROM contacts WHERE id=ANY(contact_ids)
  ) locations;
  PERFORM lock_account_mfa_policy_locations(location_ids);
  SELECT array_agg(DISTINCT link.user_id) INTO accounts
    FROM church_groups grp JOIN department_memberships link ON link.department_id=grp.department_id
   WHERE grp.id=ANY(group_ids) AND link.contact_id=ANY(contact_ids);
  PERFORM remember_account_mfa_policy_state(accounts);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_group_member_mfa_change
  BEFORE INSERT OR UPDATE OR DELETE ON group_members FOR EACH ROW EXECUTE FUNCTION track_group_member_mfa_change();
CREATE CONSTRAINT TRIGGER flush_group_member_mfa_change
  AFTER INSERT OR UPDATE OR DELETE ON group_members DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();

CREATE FUNCTION track_group_mfa_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE group_ids uuid[]; accounts uuid[];
BEGIN
  IF TG_OP='UPDATE' AND (OLD.id,OLD.department_id,OLD.group_type,OLD.status,OLD.source_system)
      IS NOT DISTINCT FROM (NEW.id,NEW.department_id,NEW.group_type,NEW.status,NEW.source_system) THEN RETURN NEW; END IF;
  IF TG_OP='DELETE' THEN
    group_ids:=ARRAY[OLD.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id]);
  ELSIF TG_OP='INSERT' THEN
    group_ids:=ARRAY[NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[NEW.department_id]);
  ELSE
    group_ids:=ARRAY[OLD.id,NEW.id];
    PERFORM lock_account_mfa_policy_locations(ARRAY[OLD.department_id,NEW.department_id]);
  END IF;
  SELECT array_agg(DISTINCT link.user_id) INTO accounts
    FROM group_member_type_roles assignment JOIN department_memberships link
      ON link.department_id=assignment.department_id AND link.contact_id=assignment.contact_id
   WHERE assignment.group_id=ANY(group_ids);
  PERFORM remember_account_mfa_policy_state(accounts);
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER track_group_mfa_change
  BEFORE INSERT OR UPDATE OR DELETE ON church_groups FOR EACH ROW EXECUTE FUNCTION track_group_mfa_change();
CREATE CONSTRAINT TRIGGER flush_group_mfa_change
  AFTER INSERT OR UPDATE OR DELETE ON church_groups DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION flush_account_mfa_policy_changes();
CREATE INDEX group_member_type_roles_mfa_contact_idx
  ON group_member_type_roles(department_id,contact_id,group_id);
