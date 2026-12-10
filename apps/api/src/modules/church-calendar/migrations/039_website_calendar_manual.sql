CREATE TABLE church_calendar_website_manual_appointments (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  title TEXT NOT NULL CHECK (length(title) <= 160 AND btrim(title) = title),
  description TEXT NOT NULL CHECK (length(description) <= 2000 AND btrim(description) = description),
  place TEXT NOT NULL CHECK (length(place) <= 200 AND btrim(place) = place),
  url TEXT CHECK (length(url) <= 2000),
  all_day BOOLEAN NOT NULL,
  starts_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  ends_at TIMESTAMP WITHOUT TIME ZONE NOT NULL,
  topic_keys TEXT[] NOT NULL DEFAULT '{}' CHECK (
    cardinality(topic_keys) <= 100 AND COALESCE(array_ndims(topic_keys), 1) = 1
    AND COALESCE(array_lower(topic_keys, 1), 1) = 1 AND array_position(topic_keys, NULL::TEXT) IS NULL
  ),
  group_id UUID,
  event_id UUID,
  published_at TIMESTAMPTZ,
  PRIMARY KEY (department_id,id),
  CHECK (starts_at < ends_at AND starts_at >= make_date(1,1,1) AND ends_at < make_date(10000,1,1)),
  CHECK (NOT all_day OR (starts_at::TIME = TIME '00:00' AND ends_at::TIME = TIME '00:00')),
  CHECK (published_at IS NULL OR title <> '')
);

CREATE INDEX church_calendar_website_manual_appointments_date_idx
  ON church_calendar_website_manual_appointments(department_id,starts_at,id);

CREATE INDEX church_calendar_website_manual_appointments_published_idx
  ON church_calendar_website_manual_appointments(department_id,starts_at,id)
  WHERE published_at IS NOT NULL;
