CREATE TABLE group_directory_favorites (
  department_id UUID NOT NULL,
  user_id UUID NOT NULL,
  group_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (department_id,user_id,group_id),
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);

CREATE INDEX group_directory_favorites_recency_idx
  ON group_directory_favorites(department_id,user_id,created_at DESC,group_id);
CREATE INDEX group_directory_favorites_group_idx
  ON group_directory_favorites(department_id,group_id);
