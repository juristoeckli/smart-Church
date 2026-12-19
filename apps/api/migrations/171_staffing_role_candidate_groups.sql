CREATE UNIQUE INDEX IF NOT EXISTS service_staffing_roles_department_id_id_idx ON service_staffing_roles(department_id,id);
CREATE UNIQUE INDEX IF NOT EXISTS church_groups_department_id_id_idx ON church_groups(department_id,id);

CREATE TABLE service_staffing_role_candidate_groups (
  department_id uuid NOT NULL,
  staffing_role_id uuid NOT NULL,
  group_id uuid NOT NULL,
  PRIMARY KEY (department_id,staffing_role_id,group_id),
  FOREIGN KEY (department_id,staffing_role_id) REFERENCES service_staffing_roles(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);

CREATE INDEX service_staffing_role_candidate_groups_group_idx ON service_staffing_role_candidate_groups(department_id,group_id);
