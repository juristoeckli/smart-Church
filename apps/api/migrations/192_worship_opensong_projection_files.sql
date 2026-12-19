ALTER TABLE worship_arrangement_projection_files
  DROP CONSTRAINT worship_arrangement_projection_files_format_check,
  ADD CONSTRAINT worship_arrangement_projection_files_format_check
    CHECK (format IN ('songbeamer','propresenter7','propresenter6','opensong'));
