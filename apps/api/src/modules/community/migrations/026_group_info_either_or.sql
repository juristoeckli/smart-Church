ALTER TABLE group_info_field_definitions
  DROP CONSTRAINT group_info_field_definitions_kind_check,
  DROP CONSTRAINT group_info_field_definitions_check,
  ADD CONSTRAINT group_info_field_definitions_kind_check
    CHECK (kind IN ('text','multiline','number','boolean','date','datetime','select','multiselect','either_or')),
  ADD CONSTRAINT group_info_field_definitions_options_check
    CHECK (CASE WHEN jsonb_typeof(options) <> 'array' THEN FALSE
                WHEN kind IN ('select','multiselect','either_or') THEN jsonb_array_length(options) BETWEEN 1 AND 100
                ELSE options = '[]'::jsonb END);
