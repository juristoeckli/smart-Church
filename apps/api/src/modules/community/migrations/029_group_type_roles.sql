CREATE TABLE group_type_role_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  group_type_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (name=btrim(name) AND length(name) BETWEEN 1 AND 80 AND name !~ '[[:cntrl:]]'),
  abbreviation TEXT NOT NULL CHECK (abbreviation=btrim(abbreviation) AND length(abbreviation) BETWEEN 1 AND 24 AND abbreviation !~ '[[:cntrl:]]'),
  kind TEXT NOT NULL CHECK (kind IN ('leadership','participation')),
  hidden BOOLEAN NOT NULL DEFAULT FALSE,
  is_default BOOLEAN NOT NULL DEFAULT FALSE CHECK (NOT is_default OR (kind='participation' AND NOT hidden AND archived_at IS NULL)),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 10000),
  archived_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
  growth_step_id UUID,
  UNIQUE (department_id,id),
  FOREIGN KEY (department_id,group_type_id) REFERENCES group_type_definitions(department_id,id) ON DELETE CASCADE
);

CREATE UNIQUE INDEX group_type_role_definitions_name_idx ON group_type_role_definitions(group_type_id,lower(name));
CREATE UNIQUE INDEX group_type_role_definitions_abbreviation_idx ON group_type_role_definitions(group_type_id,lower(abbreviation));
CREATE UNIQUE INDEX group_type_role_definitions_default_idx ON group_type_role_definitions(group_type_id) WHERE is_default;
CREATE INDEX group_type_role_definitions_growth_step_idx ON group_type_role_definitions(department_id,growth_step_id) WHERE growth_step_id IS NOT NULL;

CREATE TABLE group_member_type_roles (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  contact_id UUID NOT NULL,
  group_type_role_id UUID NOT NULL,
  PRIMARY KEY (group_id,contact_id),
  FOREIGN KEY (group_id,contact_id) REFERENCES group_members(group_id,contact_id) ON UPDATE CASCADE ON DELETE CASCADE,
  FOREIGN KEY (department_id,group_type_role_id) REFERENCES group_type_role_definitions(department_id,id) ON DELETE CASCADE
);

CREATE INDEX group_member_type_roles_definition_idx ON group_member_type_roles(department_id,group_type_role_id);

CREATE FUNCTION validate_group_member_type_role() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM group_members member
    JOIN church_groups grp ON grp.id=member.group_id AND grp.department_id=NEW.department_id AND grp.source_system IS NULL
    JOIN contacts person ON person.id=member.contact_id AND person.department_id=grp.department_id
    JOIN group_type_role_definitions definition ON definition.department_id=grp.department_id AND definition.id=NEW.group_type_role_id
    WHERE member.group_id=NEW.group_id AND member.contact_id=NEW.contact_id
      AND lower(btrim(member.role))=CASE definition.kind WHEN 'leadership' THEN 'leader' ELSE 'member' END
  ) THEN
    RAISE EXCEPTION 'Managed group role requires a matching native membership at this location' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER validate_group_member_type_role
  BEFORE INSERT OR UPDATE ON group_member_type_roles
  FOR EACH ROW EXECUTE FUNCTION validate_group_member_type_role();

CREATE FUNCTION clear_incompatible_group_member_type_role() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM group_member_type_roles assignment
  USING group_type_role_definitions definition
  WHERE assignment.group_id=NEW.group_id AND assignment.contact_id=NEW.contact_id
    AND definition.department_id=assignment.department_id AND definition.id=assignment.group_type_role_id
    AND lower(btrim(NEW.role))<>CASE definition.kind WHEN 'leadership' THEN 'leader' ELSE 'member' END;
  RETURN NEW;
END;
$$;

CREATE TRIGGER clear_incompatible_group_member_type_role
  AFTER UPDATE OF role ON group_members
  FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
  EXECUTE FUNCTION clear_incompatible_group_member_type_role();
