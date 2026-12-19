CREATE TABLE community_website_post_import_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  publication_id UUID NOT NULL UNIQUE,
  revision INTEGER NOT NULL CHECK (revision>0),
  group_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[] CHECK (
    cardinality(group_ids)<=100 AND COALESCE(array_ndims(group_ids),1)=1
    AND COALESCE(array_lower(group_ids,1),1)=1 AND array_position(group_ids,NULL::UUID) IS NULL
  ),
  token_hash TEXT UNIQUE CHECK (token_hash ~ '^[a-f0-9]{64}$')
);
