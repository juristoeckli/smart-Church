CREATE TABLE community_group_public_contact (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);
