ALTER TABLE worship_song_arrangements
  DROP CONSTRAINT worship_song_arrangements_duration_seconds_check,
  ADD CONSTRAINT worship_song_arrangements_duration_seconds_check CHECK (duration_seconds BETWEEN 0 AND 86400);
