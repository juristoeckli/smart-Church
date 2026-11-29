ALTER TABLE worship_songs
  ADD COLUMN practice_requested BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE worship_song_marks (
  department_id UUID NOT NULL,
  user_id UUID NOT NULL,
  song_id UUID NOT NULL,
  PRIMARY KEY (department_id,user_id,song_id),
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE
);

CREATE INDEX worship_song_marks_song_idx ON worship_song_marks(department_id,song_id);
