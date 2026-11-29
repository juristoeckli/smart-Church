CREATE TABLE open_duty_digest_subscriptions (
  department_id uuid NOT NULL,
  user_id uuid NOT NULL,
  group_ids uuid[] NOT NULL DEFAULT '{}'
    CHECK (cardinality(group_ids)<=20 AND array_position(group_ids,NULL) IS NULL),
  processed_week date,
  attempt_week date,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  next_attempt_at timestamptz,
  PRIMARY KEY (department_id,user_id),
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);
