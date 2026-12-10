ALTER TABLE church_groups ADD COLUMN visibility_local_override BOOLEAN NOT NULL DEFAULT FALSE;

-- Every configured policy predating source observations was set locally.
UPDATE church_groups SET visibility_local_override=TRUE WHERE visibility IS NOT NULL;
