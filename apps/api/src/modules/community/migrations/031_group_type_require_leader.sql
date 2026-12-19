-- A group and its roster are restored and edited in the same transaction.
-- Validate the final state so a leader can be replaced atomically.
CREATE FUNCTION assert_group_type_active_leader(target_department uuid, target_group uuid, target_type uuid)
RETURNS void LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  group_missing_leader boolean;
BEGIN
  IF target_department IS NULL THEN
    RETURN;
  END IF;

  -- Serialize the final checks for a location. Read the committed state after
  -- getting the lock, so simultaneous removal of two leaders cannot both pass.
  PERFORM pg_advisory_xact_lock(hashtext('group-type-leaders:' || target_department::text));

  SELECT EXISTS (
    SELECT 1
    FROM church_groups grp
    JOIN group_type_definitions definition
      ON definition.department_id=grp.department_id AND definition.legacy_label=grp.group_type
    WHERE grp.department_id=target_department AND grp.status='active' AND grp.source_system IS NULL
      AND definition.requires_leader AND definition.archived_at IS NULL
      AND (target_group IS NULL OR grp.id=target_group)
      AND (target_type IS NULL OR definition.id=target_type)
      AND NOT EXISTS (
        SELECT 1 FROM group_members member
        JOIN contacts leader ON leader.id=member.contact_id AND leader.department_id=grp.department_id
        WHERE member.group_id=grp.id AND member.status='active' AND lower(btrim(member.role))='leader'
          AND leader.archived_at IS NULL
      )
  ) INTO group_missing_leader;

  IF group_missing_leader THEN
    RAISE EXCEPTION 'An active group of this type must have an active leader.'
      USING ERRCODE='23514', CONSTRAINT='group_type_requires_active_leader';
  END IF;
END;
$$;

CREATE FUNCTION validate_group_type_leadership() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target_group record;
BEGIN
  IF TG_TABLE_NAME='church_groups' THEN
    PERFORM assert_group_type_active_leader(NEW.department_id, NEW.id, NULL);
  ELSIF TG_TABLE_NAME='group_type_definitions' THEN
    PERFORM assert_group_type_active_leader(NEW.department_id, NULL, NEW.id);
  ELSIF TG_TABLE_NAME='group_members' THEN
    SELECT grp.id,grp.department_id INTO target_group FROM church_groups grp WHERE grp.id=OLD.group_id;
    PERFORM assert_group_type_active_leader(target_group.department_id, target_group.id, NULL);
  ELSE
    FOR target_group IN
      SELECT grp.department_id,grp.id FROM group_members member
      JOIN church_groups grp ON grp.id=member.group_id AND grp.department_id=OLD.department_id
      WHERE member.contact_id=OLD.id AND member.status='active' AND lower(btrim(member.role))='leader'
      ORDER BY grp.id
    LOOP
      PERFORM assert_group_type_active_leader(target_group.department_id, target_group.id, NULL);
    END LOOP;
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER validate_group_type_leadership_groups
  AFTER INSERT OR UPDATE OF status,group_type,department_id,source_system ON church_groups
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status='active' AND NEW.source_system IS NULL AND NEW.group_type<>'')
  EXECUTE FUNCTION validate_group_type_leadership();

CREATE CONSTRAINT TRIGGER validate_group_type_leadership_types
  AFTER INSERT OR UPDATE OF requires_leader,archived_at,department_id,legacy_label ON group_type_definitions
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.requires_leader AND NEW.archived_at IS NULL)
  EXECUTE FUNCTION validate_group_type_leadership();

CREATE CONSTRAINT TRIGGER validate_group_type_leadership_member_removal
  AFTER DELETE ON group_members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status='active' AND lower(btrim(OLD.role))='leader')
  EXECUTE FUNCTION validate_group_type_leadership();

CREATE CONSTRAINT TRIGGER validate_group_type_leadership_member_change
  AFTER UPDATE OF role,status,contact_id,group_id ON group_members DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status='active' AND lower(btrim(OLD.role))='leader'
    AND (OLD.status,OLD.role,OLD.contact_id,OLD.group_id) IS DISTINCT FROM
        (NEW.status,NEW.role,NEW.contact_id,NEW.group_id))
  EXECUTE FUNCTION validate_group_type_leadership();

CREATE CONSTRAINT TRIGGER validate_group_type_leadership_contact_change
  AFTER UPDATE OF archived_at,department_id ON contacts DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.archived_at IS NULL AND
    (NEW.archived_at IS NOT NULL OR OLD.department_id IS DISTINCT FROM NEW.department_id))
  EXECUTE FUNCTION validate_group_type_leadership();
