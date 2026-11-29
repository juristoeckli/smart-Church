ALTER TABLE worship_song_arrangements
  ADD COLUMN duration_seconds INTEGER CHECK (duration_seconds BETWEEN 1 AND 86400);
