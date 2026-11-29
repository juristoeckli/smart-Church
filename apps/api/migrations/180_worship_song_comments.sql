CREATE TABLE worship_song_comments (
  id UUID PRIMARY KEY,
  department_id UUID NOT NULL,
  song_id UUID NOT NULL,
  arrangement_id UUID,
  body TEXT NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 1000),
  author_name TEXT NOT NULL CHECK (char_length(btrim(author_name)) BETWEEN 1 AND 100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (song_id,arrangement_id) REFERENCES worship_song_arrangements(song_id,id) ON DELETE CASCADE
);

CREATE INDEX worship_song_comments_scope_idx
  ON worship_song_comments(department_id,song_id,arrangement_id,created_at DESC,id DESC);
CREATE INDEX worship_song_comments_arrangement_idx
  ON worship_song_comments(song_id,arrangement_id) WHERE arrangement_id IS NOT NULL;
