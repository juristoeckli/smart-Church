ALTER TABLE churchtools_sync_settings
  ADD COLUMN IF NOT EXISTS last_staffing_summary JSONB
  CHECK (last_staffing_summary IS NULL OR jsonb_typeof(last_staffing_summary) = 'object');
