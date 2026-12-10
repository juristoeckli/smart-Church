CREATE TABLE community_website_groups_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  page_id UUID UNIQUE NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title)),
  layout TEXT NOT NULL CHECK (layout IN ('cards','list')),
  display_limit INTEGER NOT NULL CHECK (display_limit BETWEEN 1 AND 100),
  category_ids UUID[] NOT NULL CHECK (
    cardinality(category_ids)<=100 AND COALESCE(array_ndims(category_ids),1)=1
    AND COALESCE(array_lower(category_ids,1),1)=1 AND array_position(category_ids,NULL::UUID) IS NULL
  ),
  target_group_ids UUID[] NOT NULL CHECK (
    cardinality(target_group_ids)<=100 AND COALESCE(array_ndims(target_group_ids),1)=1
    AND COALESCE(array_lower(target_group_ids,1),1)=1 AND array_position(target_group_ids,NULL::UUID) IS NULL
  ),
  age_group_ids UUID[] NOT NULL CHECK (
    cardinality(age_group_ids)<=100 AND COALESCE(array_ndims(age_group_ids),1)=1
    AND COALESCE(array_lower(age_group_ids,1),1)=1 AND array_position(age_group_ids,NULL::UUID) IS NULL
  ),
  enabled BOOLEAN NOT NULL,
  last_import_at TIMESTAMPTZ,
  next_import_at TIMESTAMPTZ,
  CHECK (enabled=(next_import_at IS NOT NULL))
);

CREATE TABLE community_website_group_ids (
  department_id UUID NOT NULL REFERENCES community_website_groups_settings(department_id) ON DELETE CASCADE,
  group_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id)
);

CREATE INDEX community_website_groups_due_idx ON community_website_groups_settings(next_import_at,department_id) WHERE enabled;
