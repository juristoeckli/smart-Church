DO $notification_calendar_created_for_you$
BEGIN
  IF to_regclass('public.module_notifications') IS NULL THEN
    RETURN;
  END IF;

  ALTER TABLE module_notifications DROP CONSTRAINT IF EXISTS module_notifications_kind_check;
  ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_kind_check
    CHECK (kind IN ('announcement','event_reminder','service_request','follow_up_assignment','follow_up_reminder',
      'community_feed','report_ready','resource_booking','resource_booking_request','calendar_appointment_updated',
      'calendar_appointment_created_for_you','calendar_meeting_request','calendar_new_appointments','confirmed_duty_reminder'));

  ALTER TABLE module_notifications DROP CONSTRAINT IF EXISTS module_notifications_calendar_change_context_shape;
  ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_calendar_change_context_shape
    CHECK (calendar_change_context IS NULL OR
      (kind IN ('calendar_appointment_updated','calendar_appointment_created_for_you')
       AND valid_notification_calendar_change_context(calendar_change_context)));

  ALTER TABLE module_notifications ADD CONSTRAINT module_notifications_calendar_created_for_you_context
    CHECK (kind<>'calendar_appointment_created_for_you' OR (calendar_change_context IS NOT NULL AND NOT in_app_enabled));
END
$notification_calendar_created_for_you$;
