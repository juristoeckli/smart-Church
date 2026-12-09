ALTER TABLE group_directory_views
  ADD COLUMN signup_filter TEXT NOT NULL DEFAULT 'all'
    CHECK (signup_filter IN ('all','open','scheduled','closed','disabled'));
