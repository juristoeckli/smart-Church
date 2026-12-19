CREATE TABLE website_page_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  site_id UUID NOT NULL UNIQUE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title)),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  home_page_id UUID
);

CREATE TABLE website_pages (
  department_id UUID NOT NULL REFERENCES website_page_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  revision INTEGER NOT NULL CHECK (revision > 0),
  draft JSONB NOT NULL CHECK (jsonb_typeof(draft)='object'),
  published JSONB CHECK (published IS NULL OR jsonb_typeof(published)='object'),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id),
  UNIQUE (department_id,slug),
  CHECK ((published IS NULL)=(published_at IS NULL))
);

CREATE INDEX website_pages_published_idx ON website_pages(department_id,id)
  WHERE published IS NOT NULL;
