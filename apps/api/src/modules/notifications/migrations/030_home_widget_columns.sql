-- Zero, one or two cut positions in widget_order. Existing layouts stay single-column.
ALTER TABLE overview_location_layouts ADD COLUMN IF NOT EXISTS column_breaks jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(column_breaks) = 'array' AND jsonb_array_length(column_breaks) <= 2);
ALTER TABLE overview_widget_preferences ADD COLUMN IF NOT EXISTS column_breaks jsonb NOT NULL DEFAULT '[]'::jsonb
  CHECK (jsonb_typeof(column_breaks) = 'array' AND jsonb_array_length(column_breaks) <= 2);
