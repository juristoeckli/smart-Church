CREATE TABLE website_site_branding (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  branding JSONB NOT NULL,
  CHECK (
    jsonb_typeof(branding) = 'object'
    AND branding ?& ARRAY['lightLogoId','darkLogoId','faviconId','appleTouchIconId']
    AND branding - ARRAY['lightLogoId','darkLogoId','faviconId','appleTouchIconId'] = '{}'::jsonb
    AND jsonb_array_length(jsonb_path_query_array(branding,
      'strict $.* ? (@.type() == "null" || (@.type() == "string" && @ like_regex "^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"))')) = 4
  )
);