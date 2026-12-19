ALTER TABLE service_events ADD COLUMN IF NOT EXISTS churchtools_responsible_contact_ids UUID[] NOT NULL DEFAULT '{}'::uuid[];
