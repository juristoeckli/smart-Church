DO $$
BEGIN
  IF to_regclass('public.module_notifications') IS NOT NULL THEN
    ALTER TABLE module_notifications ADD COLUMN IF NOT EXISTS staff_email_context JSONB;
    ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_staff_email_context_check
      CHECK (staff_email_context IS NULL OR
        (kind='announcement' AND NOT in_app_enabled AND jsonb_typeof(staff_email_context)='object'));
  END IF;
END $$;

ALTER TABLE module_notification_announcement_batches ADD COLUMN staff_preview_key TEXT;
CREATE UNIQUE INDEX module_announcement_staff_preview_key_idx
  ON module_notification_announcement_batches(department_id,staff_preview_key) WHERE staff_preview_key IS NOT NULL;
