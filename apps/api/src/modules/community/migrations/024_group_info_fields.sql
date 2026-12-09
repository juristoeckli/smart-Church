CREATE TABLE group_info_field_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 100 AND label = btrim(label)),
  kind TEXT NOT NULL CHECK (kind IN ('text','multiline','number','boolean','date','datetime','select','multiselect')),
  audience TEXT NOT NULL CHECK (audience IN ('location','members','leaders','managers')),
  active BOOLEAN NOT NULL DEFAULT TRUE,
  position INTEGER NOT NULL CHECK (position BETWEEN 0 AND 10000),
  revision INTEGER NOT NULL DEFAULT 1 CHECK (revision > 0),
  options JSONB NOT NULL DEFAULT '[]'::jsonb,
  UNIQUE (department_id,id),
  CHECK (CASE WHEN jsonb_typeof(options) <> 'array' THEN FALSE
              WHEN kind IN ('select','multiselect') THEN jsonb_array_length(options) BETWEEN 1 AND 100
              ELSE options = '[]'::jsonb END)
);

CREATE UNIQUE INDEX group_info_field_definitions_active_label_uidx
  ON group_info_field_definitions(department_id,lower(label)) WHERE active;
CREATE INDEX group_info_field_definitions_order_idx
  ON group_info_field_definitions(department_id,position,id);

CREATE TABLE group_info_value_sets (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  values JSONB NOT NULL CHECK (jsonb_typeof(values) = 'object'),
  PRIMARY KEY (department_id,group_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);
