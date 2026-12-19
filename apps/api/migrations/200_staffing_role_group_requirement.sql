ALTER TABLE service_staffing_roles
  ADD COLUMN IF NOT EXISTS only_assign_from_groups boolean NOT NULL DEFAULT false;
