CREATE TABLE group_tag_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
  color TEXT NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  description TEXT NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  UNIQUE (department_id,id)
);

CREATE UNIQUE INDEX group_tag_definitions_department_name_idx
  ON group_tag_definitions(department_id,lower(name));

CREATE TABLE group_tag_assignments (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id,tag_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,tag_id) REFERENCES group_tag_definitions(department_id,id) ON DELETE CASCADE
);

CREATE INDEX group_tag_assignments_department_tag_idx
  ON group_tag_assignments(department_id,tag_id,group_id);

ALTER TABLE group_directory_views
  ADD COLUMN tag_id_filter UUID[] NOT NULL DEFAULT ARRAY[]::UUID[]
    CHECK (cardinality(tag_id_filter) <= 50);
