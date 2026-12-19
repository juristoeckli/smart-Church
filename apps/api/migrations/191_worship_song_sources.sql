CREATE TABLE worship_song_sources (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 100),
  short_code TEXT CHECK (short_code IS NULL OR length(btrim(short_code)) BETWEEN 1 AND 20),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (department_id,id)
);

CREATE INDEX worship_song_sources_site_sort_idx
  ON worship_song_sources(department_id,sort_order,lower(name),id);

CREATE TABLE worship_arrangement_source_links (
  department_id UUID NOT NULL,
  song_id UUID NOT NULL,
  arrangement_id UUID NOT NULL,
  source_id UUID NOT NULL,
  PRIMARY KEY (department_id,song_id,arrangement_id),
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (song_id,arrangement_id) REFERENCES worship_song_arrangements(song_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,source_id) REFERENCES worship_song_sources(department_id,id) ON DELETE NO ACTION
);

CREATE INDEX worship_arrangement_source_links_source_idx
  ON worship_arrangement_source_links(department_id,source_id);
