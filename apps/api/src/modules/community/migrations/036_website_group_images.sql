CREATE TABLE community_website_group_images (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  item_kind text NOT NULL CHECK (item_kind IN ('linked','manual')),
  item_id uuid NOT NULL,
  revision integer NOT NULL CHECK (revision > 0),
  content_type text,
  content bytea,
  metadata jsonb,
  PRIMARY KEY (department_id,item_kind,item_id),
  CHECK ((content_type IS NULL)=(content IS NULL) AND (content IS NULL)=(metadata IS NULL)),
  CHECK (content IS NULL OR (content_type IN ('image/jpeg','image/png','image/webp')
      AND octet_length(content) BETWEEN 1 AND 1048576 AND jsonb_typeof(metadata)='object'))
);
