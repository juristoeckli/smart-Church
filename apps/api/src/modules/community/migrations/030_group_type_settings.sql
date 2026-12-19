ALTER TABLE group_type_definitions
  ADD COLUMN requires_leader BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN show_in_person_creation BOOLEAN NOT NULL DEFAULT FALSE;
