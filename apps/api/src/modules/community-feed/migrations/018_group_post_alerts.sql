ALTER TABLE community_group_post_policies
  ADD COLUMN post_alert_default TEXT CHECK (post_alert_default IN ('none','members','audience'));

CREATE TABLE community_group_post_alert_preferences (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  user_id UUID NOT NULL,
  override TEXT NOT NULL CHECK (override IN ('notify','mute')),
  PRIMARY KEY (department_id,group_id,user_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);

CREATE INDEX community_group_post_alert_viewer_idx
  ON community_group_post_alert_preferences(department_id,user_id);

ALTER TABLE community_posts ADD COLUMN post_alerts_processed_at TIMESTAMPTZ;

UPDATE community_posts
   SET post_alerts_processed_at=COALESCE(published_at,publish_at,created_at)
 WHERE group_id IS NOT NULL AND COALESCE(published_at,publish_at,created_at)<=now();

CREATE INDEX community_posts_group_alerts_due_idx
  ON community_posts((COALESCE(published_at,publish_at,created_at)),id) INCLUDE (department_id)
  WHERE post_alerts_processed_at IS NULL AND group_id IS NOT NULL AND expired_at IS NULL;
