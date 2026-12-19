CREATE TABLE community_feed_discovery_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL CHECK (revision > 0),
  sites JSONB NOT NULL CHECK (jsonb_typeof(sites)='array' AND jsonb_array_length(sites)<=12),
  group_ids UUID[] NOT NULL CHECK (
    cardinality(group_ids)<=20 AND COALESCE(array_ndims(group_ids),1)=1 AND array_position(group_ids,NULL::UUID) IS NULL
  )
);
