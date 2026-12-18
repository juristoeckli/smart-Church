ALTER TABLE people_record_private_notes
  ADD COLUMN visibility text NOT NULL DEFAULT 'people_managers'
  CHECK (visibility IN ('private_people','people_managers'));

CREATE INDEX people_record_private_notes_shared_contact_idx
  ON people_record_private_notes(department_id,contact_id,(archived_at IS NOT NULL),created_at DESC,id DESC)
  WHERE visibility='private_people';
