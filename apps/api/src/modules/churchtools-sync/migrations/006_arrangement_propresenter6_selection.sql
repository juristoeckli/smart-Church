ALTER TABLE churchtools_migration_arrangement_attachment_copies
  ADD COLUMN propresenter6_selected boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT churchtools_arrangement_pro6_selection_file CHECK (
    NOT propresenter6_selected OR (file_data IS NOT NULL AND lower(name) LIKE '%.pro6')
  );

CREATE UNIQUE INDEX churchtools_arrangement_pro6_selection_idx
  ON churchtools_migration_arrangement_attachment_copies(department_id,arrangement_id)
  WHERE propresenter6_selected;
