CREATE TABLE website_page_assets (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID PRIMARY KEY,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 160 AND title=btrim(title) AND title !~ '[[:cntrl:]]'),
  file_name TEXT NOT NULL CHECK (length(file_name) BETWEEN 1 AND 255 AND file_name=btrim(file_name)
    AND file_name !~ '[[:cntrl:]]' AND file_name NOT IN ('.','..') AND position('/' in file_name)=0
    AND position(chr(92) in file_name)=0),
  kind TEXT NOT NULL,
  content_type TEXT NOT NULL,
  byte_count INTEGER NOT NULL CHECK (byte_count BETWEEN 1 AND 26214400),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  content BYTEA,
  created_at TIMESTAMPTZ NOT NULL DEFAULT statement_timestamp(),
  withdrawn_at TIMESTAMPTZ,
  CHECK ((kind='audio' AND content_type='audio/mpeg') OR (kind='video' AND content_type='video/mp4')
    OR (kind='download' AND content_type='application/octet-stream')),
  CHECK ((withdrawn_at IS NULL) = (content IS NOT NULL)),
  CHECK (content IS NULL OR octet_length(content)=byte_count)
);

-- Keep out-of-line bytes uncompressed so PostgreSQL can read a requested slice.
ALTER TABLE website_page_assets ALTER COLUMN content SET STORAGE EXTERNAL;

CREATE INDEX website_page_assets_active_idx ON website_page_assets(department_id,created_at DESC,id)
  WHERE withdrawn_at IS NULL;
