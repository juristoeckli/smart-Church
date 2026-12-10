CREATE TABLE community_website_news_manual_articles (
  department_id UUID NOT NULL REFERENCES community_website_news_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160 AND title=btrim(title) AND title !~ '[[:cntrl:]]'),
  summary TEXT NOT NULL CHECK (length(summary)<=1000 AND summary=btrim(summary,E' \t\n')
    AND replace(replace(summary,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'),
  body TEXT NOT NULL CHECK (length(body)<=8000 AND body=btrim(body,E' \t\n')
    AND replace(replace(body,chr(9),''),chr(10),'') !~ '[[:cntrl:]]'),
  url TEXT CHECK (length(url) BETWEEN 1 AND 2000),
  tag_ids UUID[] NOT NULL CHECK (
    cardinality(tag_ids)<=100 AND COALESCE(array_ndims(tag_ids),1)=1
    AND COALESCE(array_lower(tag_ids,1),1)=1 AND array_position(tag_ids,NULL::UUID) IS NULL
  ),
  publish_at TIMESTAMPTZ,
  unpublish_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id),
  CHECK (publish_at IS NULL OR (publish_at >= TIMESTAMPTZ '0001-01-01 00:00:00+00' AND publish_at < TIMESTAMPTZ '10000-01-01 00:00:00+00')),
  CHECK (unpublish_at IS NULL OR (publish_at IS NOT NULL AND unpublish_at>publish_at AND unpublish_at < TIMESTAMPTZ '10000-01-01 00:00:00+00'))
);

CREATE INDEX community_website_news_manual_publication_idx
  ON community_website_news_manual_articles(department_id,publish_at DESC,id DESC) WHERE publish_at IS NOT NULL;
