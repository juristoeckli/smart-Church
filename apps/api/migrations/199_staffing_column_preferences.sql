CREATE TABLE IF NOT EXISTS service_staffing_column_preferences (
  department_id uuid NOT NULL,
  user_id uuid NOT NULL,
  overrides jsonb NOT NULL CHECK (
    CASE WHEN jsonb_typeof(overrides) = 'array' THEN jsonb_array_length(overrides) BETWEEN 1 AND 100 ELSE false END
  ),
  PRIMARY KEY (department_id, user_id),
  FOREIGN KEY (user_id, department_id) REFERENCES department_memberships(user_id, department_id) ON DELETE CASCADE
);
