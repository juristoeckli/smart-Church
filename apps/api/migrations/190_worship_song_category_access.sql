CREATE TABLE worship_song_category_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  enabled BOOLEAN NOT NULL DEFAULT FALSE
);

CREATE TABLE worship_song_categories (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  name TEXT NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  PRIMARY KEY (department_id,id)
);

CREATE UNIQUE INDEX worship_song_category_site_name_idx
  ON worship_song_categories(department_id,lower(name));

CREATE TABLE worship_song_category_assignments (
  department_id UUID NOT NULL,
  song_id UUID NOT NULL,
  category_id UUID NOT NULL,
  PRIMARY KEY (department_id,song_id,category_id),
  FOREIGN KEY (department_id,song_id) REFERENCES worship_songs(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,category_id) REFERENCES worship_song_categories(department_id,id) ON DELETE NO ACTION
);

CREATE INDEX worship_song_category_assignments_category_idx
  ON worship_song_category_assignments(department_id,category_id,song_id);

CREATE TABLE worship_song_category_member_grants (
  department_id UUID NOT NULL,
  category_id UUID NOT NULL,
  user_id UUID NOT NULL,
  permission TEXT NOT NULL CHECK (permission IN ('view','edit')),
  PRIMARY KEY (department_id,category_id,user_id),
  FOREIGN KEY (department_id,category_id) REFERENCES worship_song_categories(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);

CREATE INDEX worship_song_category_member_grants_member_idx
  ON worship_song_category_member_grants(user_id,department_id);

CREATE TABLE worship_song_category_group_grants (
  department_id UUID NOT NULL,
  category_id UUID NOT NULL,
  group_id UUID NOT NULL,
  permission TEXT NOT NULL CHECK (permission IN ('view','edit')),
  PRIMARY KEY (department_id,category_id,group_id),
  FOREIGN KEY (department_id,category_id) REFERENCES worship_song_categories(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);

CREATE INDEX worship_song_category_group_grants_group_idx
  ON worship_song_category_group_grants(department_id,group_id);
