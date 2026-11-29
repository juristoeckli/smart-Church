CREATE TABLE IF NOT EXISTS service_staffing_roles (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
  category TEXT NOT NULL DEFAULT '' CHECK (char_length(category) <= 80),
  event_chat_allowed BOOLEAN NOT NULL DEFAULT true,
  archived_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS service_staffing_roles_active_key
  ON service_staffing_roles (department_id,lower(trim(name)),lower(trim(category))) WHERE archived_at IS NULL;
