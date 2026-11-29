DO $migration$
BEGIN
  IF to_regclass('public.module_notifications') IS NULL THEN RETURN; END IF;
  ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS duty_request_assigned_at TIMESTAMPTZ;
  -- Older installations add the scope columns during the Notifications runtime bootstrap.
  IF (SELECT count(*) FROM pg_attribute WHERE attrelid='module_notifications'::regclass AND NOT attisdropped
      AND attname IN ('related_event_id','related_swap_id')) < 2 THEN RETURN; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conrelid='module_notifications'::regclass
      AND conname='module_notifications_duty_request_assignment_shape'
  ) THEN
    ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_duty_request_assignment_shape
      CHECK (duty_request_assigned_at IS NULL OR
        (kind='service_request' AND event_id IS NULL AND related_event_id IS NOT NULL AND related_swap_id IS NULL));
  END IF;
  CREATE UNIQUE INDEX IF NOT EXISTS module_notifications_duty_request_assignment_unique
    ON module_notifications(department_id,recipient_user_id,related_event_id,duty_request_assigned_at)
    WHERE duty_request_assigned_at IS NOT NULL;
END
$migration$;
