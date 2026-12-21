ALTER TABLE resource_bookings
  ADD COLUMN IF NOT EXISTS quantity integer NOT NULL DEFAULT 1 CHECK (quantity BETWEEN 1 AND 10000),
  ADD COLUMN IF NOT EXISTS source_system text,
  ADD COLUMN IF NOT EXISTS source_instance_url text,
  ADD COLUMN IF NOT EXISTS source_id text;

ALTER TABLE resource_bookings ADD CONSTRAINT resource_bookings_source_check CHECK (
  (source_system IS NULL AND source_instance_url IS NULL AND source_id IS NULL)
  OR (source_system IS NOT DISTINCT FROM 'churchtools' AND source_instance_url IS NOT NULL AND source_id IS NOT NULL)
);

CREATE UNIQUE INDEX resource_bookings_churchtools_occurrence_idx
  ON resource_bookings(department_id, source_instance_url, source_id)
  WHERE source_system='churchtools';

ALTER TABLE resource_bookings DROP CONSTRAINT IF EXISTS resource_bookings_requester_attribution_check;
ALTER TABLE resource_bookings ADD CONSTRAINT resource_bookings_requester_attribution_check
  CHECK (requested_by IS NOT NULL OR requester_actor_id IS NOT NULL OR source_system IS NOT DISTINCT FROM 'churchtools');


CREATE OR REPLACE FUNCTION enforce_resource_intake_request() RETURNS trigger
LANGUAGE plpgsql AS $intake$
DECLARE intake boolean;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext(NEW.department_id::text),hashtext(NEW.resource_id::text));
  IF NEW.source_system='churchtools' THEN NEW.is_intake_request := false; RETURN NEW; END IF;
  SELECT intake_only INTO intake FROM bookable_resources WHERE id=NEW.resource_id AND department_id=NEW.department_id;
  IF TG_OP='INSERT' THEN
    -- Preserve expired and terminal ordinary bookings during snapshot restore.
    IF NOT NEW.is_intake_request AND (NEW.ends_at<=now() OR NEW.status IN ('declined','cancelled')) THEN RETURN NEW; END IF;
    NEW.is_intake_request := COALESCE(intake,false) OR NEW.is_intake_request;
  ELSIF NEW.resource_id IS DISTINCT FROM OLD.resource_id OR NEW.department_id IS DISTINCT FROM OLD.department_id THEN
    NEW.is_intake_request := COALESCE(intake,false);
  ELSE
    NEW.is_intake_request := OLD.is_intake_request;
  END IF;
  IF NEW.status='approved' AND (NEW.is_intake_request OR COALESCE(intake,false)) THEN
    RAISE EXCEPTION 'Assign a specific resource before approving this request.' USING ERRCODE='23P01';
  END IF;
  RETURN NEW;
END
$intake$;
