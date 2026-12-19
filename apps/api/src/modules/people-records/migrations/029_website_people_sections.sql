CREATE TABLE people_website_sections (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision>0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title) AND title !~ '[[:cntrl:]]'),
  selection JSONB NOT NULL CHECK (
    jsonb_typeof(selection)='object' AND CASE selection->>'mode'
      WHEN 'cards' THEN CASE WHEN jsonb_typeof(selection->'cardIds')='array'
        THEN jsonb_array_length(selection->'cardIds') BETWEEN 1 AND 100 AND selection - ARRAY['mode','cardIds']='{}'::jsonb
        ELSE FALSE END
      WHEN 'tag' THEN COALESCE(jsonb_typeof(selection->'tagId')='string' AND selection - ARRAY['mode','tagId']='{}'::jsonb,FALSE)
      WHEN 'role' THEN COALESCE(jsonb_typeof(selection->'approval')='object' AND selection - ARRAY['mode','approval']='{}'::jsonb,FALSE)
      ELSE FALSE END
  ),
  max_cards INTEGER NOT NULL CHECK (max_cards BETWEEN 1 AND 100),
  show_email BOOLEAN NOT NULL DEFAULT FALSE,
  show_phone BOOLEAN NOT NULL DEFAULT FALSE,
  show_portraits BOOLEAN NOT NULL DEFAULT FALSE,
  published_at TIMESTAMPTZ
);

CREATE INDEX people_website_sections_by_site_idx ON people_website_sections(department_id,lower(title),id);
