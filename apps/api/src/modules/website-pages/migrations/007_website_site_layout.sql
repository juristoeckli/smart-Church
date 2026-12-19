CREATE TABLE website_site_layout (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  layout JSONB NOT NULL,
  CHECK (
    jsonb_typeof(layout) = 'object'
    AND layout ?& ARRAY['headerLayout','headerTone','footerTone','stickyHeader','showHomeLink','showHeaderLogo',
      'showFooterLogo','footerDisplay','footerText','backToTop','headerActions','footerLinks']
    AND layout - ARRAY['headerLayout','headerTone','footerTone','stickyHeader','showHomeLink','showHeaderLogo',
      'showFooterLogo','footerDisplay','footerText','backToTop','headerActions','footerLinks'] = '{}'::jsonb
    AND layout->>'headerLayout' IN ('stacked','inline','centered')
    AND layout->>'headerTone' IN ('canvas','panel','accent')
    AND layout->>'footerTone' IN ('canvas','panel','accent')
    AND layout->>'footerDisplay' IN ('standard','expanded')
    AND jsonb_typeof(layout->'stickyHeader') = 'boolean'
    AND jsonb_typeof(layout->'showHomeLink') = 'boolean'
    AND jsonb_typeof(layout->'showHeaderLogo') = 'boolean'
    AND jsonb_typeof(layout->'showFooterLogo') = 'boolean'
    AND jsonb_typeof(layout->'backToTop') = 'boolean'
    AND jsonb_typeof(layout->'footerText') = 'string'
    AND char_length(layout->>'footerText') <= 4000
  ),
  CHECK (CASE WHEN jsonb_typeof(layout->'headerActions') = 'array' THEN jsonb_array_length(layout->'headerActions') <= 4 ELSE FALSE END),
  CHECK (CASE WHEN jsonb_typeof(layout->'footerLinks') = 'array' THEN jsonb_array_length(layout->'footerLinks') <= 12 ELSE FALSE END)
);
