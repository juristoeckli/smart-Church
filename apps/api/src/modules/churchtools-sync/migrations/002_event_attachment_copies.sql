CREATE TABLE churchtools_event_attachment_copies (
  department_id uuid NOT NULL,
  event_id uuid NOT NULL,
  id uuid PRIMARY KEY,
  instance_url text NOT NULL,
  source_event_id text NOT NULL CHECK (source_event_id ~ '^[1-9][0-9]{0,15}$'),
  source_file_id text NOT NULL CHECK (source_file_id ~ '^[1-9][0-9]{0,15}$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 10485760),
  file_data bytea NOT NULL CHECK (octet_length(file_data)=bytes),
  share_with_staff boolean NOT NULL DEFAULT false,
  saved_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (department_id,event_id,instance_url,source_event_id,source_file_id),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);
