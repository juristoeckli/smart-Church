CREATE TABLE IF NOT EXISTS worship_arrangement_projection_files (
  department_id UUID NOT NULL,
  arrangement_id UUID NOT NULL REFERENCES worship_song_arrangements(id) ON DELETE CASCADE,
  format TEXT NOT NULL CHECK (format IN ('songbeamer','propresenter7','propresenter6')),
  file_id UUID NOT NULL,
  PRIMARY KEY (department_id,arrangement_id,format),
  FOREIGN KEY (department_id,file_id) REFERENCES stored_files(department_id,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS worship_arrangement_projection_files_file_idx ON worship_arrangement_projection_files(department_id,file_id);
