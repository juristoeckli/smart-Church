CREATE TABLE website_sidebar_elements (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  draft JSONB NOT NULL CHECK (jsonb_typeof(draft)='object'),
  published JSONB CHECK (published IS NULL OR jsonb_typeof(published)='object'),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id),
  CHECK ((published IS NULL)=(published_at IS NULL))
);

CREATE UNIQUE INDEX website_sidebar_elements_draft_slug ON website_sidebar_elements(department_id,(draft->>'slug'));
CREATE UNIQUE INDEX website_sidebar_elements_published_slug ON website_sidebar_elements(department_id,(published->>'slug')) WHERE published IS NOT NULL;

CREATE TABLE website_sidebar_groups (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  draft JSONB NOT NULL CHECK (jsonb_typeof(draft)='object'),
  published JSONB CHECK (published IS NULL OR jsonb_typeof(published)='object'),
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id),
  CHECK ((published IS NULL)=(published_at IS NULL))
);

CREATE UNIQUE INDEX website_sidebar_groups_draft_slug ON website_sidebar_groups(department_id,(draft->>'slug'));
CREATE UNIQUE INDEX website_sidebar_groups_published_slug ON website_sidebar_groups(department_id,(published->>'slug')) WHERE published IS NOT NULL;

CREATE TABLE website_sidebar_defaults (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  entries JSONB NOT NULL CHECK (jsonb_typeof(entries)='array' AND jsonb_array_length(entries)<=12)
);
