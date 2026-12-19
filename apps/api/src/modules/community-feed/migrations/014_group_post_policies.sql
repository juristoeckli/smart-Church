CREATE TABLE community_group_type_post_policies (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  group_type_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  enabled BOOLEAN NOT NULL,
  default_enabled BOOLEAN NOT NULL,
  authoring TEXT NOT NULL CHECK (authoring IN ('members', 'leaders', 'roles')),
  role_ids UUID[] NOT NULL,
  default_visibility TEXT NOT NULL CHECK (default_visibility IN ('location', 'members')),
  max_visibility TEXT NOT NULL CHECK (max_visibility IN ('location', 'members')),
  default_comments_enabled BOOLEAN NOT NULL,
  PRIMARY KEY (department_id, group_type_id),
  CHECK (
    (authoring = 'roles' AND cardinality(role_ids) BETWEEN 1 AND 100 AND array_ndims(role_ids) = 1
      AND array_position(role_ids, NULL::UUID) IS NULL)
    OR (authoring <> 'roles' AND cardinality(role_ids) = 0)
  ),
  CHECK (max_visibility = 'location' OR default_visibility = 'members')
);

CREATE TABLE community_group_post_policies (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  group_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  enabled BOOLEAN,
  authoring TEXT CHECK (authoring IN ('members', 'leaders', 'roles')),
  role_ids UUID[],
  default_visibility TEXT CHECK (default_visibility IN ('location', 'members')),
  max_visibility TEXT CHECK (max_visibility IN ('location', 'members')),
  default_comments_enabled BOOLEAN,
  PRIMARY KEY (department_id, group_id),
  FOREIGN KEY (department_id, group_id) REFERENCES church_groups(department_id, id) ON DELETE CASCADE,
  CHECK (
    (authoring = 'roles' AND role_ids IS NOT NULL AND cardinality(role_ids) BETWEEN 1 AND 100
      AND array_ndims(role_ids) = 1 AND array_position(role_ids, NULL::UUID) IS NULL)
    OR (authoring IS DISTINCT FROM 'roles' AND role_ids IS NULL)
  ),
  CHECK (max_visibility IS DISTINCT FROM 'members' OR default_visibility IS DISTINCT FROM 'location')
);
