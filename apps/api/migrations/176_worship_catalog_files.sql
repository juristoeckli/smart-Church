CREATE UNIQUE INDEX IF NOT EXISTS worship_songs_department_id_id_idx ON worship_songs(department_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS worship_song_arrangements_song_id_id_idx ON worship_song_arrangements(song_id,id);

CREATE TABLE IF NOT EXISTS worship_catalog_files (
  department_id UUID NOT NULL,
  song_id UUID NOT NULL,
  arrangement_id UUID,
  file_id UUID NOT NULL,
  UNIQUE NULLS NOT DISTINCT (department_id,song_id,arrangement_id,file_id),
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (song_id,arrangement_id) REFERENCES worship_song_arrangements(song_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,file_id) REFERENCES stored_files(department_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS worship_catalog_files_file_idx ON worship_catalog_files(department_id,file_id);
CREATE INDEX IF NOT EXISTS worship_catalog_files_arrangement_idx ON worship_catalog_files(song_id,arrangement_id) WHERE arrangement_id IS NOT NULL;
