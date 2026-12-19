ALTER TABLE service_staffing_role_watch_jobs
  ADD COLUMN source_service_ref TEXT
    CHECK (source_service_ref IS NULL OR (length(source_service_ref)=64 AND source_service_ref ~ '^[a-f0-9]+$'));
