ALTER TABLE overview_location_welcome ADD COLUMN IF NOT EXISTS feeds JSONB NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(feeds) = 'array' AND jsonb_array_length(feeds) <= 4);
