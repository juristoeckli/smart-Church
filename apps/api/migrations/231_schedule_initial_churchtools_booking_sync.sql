-- Core migrations run before the sync module creates its refresh timestamp.
-- Only upgrades with an existing refresh interval need this one-time reset.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_attribute
    WHERE attrelid=to_regclass('churchtools_sync_settings')
      AND attname='last_sync_attempt_at' AND NOT attisdropped) THEN
    -- Locations may have a long ChurchTools sync interval. Run the first booking
    -- import on the next worker tick when upgrading from resource-only sync.
    UPDATE churchtools_sync_settings settings
    SET last_sync_attempt_at=NULL
    WHERE settings.enabled AND NOT EXISTS (
      SELECT 1 FROM resource_bookings booking
      WHERE booking.department_id=settings.department_id AND booking.source_system='churchtools'
    );
  END IF;
END $$;
