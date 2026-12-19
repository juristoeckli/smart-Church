CREATE TABLE website_site_appearance (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  appearance JSONB NOT NULL,
  CHECK (
    jsonb_typeof(appearance) = 'object'
    AND appearance ?& ARRAY['theme','typography','palette','custom']
    AND appearance - ARRAY['theme','typography','palette','custom'] = '{}'::jsonb
    AND appearance->>'theme' IN ('default','modern','classic')
    AND appearance->>'typography' IN ('default','sans','serif')
    AND appearance->>'palette' IN ('default','ocean','plum','custom')
    AND jsonb_typeof(appearance->'theme') = 'string'
    AND jsonb_typeof(appearance->'typography') = 'string'
    AND jsonb_typeof(appearance->'palette') = 'string'
  ),
  CHECK (
    CASE WHEN appearance->>'palette' = 'custom' THEN
      jsonb_typeof(appearance->'custom') = 'object'
      AND (appearance->'custom') ?& ARRAY['light','dark']
      AND (appearance->'custom') - ARRAY['light','dark'] = '{}'::jsonb
      AND jsonb_typeof(appearance#>'{custom,light}') = 'object'
      AND jsonb_typeof(appearance#>'{custom,dark}') = 'object'
      AND (appearance#>'{custom,light}') ?& ARRAY['canvas','panel','ink','line','accent','muted']
      AND (appearance#>'{custom,dark}') ?& ARRAY['canvas','panel','ink','line','accent','muted']
      AND (appearance#>'{custom,light}') - ARRAY['canvas','panel','ink','line','accent','muted'] = '{}'::jsonb
      AND (appearance#>'{custom,dark}') - ARRAY['canvas','panel','ink','line','accent','muted'] = '{}'::jsonb
      AND jsonb_array_length(jsonb_path_query_array(appearance, '$.custom.*.* ? (@.type() == "string" && @ like_regex "^#[0-9a-f]{6}$")')) = 12
    ELSE appearance->'custom' = 'null'::jsonb END
  )
);