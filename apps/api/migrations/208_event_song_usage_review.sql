CREATE FUNCTION valid_service_event_song_usage_review(review JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql IMMUTABLE STRICT PARALLEL SAFE
AS $$
BEGIN
  IF (
    jsonb_typeof(review) = 'object'
    AND review - ARRAY['songIds', 'revision', 'reviewedAt'] = '{}'::jsonb
    AND jsonb_typeof(review->'songIds') = 'array'
    AND jsonb_typeof(review->'revision') = 'string'
    AND review->>'revision' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    AND jsonb_typeof(review->'reviewedAt') = 'string'
    AND review->>'reviewedAt' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T([01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9][.][0-9]{3}Z$'
  ) IS NOT TRUE THEN
    RETURN false;
  END IF;
  PERFORM (review->>'reviewedAt')::timestamptz;
  RETURN (
    SELECT count(*) <= 100 AND count(*) = count(DISTINCT song.value)
      AND COALESCE(bool_and(jsonb_typeof(song.value) = 'string'
        AND song.value #>> '{}' ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'), true)
    FROM jsonb_array_elements(review->'songIds') song(value)
  );
EXCEPTION
  WHEN invalid_datetime_format OR datetime_field_overflow THEN RETURN false;
END;
$$;

ALTER TABLE service_events ADD COLUMN song_usage_review JSONB
  CHECK (song_usage_review IS NULL OR valid_service_event_song_usage_review(song_usage_review));
