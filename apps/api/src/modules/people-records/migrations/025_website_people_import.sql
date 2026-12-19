CREATE TABLE people_website_import_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  approvals JSONB NOT NULL CHECK (jsonb_typeof(approvals) = 'array' AND jsonb_array_length(approvals) <= 100),
  automatic BOOLEAN NOT NULL DEFAULT FALSE,
  last_import_at TIMESTAMPTZ,
  next_import_at TIMESTAMPTZ,
  CHECK (automatic = (next_import_at IS NOT NULL))
);

CREATE TABLE people_website_import_drafts (
  department_id UUID NOT NULL REFERENCES people_website_import_settings(department_id) ON DELETE CASCADE,
  contact_id UUID NOT NULL,
  imported_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  PRIMARY KEY (department_id, contact_id),
  FOREIGN KEY (contact_id, department_id) REFERENCES contacts(id, department_id) ON DELETE CASCADE
);

CREATE INDEX people_website_import_due_idx
  ON people_website_import_settings(next_import_at, department_id)
  WHERE automatic;
