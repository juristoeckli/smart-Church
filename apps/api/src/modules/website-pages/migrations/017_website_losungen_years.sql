CREATE TABLE website_losungen_years (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  year integer NOT NULL CHECK (year BETWEEN 1900 AND 9999),
  revision integer NOT NULL CHECK (revision > 0),
  entries jsonb,
  imported_at timestamptz,
  PRIMARY KEY (department_id,year),
  CHECK ((entries IS NULL) = (imported_at IS NULL)),
  CHECK (entries IS NULL OR jsonb_typeof(entries) = 'object'),
  CHECK (entries IS NULL OR octet_length(entries::text) <= 5000000)
);


-- Record only the year and change, using the same authorized admin transaction
-- context as Website Pages changes. The verse contents never enter the audit log.
CREATE FUNCTION record_website_losungen_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor_id uuid := nullif(current_setting('smart_church.website_audit_actor',true),'')::uuid;
  actor_department uuid := nullif(current_setting('smart_church.website_audit_department',true),'')::uuid;
  actor_label text;
  change text;
BEGIN
  IF actor_id IS NULL OR actor_department IS NULL OR NEW.department_id<>actor_department THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.revision=NEW.revision THEN RETURN NULL; END IF;
    IF NEW.entries IS NULL THEN change := 'deleted';
    ELSIF OLD.entries IS NULL THEN change := 'created';
    ELSE change := 'updated';
    END IF;
  ELSE
    IF NEW.entries IS NULL THEN RETURN NULL; END IF;
    change := 'created';
  END IF;
  SELECT display_name INTO actor_label FROM app_users WHERE id=actor_id;
  IF actor_label IS NULL THEN RETURN NULL; END IF;
  actor_label := coalesce(nullif(btrim(left(btrim(regexp_replace(actor_label,U&'[\0001-\001F\007F-\009F]','','g')),100)),''),'Administrator');
  INSERT INTO website_change_audit(department_id,actor_user_id,actor_name,category,action,object_kind,title)
    VALUES (NEW.department_id,actor_id,actor_label,'settings',change,'site','Die Losungen '||NEW.year::text);
  RETURN NULL;
END;
$$;
CREATE TRIGGER website_audit_losungen AFTER INSERT OR UPDATE ON website_losungen_years
  FOR EACH ROW EXECUTE FUNCTION record_website_losungen_change();
