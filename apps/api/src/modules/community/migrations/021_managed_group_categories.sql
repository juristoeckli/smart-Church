CREATE TABLE group_category_definitions (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (name = btrim(name) AND length(name) BETWEEN 1 AND 80),
  UNIQUE (department_id,id)
);

CREATE UNIQUE INDEX group_category_definitions_department_name_idx
  ON group_category_definitions(department_id,lower(name));

CREATE TABLE group_category_assignments (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  category_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,category_id) REFERENCES group_category_definitions(department_id,id) ON DELETE CASCADE
);

CREATE INDEX group_category_assignments_department_category_idx
  ON group_category_assignments(department_id,category_id,group_id);

ALTER TABLE group_directory_views
  ADD COLUMN category_filter TEXT NOT NULL DEFAULT '' CHECK (
    category_filter IN ('','uncategorized')
    OR (length(category_filter) = 36 AND category_filter ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$')
  ),
  DROP CONSTRAINT group_directory_views_sort_order_check,
  ADD CONSTRAINT group_directory_views_sort_order_check
    CHECK (sort_order IN ('name_asc','name_desc','members_desc','start_desc','category_asc'));
