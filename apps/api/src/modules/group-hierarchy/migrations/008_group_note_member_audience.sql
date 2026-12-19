ALTER TABLE group_notes
  DROP CONSTRAINT group_notes_audience_check,
  ADD CONSTRAINT group_notes_audience_check CHECK (audience IN ('group_members','group_leaders','group_managers'));
