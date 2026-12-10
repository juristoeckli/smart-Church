CREATE TABLE community_feed_edit_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  author_edit_window_minutes INTEGER NOT NULL CHECK (author_edit_window_minutes = 10)
);

ALTER TABLE community_posts
  ADD COLUMN published_at TIMESTAMPTZ,
  ADD COLUMN edited_at TIMESTAMPTZ;
