ALTER TABLE service_events
  ADD COLUMN agenda_group_columns TEXT[],
  ADD CONSTRAINT service_event_agenda_group_columns_count CHECK (
    agenda_group_columns IS NULL OR (
      cardinality(agenda_group_columns) <= 20 AND array_position(agenda_group_columns, NULL) IS NULL
    )
  );
