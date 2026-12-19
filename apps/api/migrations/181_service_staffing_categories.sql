CREATE TABLE service_staffing_categories (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  category_key TEXT NOT NULL CHECK (char_length(category_key) BETWEEN 1 AND 240),
  name TEXT NOT NULL CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80),
  description TEXT NOT NULL DEFAULT '' CHECK (char_length(description) <= 500),
  member_visible BOOLEAN NOT NULL DEFAULT TRUE,
  hidden_by_default BOOLEAN NOT NULL DEFAULT FALSE,
  sort_order INTEGER NOT NULL DEFAULT 0 CHECK (sort_order BETWEEN 0 AND 10000),
  PRIMARY KEY (department_id, category_key)
);
