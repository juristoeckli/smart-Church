ALTER TABLE people_website_public_settings
  ADD COLUMN visitor_tag_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[] CHECK (
    cardinality(visitor_tag_ids)<=100 AND COALESCE(array_ndims(visitor_tag_ids),1)=1
    AND COALESCE(array_lower(visitor_tag_ids,1),1)=1 AND array_position(visitor_tag_ids,NULL::UUID) IS NULL
  ),
  ADD COLUMN content_tag_ids UUID[] NOT NULL DEFAULT ARRAY[]::UUID[] CHECK (
    cardinality(content_tag_ids)<=100 AND COALESCE(array_ndims(content_tag_ids),1)=1
    AND COALESCE(array_lower(content_tag_ids,1),1)=1 AND array_position(content_tag_ids,NULL::UUID) IS NULL
  );

CREATE TABLE people_website_tags (
  department_id UUID NOT NULL REFERENCES people_website_public_settings(department_id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 120 AND label=btrim(label) AND label !~ '[[:cntrl:]]'),
  slug TEXT NOT NULL CHECK (length(slug) BETWEEN 1 AND 60 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  sort_order INTEGER NOT NULL CHECK (sort_order BETWEEN 0 AND 10000),
  visible BOOLEAN NOT NULL,
  PRIMARY KEY (department_id,id),
  UNIQUE (department_id,slug)
);

CREATE TABLE people_website_card_tags (
  department_id UUID NOT NULL,
  card_id UUID NOT NULL,
  tag_id UUID NOT NULL,
  PRIMARY KEY (department_id,card_id,tag_id),
  FOREIGN KEY (department_id,card_id) REFERENCES people_website_cards(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,tag_id) REFERENCES people_website_tags(department_id,id) ON DELETE CASCADE
);

CREATE INDEX people_website_card_tags_by_tag_idx ON people_website_card_tags(department_id,tag_id,card_id);
