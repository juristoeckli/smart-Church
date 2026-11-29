CREATE TABLE churchtools_event_recorded_facts (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  event_id UUID NOT NULL,
  instance_url TEXT NOT NULL,
  source_event_id TEXT NOT NULL CHECK (source_event_id ~ '^[1-9][0-9]{0,15}$'),
  source_fact_id TEXT NOT NULL CHECK (source_fact_id ~ '^[1-9][0-9]{0,15}$'),
  label TEXT NOT NULL CHECK (length(label) BETWEEN 1 AND 255),
  kind TEXT NOT NULL CHECK (kind IN ('number','select')),
  unit TEXT CHECK (length(unit) <= 255),
  value TEXT NOT NULL CHECK (length(value) <= 1000),
  imported_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (department_id,event_id,instance_url,source_event_id,source_fact_id),
  FOREIGN KEY (department_id,event_id) REFERENCES service_events(department_id,id) ON DELETE CASCADE
);
