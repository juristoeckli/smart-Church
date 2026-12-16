ALTER TABLE churchtools_sync_settings
  ADD COLUMN IF NOT EXISTS sync_interval_minutes INTEGER NOT NULL DEFAULT 60
    CHECK (sync_interval_minutes BETWEEN 15 AND 1440),
  ADD COLUMN IF NOT EXISTS last_sync_attempt_at TIMESTAMPTZ;

UPDATE churchtools_sync_settings
   SET last_sync_attempt_at = COALESCE(last_sync_at, created_at)
 WHERE last_sync_attempt_at IS NULL;
