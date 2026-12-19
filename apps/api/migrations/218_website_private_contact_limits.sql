CREATE TABLE website_private_contact_limits (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  bucket text NOT NULL CHECK (bucket = 'site' OR bucket ~ '^[a-f0-9]{64}$'),
  attempts integer NOT NULL CHECK (attempts > 0),
  PRIMARY KEY (department_id, window_start, bucket)
);

-- Only hourly counters and keyed request fingerprints are retained here.
