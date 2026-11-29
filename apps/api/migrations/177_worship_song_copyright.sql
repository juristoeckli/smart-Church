ALTER TABLE worship_songs
  ADD COLUMN copyright TEXT NOT NULL DEFAULT '' CHECK (char_length(copyright) <= 500),
  ADD COLUMN copyright_edited BOOLEAN NOT NULL DEFAULT false;
