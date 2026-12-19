CREATE TABLE group_type_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  legacy_label TEXT NOT NULL CHECK (legacy_label=btrim(legacy_label) AND length(legacy_label) BETWEEN 1 AND 80),
  name TEXT NOT NULL CHECK (name=btrim(name) AND length(name) BETWEEN 1 AND 80),
  plural_name TEXT NOT NULL CHECK (plural_name=btrim(plural_name) AND length(plural_name) BETWEEN 1 AND 80),
  code TEXT NOT NULL CHECK (code ~ '^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$'),
  color TEXT NOT NULL CHECK (color ~ '^#[0-9a-f]{6}$'),
  description TEXT NOT NULL DEFAULT '' CHECK (description=btrim(description) AND length(description)<=1000),
  position INTEGER NOT NULL DEFAULT 0 CHECK (position BETWEEN 0 AND 10000),
  archived_at TIMESTAMPTZ,
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision>0),
  UNIQUE (department_id,id),
  UNIQUE (department_id,legacy_label)
);

CREATE UNIQUE INDEX group_type_definitions_department_name_idx
  ON group_type_definitions(department_id,lower(name));
CREATE UNIQUE INDEX group_type_definitions_department_code_idx
  ON group_type_definitions(department_id,lower(code));
