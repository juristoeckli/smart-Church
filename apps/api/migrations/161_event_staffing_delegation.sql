ALTER TABLE service_events ADD COLUMN IF NOT EXISTS delegate_staffing BOOLEAN NOT NULL DEFAULT false;
