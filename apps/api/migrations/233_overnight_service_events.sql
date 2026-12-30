-- A finish earlier than the start is on the following local calendar day.
ALTER TABLE service_events
  DROP CONSTRAINT service_events_check,
  ADD CONSTRAINT service_events_distinct_times CHECK (end_time IS NULL OR end_time <> start_time);