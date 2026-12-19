CREATE OR REPLACE FUNCTION shared_event_agenda_plan(plan JSONB, offset_minutes INTEGER, hidden_ids UUID[])
RETURNS JSONB LANGUAGE sql IMMUTABLE AS $$
  SELECT COALESCE(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
    'agendaItemId', item->'agendaItemId',
    'title', item->'title',
    'section', item->'section',
    'durationMinutes', item->'durationMinutes',
    'songId', item->'songId',
    'arrangementId', item->'arrangementId',
    'timing', CASE WHEN anchored THEN item->>'timing' END,
    -- Linked events calculate anchored clocks from their own visible items.
    'startTime', CASE WHEN NOT anchored AND item->>'startTime' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      THEN to_char(date '2000-01-01' + (item->>'startTime')::time + make_interval(mins => offset_minutes), 'HH24:MI') END
  )) ORDER BY ordinal), '[]'::jsonb)
  FROM jsonb_array_elements(plan) WITH ORDINALITY AS entries(item, ordinal)
  CROSS JOIN LATERAL (SELECT COALESCE(item->>'timing' IN ('before-service','service'),false) AS anchored) phase
  WHERE NOT EXISTS (SELECT 1 FROM unnest(hidden_ids) hidden(id) WHERE hidden.id::text=item->>'agendaItemId')
$$;
