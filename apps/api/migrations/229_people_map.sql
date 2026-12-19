ALTER TABLE contacts
  ADD COLUMN map_latitude double precision,
  ADD COLUMN map_longitude double precision,
  ADD CONSTRAINT contacts_valid_map_pin CHECK (
    (map_latitude IS NULL AND map_longitude IS NULL) OR
    (map_latitude IS NOT NULL AND map_longitude IS NOT NULL
     AND map_latitude BETWEEN -90 AND 90 AND map_longitude BETWEEN -180 AND 180)
  );

-- Household edits, merges and imports can change an address outside the profile editor.
CREATE FUNCTION clear_stale_contact_pin() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.postal_address IS DISTINCT FROM OLD.postal_address
     AND NEW.map_latitude IS NOT DISTINCT FROM OLD.map_latitude
     AND NEW.map_longitude IS NOT DISTINCT FROM OLD.map_longitude THEN
    NEW.map_latitude := NULL;
    NEW.map_longitude := NULL;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER contact_address_invalidates_pin BEFORE UPDATE OF postal_address ON contacts
  FOR EACH ROW EXECUTE FUNCTION clear_stale_contact_pin();

CREATE TABLE installation_people_map_settings (
  installation_id uuid PRIMARY KEY REFERENCES installations(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  revision integer NOT NULL CHECK (revision > 0),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
