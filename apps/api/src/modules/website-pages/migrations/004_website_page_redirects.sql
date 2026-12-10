CREATE TABLE website_page_redirects (
  department_id UUID NOT NULL REFERENCES website_page_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  source_path TEXT COLLATE "C" NOT NULL CHECK (
    source_path ~ '^(/[A-Za-z0-9._~-]{1,80}){1,16}$' AND source_path !~ '(^|/)[.]{1,2}(/|$)'
  ),
  target_page_id UUID NOT NULL,
  http_status INTEGER NOT NULL CHECK (http_status IN (301,302)),
  enabled BOOLEAN NOT NULL,
  PRIMARY KEY (department_id,id),
  UNIQUE (department_id,source_path)
);
