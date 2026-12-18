CREATE TABLE website_custom_domains (
  department_id uuid PRIMARY KEY REFERENCES departments(id) ON DELETE CASCADE,
  revision integer NOT NULL CHECK (revision>0),
  hostname text UNIQUE,
  challenge text,
  verified_at timestamptz,
  CHECK ((hostname IS NULL)=(challenge IS NULL)),
  CHECK (verified_at IS NULL OR hostname IS NOT NULL),
  -- All base names exclude the www prefix, so their canonical www aliases
  -- cannot collide with any base name. Uniqueness reserves the pair atomically.
  CHECK (hostname IS NULL OR (length(hostname) BETWEEN 4 AND 222
    AND hostname !~ '^www\.'
    AND hostname ~ '^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,63}|xn--[a-z0-9-]{1,59})$')),
  CHECK (challenge IS NULL OR challenge ~ '^[0-9a-f]{64}$')
);

-- Record only the public hostname and action, never its TXT challenge.
CREATE FUNCTION record_website_custom_domain_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor_id uuid := nullif(current_setting('smart_church.website_audit_actor',true),'')::uuid;
  actor_department uuid := nullif(current_setting('smart_church.website_audit_department',true),'')::uuid;
  actor_label text;
  domain_label text;
  change text;
BEGIN
  IF actor_id IS NULL OR actor_department IS NULL OR NEW.department_id<>actor_department THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.revision=NEW.revision THEN RETURN NULL; END IF;
    IF NEW.hostname IS NULL THEN change := 'deleted'; domain_label := OLD.hostname;
    ELSIF OLD.hostname IS NULL THEN change := 'created'; domain_label := NEW.hostname;
    ELSE change := 'updated'; domain_label := NEW.hostname;
    END IF;
  ELSE
    IF NEW.hostname IS NULL THEN RETURN NULL; END IF;
    change := 'created'; domain_label := NEW.hostname;
  END IF;
  SELECT display_name INTO actor_label FROM app_users WHERE id=actor_id;
  IF actor_label IS NULL THEN RETURN NULL; END IF;
  actor_label := coalesce(nullif(btrim(left(btrim(regexp_replace(actor_label,U&'[\0001-\001F\007F-\009F]','','g')),100)),''),'Administrator');
  INSERT INTO website_change_audit(department_id,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change)
    VALUES(NEW.department_id,actor_id,actor_label,'settings',change,NULL,'site',left(domain_label,160),NULL);
  RETURN NULL;
END;
$$;
CREATE TRIGGER website_audit_custom_domains
  AFTER INSERT OR UPDATE ON website_custom_domains FOR EACH ROW EXECUTE FUNCTION record_website_custom_domain_change();
