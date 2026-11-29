ALTER TABLE worship_songs
  ADD COLUMN ccli_number text CHECK (ccli_number ~ '^[1-9][0-9]{0,11}$'),
  ADD COLUMN categories text[] NOT NULL DEFAULT '{}' CHECK (cardinality(categories) <= 20),
  ADD COLUMN tags text[] NOT NULL DEFAULT '{}' CHECK (cardinality(tags) <= 20);

ALTER TABLE worship_song_arrangements
  ADD COLUMN bpm integer CHECK (bpm BETWEEN 1 AND 400),
  ADD COLUMN time_signature text CHECK (time_signature ~ '^(?:[1-9]|[1-5][0-9]|6[0-4])/(?:1|2|4|8|16|32|64)$'),
  ADD COLUMN source text NOT NULL DEFAULT '' CHECK (char_length(source) <= 160);
