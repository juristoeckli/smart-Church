ALTER TABLE churchtools_migration_snapshots
  ADD COLUMN IF NOT EXISTS include_person_locations boolean NOT NULL DEFAULT false;
