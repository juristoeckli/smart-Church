CREATE TABLE website_native_content_presentation (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('calendar-imported','calendar-manual','group-linked','group-manual','news-imported','news-manual')),
  content_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  draft jsonb NOT NULL CHECK (jsonb_typeof(draft) = 'object'),
  published jsonb CHECK (published IS NULL OR jsonb_typeof(published) = 'object'),
  published_at timestamptz,
  PRIMARY KEY (department_id,kind,content_id),
  CHECK ((published IS NULL) = (published_at IS NULL))
);
