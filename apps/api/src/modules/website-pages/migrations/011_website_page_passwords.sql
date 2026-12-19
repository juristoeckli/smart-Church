CREATE TABLE website_page_passwords (
  department_id uuid NOT NULL,
  page_id uuid NOT NULL,
  draft_hash text,
  published_hash text,
  PRIMARY KEY (department_id, page_id),
  FOREIGN KEY (department_id, page_id) REFERENCES website_pages(department_id, id) ON DELETE CASCADE,
  CHECK (draft_hash IS NOT NULL OR published_hash IS NOT NULL),
  CHECK (draft_hash IS NULL OR draft_hash ~ '^scrypt[$]32768[$]8[$]3[$][0-9a-f]{64}[$][0-9a-f]{64}$'),
  CHECK (published_hash IS NULL OR published_hash ~ '^scrypt[$]32768[$]8[$]3[$][0-9a-f]{64}[$][0-9a-f]{64}$')
);

CREATE TABLE website_page_password_limits (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  window_start timestamptz NOT NULL,
  bucket text NOT NULL,
  attempts integer NOT NULL CHECK (attempts > 0),
  PRIMARY KEY (department_id,window_start,bucket)
);
