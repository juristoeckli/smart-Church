CREATE TABLE churchtools_migration_agenda_group_notes (
  department_id UUID NOT NULL,
  event_id UUID NOT NULL,
  instance_url TEXT NOT NULL,
  source_event_id TEXT NOT NULL CHECK (source_event_id ~ '^[1-9][0-9]{0,15}$'),
  source_agenda_id TEXT NOT NULL CHECK (source_agenda_id ~ '^[1-9][0-9]{0,15}$'),
  source_item_id TEXT NOT NULL CHECK (source_item_id ~ '^[1-9][0-9]{0,15}$'),
  source_group_id TEXT NOT NULL CHECK (source_group_id ~ '^[1-9][0-9]{0,15}$'),
  agenda_item_id UUID NOT NULL,
  group_label TEXT NOT NULL CHECK (char_length(group_label) BETWEEN 1 AND 160),
  note TEXT NOT NULL CHECK (char_length(note) BETWEEN 1 AND 4000),
  PRIMARY KEY (department_id,instance_url,source_event_id,source_agenda_id,source_item_id,source_group_id),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);
CREATE INDEX churchtools_agenda_group_notes_event_idx ON churchtools_migration_agenda_group_notes(department_id,event_id);
