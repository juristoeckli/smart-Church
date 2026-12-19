CREATE TABLE church_calendar_website_settings (
  department_id UUID PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  page_id UUID UNIQUE NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  title TEXT NOT NULL CHECK (length(title) BETWEEN 1 AND 120 AND title=btrim(title)),
  calendar_ids UUID[] NOT NULL CHECK (
    cardinality(calendar_ids)<=100 AND COALESCE(array_ndims(calendar_ids),1)=1
    AND COALESCE(array_lower(calendar_ids,1),1)=1 AND array_position(calendar_ids,NULL::UUID) IS NULL
  ),
  horizon_days INTEGER NOT NULL CHECK (horizon_days BETWEEN 1 AND 366),
  display_limit INTEGER NOT NULL CHECK (display_limit BETWEEN 1 AND 100),
  enabled BOOLEAN NOT NULL,
  last_import_at TIMESTAMPTZ,
  next_import_at TIMESTAMPTZ,
  import_complete BOOLEAN,
  CHECK (enabled=(next_import_at IS NOT NULL)),
  CHECK ((last_import_at IS NULL)=(import_complete IS NULL))
);

CREATE TABLE church_calendar_website_occurrences (
  department_id UUID NOT NULL REFERENCES church_calendar_website_settings(department_id) ON DELETE CASCADE,
  appointment_id UUID NOT NULL,
  original_start TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  calendar_id UUID NOT NULL,
  starts_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  projected JSONB NOT NULL CHECK (jsonb_typeof(projected)='object'),
  PRIMARY KEY (department_id,appointment_id,original_start)
);

CREATE INDEX church_calendar_website_due_idx ON church_calendar_website_settings(next_import_at,department_id) WHERE enabled;
CREATE INDEX church_calendar_website_occurrences_display_idx
  ON church_calendar_website_occurrences(department_id,starts_at,appointment_id,original_start);
CREATE INDEX church_calendar_website_occurrences_calendar_idx
  ON church_calendar_website_occurrences(department_id,calendar_id);
