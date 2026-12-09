CREATE TABLE service_staffing_role_subscriptions (
  department_id UUID NOT NULL,
  user_id UUID NOT NULL,
  staffing_role_id UUID NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('instant', 'digest')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (department_id, user_id, staffing_role_id),
  FOREIGN KEY (user_id, department_id) REFERENCES department_memberships(user_id, department_id) ON DELETE CASCADE,
  FOREIGN KEY (department_id, staffing_role_id) REFERENCES service_staffing_roles(department_id, id) ON DELETE CASCADE
);

CREATE INDEX service_staffing_role_subscriptions_role_idx
  ON service_staffing_role_subscriptions(department_id, staffing_role_id);
