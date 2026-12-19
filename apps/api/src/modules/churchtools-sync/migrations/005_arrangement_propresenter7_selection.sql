ALTER TABLE churchtools_migration_arrangement_attachment_copies
  ADD COLUMN propresenter7_selected boolean NOT NULL DEFAULT false,
  ADD CONSTRAINT churchtools_arrangement_pro_selection_file CHECK (
    NOT propresenter7_selected OR (file_data IS NOT NULL AND lower(name) LIKE '%.pro')
  );

CREATE UNIQUE INDEX churchtools_arrangement_pro_selection_idx
  ON churchtools_migration_arrangement_attachment_copies(department_id,arrangement_id)
  WHERE propresenter7_selected;
