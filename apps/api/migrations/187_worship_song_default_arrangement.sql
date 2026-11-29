ALTER TABLE worship_songs ADD COLUMN default_arrangement_id UUID;

ALTER TABLE worship_songs ADD CONSTRAINT worship_song_default_arrangement_fk
  FOREIGN KEY (id,default_arrangement_id) REFERENCES worship_song_arrangements(song_id,id)
  ON DELETE SET NULL (default_arrangement_id) DEFERRABLE INITIALLY DEFERRED;

CREATE INDEX worship_song_arrangements_active_order_idx
  ON worship_song_arrangements(song_id,(date_trunc('milliseconds',created_at AT TIME ZONE 'UTC')),id) WHERE active;

-- Initialize old catalog rows, including catalogs already mirrored to standbys.
DO $backfill$
DECLARE
  previous_restore_setting TEXT := current_setting('smart_church.redundancy_restore',true);
BEGIN
  PERFORM set_config('smart_church.redundancy_restore','on',true);
  UPDATE worship_songs song SET default_arrangement_id=initial.id
  FROM (
    SELECT DISTINCT ON (song_id) song_id,id FROM worship_song_arrangements
    WHERE active ORDER BY song_id,date_trunc('milliseconds',created_at AT TIME ZONE 'UTC'),id
  ) initial
  WHERE song.id=initial.song_id;
  PERFORM set_config('smart_church.redundancy_restore',COALESCE(previous_restore_setting,''),true);
END
$backfill$;

CREATE FUNCTION keep_worship_song_default_arrangement() RETURNS trigger AS $default$
BEGIN
  IF TG_OP <> 'DELETE' THEN
    IF NEW.active THEN
      UPDATE worship_songs SET default_arrangement_id=NEW.id
      WHERE id=NEW.song_id AND default_arrangement_id IS NULL;
      RETURN NULL;
    END IF;
    IF TG_OP='INSERT' OR NOT OLD.active THEN RETURN NULL; END IF;
  END IF;

  UPDATE worship_songs song
  SET default_arrangement_id=(
    SELECT arrangement.id FROM worship_song_arrangements arrangement
    WHERE arrangement.song_id=OLD.song_id AND arrangement.active
    ORDER BY date_trunc('milliseconds',arrangement.created_at AT TIME ZONE 'UTC'),arrangement.id LIMIT 1
  )
  WHERE song.id=OLD.song_id AND (song.default_arrangement_id=OLD.id OR song.default_arrangement_id IS NULL);
  RETURN NULL;
END
$default$ LANGUAGE plpgsql;

CREATE TRIGGER worship_song_arrangement_keep_default
AFTER INSERT OR UPDATE OF active OR DELETE ON worship_song_arrangements
FOR EACH ROW EXECUTE FUNCTION keep_worship_song_default_arrangement();
