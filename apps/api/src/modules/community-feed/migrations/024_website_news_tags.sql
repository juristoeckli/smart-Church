CREATE TABLE community_website_news_tags (
  department_id UUID NOT NULL REFERENCES community_website_news_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  name TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 120 AND name=btrim(name)),
  label TEXT CHECK (length(label) BETWEEN 1 AND 120 AND label=btrim(label)),
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 0 AND 10000),
  visible BOOLEAN NOT NULL,
  PRIMARY KEY (department_id,id),
  UNIQUE (department_id,slug)
);

CREATE TABLE community_website_news_post_tags (
  department_id UUID NOT NULL,
  publication_id UUID NOT NULL,
  post_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  PRIMARY KEY (department_id,publication_id,post_id,tag_id),
  FOREIGN KEY (department_id,tag_id) REFERENCES community_website_news_tags(department_id,id) ON DELETE CASCADE
);

CREATE INDEX community_website_news_post_tags_tag_idx ON community_website_news_post_tags(department_id,tag_id);
