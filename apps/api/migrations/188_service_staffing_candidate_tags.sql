CREATE TABLE service_staffing_role_candidate_tags (
  department_id UUID NOT NULL,
  staffing_role_id UUID NOT NULL,
  people_tag_id UUID NOT NULL,
  PRIMARY KEY (department_id,staffing_role_id,people_tag_id),
  FOREIGN KEY (department_id,staffing_role_id) REFERENCES service_staffing_roles(department_id,id) ON DELETE CASCADE
);
