CREATE TABLE churchtools_migration_arrangement_attachment_copies (
  department_id uuid NOT NULL,
  song_id uuid NOT NULL,
  arrangement_id uuid NOT NULL,
  id uuid PRIMARY KEY,
  instance_url text NOT NULL,
  source_song_id text NOT NULL CHECK (source_song_id ~ '^[1-9][0-9]{0,15}$'),
  source_arrangement_id text NOT NULL CHECK (source_arrangement_id ~ '^[1-9][0-9]{0,15}$'),
  source_file_id text NOT NULL CHECK (source_file_id ~ '^[1-9][0-9]{0,15}$'),
  source_fingerprint text NOT NULL CHECK (source_fingerprint ~ '^[a-f0-9]{64}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 10485760),
  file_data bytea CHECK (file_data IS NULL OR octet_length(file_data)=bytes),
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id,instance_url,source_song_id,source_arrangement_id,source_file_id),
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (song_id,arrangement_id) REFERENCES worship_song_arrangements(song_id,id) ON DELETE CASCADE
);
CREATE INDEX churchtools_arrangement_attachment_copies_target_idx
  ON churchtools_migration_arrangement_attachment_copies(department_id,arrangement_id,id)
  WHERE file_data IS NOT NULL;
