ALTER TABLE churchtools_migration_arrangement_attachment_copies
  ADD COLUMN songbeamer_selected boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT churchtools_arrangement_sng_selection_file CHECK (
    NOT songbeamer_selected OR (file_data IS NOT NULL AND lower(name) LIKE '%.sng')
  );

CREATE UNIQUE INDEX churchtools_arrangement_sng_selection_idx
  ON churchtools_migration_arrangement_attachment_copies(department_id,arrangement_id)
  WHERE songbeamer_selected;
