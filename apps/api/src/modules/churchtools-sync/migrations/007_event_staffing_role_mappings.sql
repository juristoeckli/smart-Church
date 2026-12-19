CREATE TABLE churchtools_event_staffing_role_mappings (
  department_id UUID NOT NULL,
  instance_url TEXT NOT NULL CHECK (length(instance_url) BETWEEN 10 AND 255),
  source_service_id TEXT NOT NULL CHECK (source_service_id ~ '^[1-9][0-9]{0,127}$'),
  source_service_ref TEXT NOT NULL CHECK (
    source_service_ref=encode(sha256(convert_to('[' || to_json(instance_url)::text || ',' || to_json(source_service_id)::text || ']','UTF8')),'hex')
  ),
  staffing_role_id UUID NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (department_id,instance_url,source_service_id),
  UNIQUE (department_id,instance_url,source_service_ref),
  FOREIGN KEY (department_id,staffing_role_id) REFERENCES service_staffing_roles(department_id,id) ON DELETE CASCADE
);

CREATE INDEX churchtools_event_staffing_role_mappings_role_idx
  ON churchtools_event_staffing_role_mappings(department_id,staffing_role_id);
