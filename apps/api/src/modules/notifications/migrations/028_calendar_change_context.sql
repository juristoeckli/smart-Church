CREATE OR REPLACE FUNCTION valid_notification_calendar_change_context(value JSONB)
RETURNS BOOLEAN LANGUAGE plpgsql IMMUTABLE AS $calendar_change_context$
DECLARE
  original_start TEXT;
BEGIN
  IF jsonb_typeof(value) IS DISTINCT FROM 'object' THEN
    RETURN false;
  END IF;
  IF NOT (value ?& ARRAY['appointmentId', 'originalStartAt'])
    OR (value - ARRAY['appointmentId', 'originalStartAt']) <> '{}'::JSONB
    OR jsonb_typeof(value->'appointmentId') <> 'string'
    OR jsonb_typeof(value->'originalStartAt') <> 'string'
    OR length(value->>'appointmentId') <> 36
    OR value->>'appointmentId' !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
  THEN
    RETURN false;
  END IF;
  original_start := value->>'originalStartAt';
  IF length(original_start) <> 19 OR left(original_start, 4) = '0000'
    OR original_start !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}$'
  THEN
    RETURN false;
  END IF;
  RETURN to_char(original_start::TIMESTAMP, 'YYYY-MM-DD"T"HH24:MI:SS') = original_start;
EXCEPTION WHEN datetime_field_overflow OR invalid_datetime_format THEN
  RETURN false;
END
$calendar_change_context$;

DO $notification_calendar_context_schema$
BEGIN
  IF to_regclass('public.module_notifications') IS NOT NULL THEN
    ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS calendar_change_context JSONB;
    IF NOT EXISTS (
      SELECT 1 FROM pg_constraint WHERE conrelid='module_notifications'::regclass
        AND conname='module_notifications_calendar_change_context_shape'
    ) THEN
      ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_calendar_change_context_shape
        CHECK (calendar_change_context IS NULL OR
          (kind='calendar_appointment_updated' AND valid_notification_calendar_change_context(calendar_change_context)));
    END IF;
  END IF;
END
$notification_calendar_context_schema$;
