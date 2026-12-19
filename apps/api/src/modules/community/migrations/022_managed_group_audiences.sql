CREATE TABLE group_audience_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('target','age')),
  name TEXT NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order >= 0),
  UNIQUE (department_id,id,kind)
);

CREATE UNIQUE INDEX group_audience_definitions_scope_name_idx
  ON group_audience_definitions(department_id,kind,lower(name));

CREATE TABLE group_audience_assignments (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  definition_id UUID NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('target','age')),
  PRIMARY KEY (department_id,group_id,definition_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,definition_id,kind)
    REFERENCES group_audience_definitions(department_id,id,kind) ON DELETE CASCADE
);

CREATE UNIQUE INDEX group_audience_assignments_one_target_idx
  ON group_audience_assignments(department_id,group_id) WHERE kind = 'target';

CREATE INDEX group_audience_assignments_definition_idx
  ON group_audience_assignments(department_id,definition_id,kind,group_id);

ALTER TABLE group_directory_views
  ADD COLUMN target_group_filter TEXT NOT NULL DEFAULT '' CHECK (
    target_group_filter IN ('','uncategorized')
    OR (length(target_group_filter) = 36 AND target_group_filter ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
  ),
  ADD COLUMN age_group_filter UUID[] NOT NULL DEFAULT ARRAY[]::UUID[]
    CHECK (cardinality(age_group_filter) <= 50);
