CREATE TABLE community_website_feeds (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (char_length(label) BETWEEN 1 AND 120 AND label=btrim(label)),
  group_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[] CHECK (
    cardinality(group_ids) <= 100 AND COALESCE(array_ndims(group_ids),1)=1
    AND array_position(group_ids,NULL::UUID) IS NULL
  ),
  max_posts INTEGER NOT NULL CHECK (max_posts BETWEEN 1 AND 50),
  token_hash TEXT NOT NULL UNIQUE CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  is_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (updated_at>=created_at)
);

CREATE INDEX community_website_feeds_location_idx ON community_website_feeds(department_id,id);

CREATE INDEX community_posts_public_website_feed_idx
  ON community_posts(department_id,(COALESCE(published_at,publish_at,created_at)) DESC,id DESC)
  WHERE visibility='group' AND expired_at IS NULL;
