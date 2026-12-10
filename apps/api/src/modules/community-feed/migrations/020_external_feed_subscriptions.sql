CREATE TABLE community_feed_external_sources (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE
);

CREATE TABLE community_feed_external_subscriptions (
  department_id UUID NOT NULL,
  user_id UUID NOT NULL,
  origin TEXT NOT NULL CHECK (
    char_length(origin)<=512 AND
    (origin ~ '^https://[^/?#@[:space:]]+$' OR origin ~ '^http://(localhost|127\.0\.0\.1|\[::1\])(:[0-9]+)?$')
  ),
  group_id UUID NOT NULL,
  PRIMARY KEY (department_id,user_id,origin,group_id),
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);
