ALTER TABLE service_event_fact_definitions
  ADD COLUMN sort_order INTEGER CHECK (sort_order BETWEEN 0 AND 10000);
