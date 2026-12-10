CREATE TABLE community_website_news_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  page_id UUID UNIQUE NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title)),
  display_limit INTEGER NOT NULL CHECK (display_limit BETWEEN 1 AND 50),
  group_ids UUID[] NOT NULL CHECK (
    cardinality(group_ids)<=100 AND COALESCE(array_ndims(group_ids),1)=1
    AND COALESCE(array_lower(group_ids,1),1)=1 AND array_position(group_ids,NULL::UUID) IS NULL
  ),
  enabled BOOLEAN NOT NULL,
  last_import_at TIMESTAMPTZ,
  next_import_at TIMESTAMPTZ,
  import_complete BOOLEAN,
  CHECK (enabled=(next_import_at IS NOT NULL)),
  CHECK ((last_import_at IS NULL)=(import_complete IS NULL))
);

CREATE TABLE community_website_news_posts (
  department_id UUID NOT NULL REFERENCES community_website_news_settings(department_id) ON DELETE CASCADE,
  publication_id UUID NOT NULL,
  post_id UUID NOT NULL,
  group_id UUID NOT NULL,
  group_name TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  published_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (department_id,publication_id,post_id)
);

CREATE INDEX community_website_news_due_idx ON community_website_news_settings(next_import_at,department_id)
  WHERE enabled;
CREATE INDEX community_website_news_posts_display_idx
  ON community_website_news_posts(department_id,publication_id,published_at DESC,post_id DESC);
