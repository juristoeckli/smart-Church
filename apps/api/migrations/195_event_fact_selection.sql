ALTER TABLE service_events
  ADD COLUMN fact_definition_ids UUID[],
  ADD COLUMN built_in_fact_keys TEXT[],
  ADD CONSTRAINT service_event_fact_definition_ids_valid CHECK (fact_definition_ids IS NULL OR (
    COALESCE(array_ndims(fact_definition_ids),1)=1 AND cardinality(fact_definition_ids)<=100
    AND array_position(fact_definition_ids,NULL) IS NULL
  )),
  ADD CONSTRAINT service_event_built_in_fact_keys_valid CHECK (built_in_fact_keys IS NULL OR (
    COALESCE(array_ndims(built_in_fact_keys),1)=1 AND cardinality(built_in_fact_keys)<=3
    AND built_in_fact_keys <@ ARRAY['visitors','firstTimeVisitors','collection']::text[]
  ));
