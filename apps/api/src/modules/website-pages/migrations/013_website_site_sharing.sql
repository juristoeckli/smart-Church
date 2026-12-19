CREATE TABLE website_site_sharing (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision > 0),
  channels jsonb NOT NULL CHECK (jsonb_typeof(channels) = 'array')
);
