CREATE TABLE website_site_identity (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  identity JSONB NOT NULL,
  CHECK (octet_length(identity::text) <= 32768),
  CHECK (jsonb_typeof(identity) = 'object'
    AND identity ?& ARRAY['organizationName','address','email','phone','socialLinks','serviceHours','googleVerification','bingVerification']
    AND identity - ARRAY['organizationName','address','email','phone','socialLinks','serviceHours','googleVerification','bingVerification'] = '{}'::jsonb),
  CHECK (jsonb_typeof(identity->'address') = 'object'
    AND (identity->'address') ?& ARRAY['line1','line2','postalCode','city','region','country']
    AND (identity->'address') - ARRAY['line1','line2','postalCode','city','region','country'] = '{}'::jsonb),
  CHECK (jsonb_typeof(identity->'organizationName') = 'string'
    AND jsonb_typeof(identity->'email') = 'string'
    AND jsonb_typeof(identity->'phone') = 'string'
    AND jsonb_typeof(identity->'googleVerification') = 'string'
    AND jsonb_typeof(identity->'bingVerification') = 'string'
    AND jsonb_typeof(identity->'socialLinks') = 'array'
    AND jsonb_typeof(identity->'serviceHours') = 'array'),
  CHECK (jsonb_array_length(identity->'socialLinks') <= 12),
  CHECK (jsonb_array_length(identity->'serviceHours') <= 28)
);
