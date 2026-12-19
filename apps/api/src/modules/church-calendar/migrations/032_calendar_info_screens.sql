CREATE TABLE church_calendar_info_screens (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  owner_user_id UUID NOT NULL,
  name TEXT NOT NULL CHECK (
    name = btrim(name) AND length(name) BETWEEN 1 AND 120 AND name !~ '[[:cntrl:]]'
  ),
  settings JSONB NOT NULL CHECK (jsonb_typeof(settings) = 'object' AND octet_length(settings::text) <= 4096),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_user_id, department_id) REFERENCES department_memberships(user_id, department_id) ON DELETE CASCADE
);

CREATE INDEX church_calendar_info_screens_owner_idx
  ON church_calendar_info_screens(department_id, owner_user_id, lower(name), id);
