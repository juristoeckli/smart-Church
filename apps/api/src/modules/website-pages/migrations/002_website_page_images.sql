CREATE TABLE website_page_images (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision > 0),
  label TEXT NOT NULL CHECK (length(label) <= 120 AND label=btrim(label) AND label !~ '[[:cntrl:]]'),
  alt_text TEXT NOT NULL CHECK (length(alt_text) <= 300 AND alt_text=btrim(alt_text) AND alt_text !~ '[[:cntrl:]]'),
  credit TEXT NOT NULL CHECK (length(credit) <= 120 AND credit=btrim(credit) AND credit !~ '[[:cntrl:]]'),
  focal_x INTEGER NOT NULL CHECK (focal_x BETWEEN 0 AND 100),
  focal_y INTEGER NOT NULL CHECK (focal_y BETWEEN 0 AND 100),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png','image/jpeg','image/webp')),
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 1048576),
  content BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  withdrawn_at TIMESTAMPTZ,
  CHECK ((withdrawn_at IS NULL) = (content IS NOT NULL)),
  CHECK (content IS NULL OR octet_length(content)=byte_count)
);

CREATE INDEX website_page_images_active_idx ON website_page_images(department_id,created_at DESC,id)
  WHERE withdrawn_at IS NULL;
