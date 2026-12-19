CREATE TABLE website_change_audit (
  department_id uuid NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
  actor_user_id uuid NOT NULL,
  actor_name text NOT NULL CHECK (length(actor_name) BETWEEN 1 AND 100 AND actor_name=btrim(actor_name) AND actor_name !~ U&'[\0001-\001F\007F-\009F]'),
  category text NOT NULL CHECK (category IN ('page','native','sidebar-element','sidebar-group','redirect','image','asset','contact-form','settings')),
  action text NOT NULL CHECK (action IN ('created','updated','published','withdrawn','deleted','archived','restored','cleared')),
  object_id uuid,
  object_kind text,
  title text CHECK (length(title) BETWEEN 1 AND 160 AND title=btrim(title) AND title !~ U&'[\0001-\001F\007F-\009F]'),
  published_at_change boolean,
  PRIMARY KEY (department_id,id),
  CHECK ((category='settings' AND object_id IS NULL) OR (category<>'settings' AND object_id IS NOT NULL)),
  CHECK (
    (category='settings' AND object_kind IS NOT NULL AND object_kind IN ('site','identity','appearance','branding','layout','sharing','sidebar-defaults','analytics','calendar-source','groups-source','news-source','news-import','news-tags'))
    OR (category='native' AND object_kind IS NOT NULL AND object_kind IN ('calendar-imported','calendar-manual','group-linked','group-manual','news-imported','news-manual'))
    OR (category NOT IN ('settings','native') AND object_kind IS NULL)
  ),
  CHECK ((category IN ('page','native','sidebar-element','sidebar-group')) = (published_at_change IS NOT NULL)),
  CHECK (action<>'cleared' OR (category='settings' AND object_kind='analytics')),
  CHECK (action NOT IN ('published','withdrawn') OR category IN ('page','native','sidebar-element','sidebar-group','image','asset')),
  CHECK (action<>'published' OR (category IN ('page','native','sidebar-element','sidebar-group') AND published_at_change)),
  CHECK (action<>'withdrawn' OR published_at_change IS DISTINCT FROM true),
  CHECK (action<>'deleted' OR published_at_change IS DISTINCT FROM true),
  CHECK (action<>'archived' OR category='contact-form'),
  CHECK (action<>'restored' OR category IN ('contact-form','image','asset'))
);
CREATE INDEX website_change_audit_recent ON website_change_audit(department_id,created_at DESC,id DESC);

-- No audit on public traffic or replication. Only an authorized admin transaction
-- binds its department and actor. Persist a small, explicit metadata projection;
-- never serialize a row, since it may hold password data or big binary assets.
CREATE FUNCTION record_website_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor_id uuid := nullif(current_setting('smart_church.website_audit_actor',true),'')::uuid;
  actor_department uuid := nullif(current_setting('smart_church.website_audit_department',true),'')::uuid;
  category_name text := TG_ARGV[0];
  kind_name text := nullif(TG_ARGV[1],'');
  department uuid;
  object uuid;
  label text;
  actor_label text;
  change text;
  live boolean;
  title_table text;
  title_column text := 'title';
BEGIN
  IF actor_id IS NULL OR actor_department IS NULL THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' THEN
    department := OLD.department_id;
    change := 'deleted';
  ELSE
    department := NEW.department_id;
    change := CASE WHEN TG_OP='INSERT' THEN 'created' ELSE 'updated' END;
  END IF;
  IF department<>actor_department THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.revision=NEW.revision THEN RETURN NULL; END IF;
  END IF;

  IF category_name IN ('page','native','sidebar-element','sidebar-group') THEN
    IF TG_OP='DELETE' THEN
      live := false;
      IF category_name='native' THEN
        object := OLD.content_id;
        kind_name := OLD.kind;
      ELSE
        object := OLD.id;
        label := OLD.draft->>'title';
      END IF;
    ELSE
      live := NEW.published IS NOT NULL;
      IF category_name='native' THEN
        object := NEW.content_id;
        kind_name := NEW.kind;
      ELSE
        object := NEW.id;
        label := CASE WHEN NEW.published_at IS NOT NULL AND TG_OP='UPDATE' AND NEW.published_at IS DISTINCT FROM OLD.published_at
          THEN NEW.published->>'title' ELSE NEW.draft->>'title' END;
      END IF;
      IF TG_OP='INSERT' THEN
        IF live THEN change := 'published'; END IF;
      ELSE
        IF OLD.published IS NOT NULL AND NEW.published IS NULL THEN change := 'withdrawn';
        ELSIF live AND (NEW.published_at IS DISTINCT FROM OLD.published_at OR NEW.published IS DISTINCT FROM OLD.published) THEN change := 'published';
        END IF;
      END IF;
    END IF;
    IF category_name='native' THEN
      title_table := CASE kind_name
        WHEN 'calendar-imported' THEN 'church_calendar_appointments'
        WHEN 'calendar-manual' THEN 'church_calendar_website_manual_appointments'
        WHEN 'group-linked' THEN 'church_groups'
        WHEN 'group-manual' THEN 'community_website_manual_groups'
        WHEN 'news-imported' THEN 'community_posts'
        WHEN 'news-manual' THEN 'community_website_news_manual_articles'
      END;
      IF kind_name='group-linked' THEN title_column := 'name'; END IF;
      IF title_table IS NOT NULL AND to_regclass('public.'||title_table) IS NOT NULL THEN
        EXECUTE format('SELECT %I FROM public.%I WHERE department_id=$1 AND id=$2',title_column,title_table)
          INTO label USING department,object;
      END IF;
    END IF;
  ELSIF category_name='settings' THEN
    IF kind_name='site' THEN
      IF TG_OP='DELETE' THEN label := OLD.title; ELSE label := NEW.title; END IF;
    ELSIF kind_name='analytics' AND current_setting('smart_church.website_audit_action',true)='cleared' THEN
      change := 'cleared';
    END IF;
  ELSE
    IF TG_OP='DELETE' THEN
      object := OLD.id;
      IF category_name='image' THEN label := OLD.label;
      ELSIF category_name='redirect' THEN label := OLD.source_path;
      ELSE label := OLD.title;
      END IF;
    ELSE
      object := NEW.id;
      IF category_name='image' THEN label := NEW.label;
      ELSIF category_name='redirect' THEN label := NEW.source_path;
      ELSE label := NEW.title;
      END IF;
      IF TG_OP='UPDATE' THEN
        IF category_name IN ('image','asset') THEN
          IF OLD.withdrawn_at IS NULL AND NEW.withdrawn_at IS NOT NULL THEN change := 'withdrawn';
          ELSIF OLD.withdrawn_at IS NOT NULL AND NEW.withdrawn_at IS NULL THEN change := 'restored';
          END IF;
        ELSIF category_name='contact-form' THEN
          IF OLD.archived_at IS NULL AND NEW.archived_at IS NOT NULL THEN change := 'archived';
          ELSIF OLD.archived_at IS NOT NULL AND NEW.archived_at IS NULL THEN change := 'restored';
          END IF;
        END IF;
      END IF;
    END IF;
  END IF;
  SELECT display_name INTO actor_label FROM app_users WHERE id=actor_id;
  IF actor_label IS NULL THEN RETURN NULL; END IF;
  actor_label := coalesce(nullif(left(btrim(regexp_replace(actor_label,U&'[\0001-\001F\007F-\009F]','','g')),100),''),'Administrator');
  label := nullif(left(btrim(regexp_replace(label,U&'[\0001-\001F\007F-\009F]','','g')),160),'');
  actor_label := btrim(actor_label);
  label := nullif(btrim(label),'');
  INSERT INTO website_change_audit(department_id,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change)
    VALUES (department,actor_id,actor_label,category_name,change,object,kind_name,label,live);
  RETURN NULL;
END;
$$;

CREATE TRIGGER website_audit_pages AFTER INSERT OR UPDATE OR DELETE ON website_pages FOR EACH ROW EXECUTE FUNCTION record_website_change('page','');
CREATE TRIGGER website_audit_native AFTER INSERT OR UPDATE OR DELETE ON website_native_content_presentation FOR EACH ROW EXECUTE FUNCTION record_website_change('native','');
CREATE TRIGGER website_audit_sidebar_elements AFTER INSERT OR UPDATE OR DELETE ON website_sidebar_elements FOR EACH ROW EXECUTE FUNCTION record_website_change('sidebar-element','');
CREATE TRIGGER website_audit_sidebar_groups AFTER INSERT OR UPDATE OR DELETE ON website_sidebar_groups FOR EACH ROW EXECUTE FUNCTION record_website_change('sidebar-group','');
CREATE TRIGGER website_audit_redirects AFTER INSERT OR UPDATE OR DELETE ON website_page_redirects FOR EACH ROW EXECUTE FUNCTION record_website_change('redirect','');
CREATE TRIGGER website_audit_images AFTER INSERT OR UPDATE OR DELETE ON website_page_images FOR EACH ROW EXECUTE FUNCTION record_website_change('image','');
CREATE TRIGGER website_audit_assets AFTER INSERT OR UPDATE OR DELETE ON website_page_assets FOR EACH ROW EXECUTE FUNCTION record_website_change('asset','');
CREATE TRIGGER website_audit_forms AFTER INSERT OR UPDATE OR DELETE ON website_contact_forms FOR EACH ROW EXECUTE FUNCTION record_website_change('contact-form','');
CREATE TRIGGER website_audit_settings AFTER INSERT OR UPDATE OR DELETE ON website_page_settings FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','site');
CREATE TRIGGER website_audit_identity AFTER INSERT OR UPDATE OR DELETE ON website_site_identity FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','identity');
CREATE TRIGGER website_audit_appearance AFTER INSERT OR UPDATE OR DELETE ON website_site_appearance FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','appearance');
CREATE TRIGGER website_audit_branding AFTER INSERT OR UPDATE OR DELETE ON website_site_branding FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','branding');
CREATE TRIGGER website_audit_layout AFTER INSERT OR UPDATE OR DELETE ON website_site_layout FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','layout');
CREATE TRIGGER website_audit_sharing AFTER INSERT OR UPDATE OR DELETE ON website_site_sharing FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','sharing');
CREATE TRIGGER website_audit_sidebar_defaults AFTER INSERT OR UPDATE OR DELETE ON website_sidebar_defaults FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','sidebar-defaults');
CREATE TRIGGER website_audit_analytics AFTER INSERT OR UPDATE OR DELETE ON website_analytics_settings FOR EACH ROW EXECUTE FUNCTION record_website_change('settings','analytics');

-- Source modules are optional. Record only authored source operations whose
-- transaction explicitly carries the website audit context. Derived imports,
-- caches, worker activity, submissions and replication never set that context.
CREATE FUNCTION record_website_source_change() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  actor_id uuid := nullif(current_setting('smart_church.website_audit_actor',true),'')::uuid;
  actor_department uuid := nullif(current_setting('smart_church.website_audit_department',true),'')::uuid;
  category_name text := TG_ARGV[0];
  kind_name text := nullif(TG_ARGV[1],'');
  mode text := TG_ARGV[2];
  department uuid;
  object uuid;
  label text;
  actor_label text;
  change text;
  live boolean;
  previous_live boolean;
  source_kind text;
BEGIN
  IF actor_id IS NULL OR actor_department IS NULL THEN RETURN NULL; END IF;
  IF TG_OP='DELETE' THEN
    department := OLD.department_id;
    change := 'deleted';
  ELSE
    department := NEW.department_id;
    change := CASE WHEN TG_OP='INSERT' THEN 'created' ELSE 'updated' END;
  END IF;
  IF department<>actor_department THEN RETURN NULL; END IF;
  IF TG_OP='UPDATE' THEN
    IF OLD.revision=NEW.revision THEN RETURN NULL; END IF;
  END IF;

  IF mode IN ('manual','scheduled-news') THEN
    IF TG_OP='DELETE' THEN
      object := OLD.id;
      label := OLD.title;
      live := false;
    ELSE
      object := NEW.id;
      label := NEW.title;
      IF mode='manual' THEN
        live := NEW.published_at IS NOT NULL AND NEW.published_at<=statement_timestamp();
        IF TG_OP='UPDATE' THEN previous_live := OLD.published_at IS NOT NULL AND OLD.published_at<=statement_timestamp(); END IF;
      ELSE
        live := NEW.publish_at IS NOT NULL AND NEW.publish_at<=statement_timestamp()
          AND (NEW.unpublish_at IS NULL OR NEW.unpublish_at>statement_timestamp());
        IF TG_OP='UPDATE' THEN
          previous_live := OLD.publish_at IS NOT NULL AND OLD.publish_at<=statement_timestamp()
            AND (OLD.unpublish_at IS NULL OR OLD.unpublish_at>statement_timestamp());
        END IF;
      END IF;
      IF live AND previous_live IS DISTINCT FROM true THEN change := 'published';
      ELSIF NOT live AND previous_live THEN change := 'withdrawn';
      END IF;
    END IF;
  ELSIF mode='group-preview' THEN
    IF TG_OP='DELETE' THEN
      object := OLD.group_id;
      label := OLD.preview_title;
      live := false;
    ELSE
      object := NEW.group_id;
      label := NEW.preview_title;
      live := NOT NEW.hidden;
      IF TG_OP='UPDATE' THEN
        IF OLD.hidden AND NOT NEW.hidden THEN change := 'published';
        ELSIF NOT OLD.hidden AND NEW.hidden THEN change := 'withdrawn';
        END IF;
      END IF;
    END IF;
    IF label IS NULL THEN SELECT name INTO label FROM church_groups WHERE department_id=department AND id=object; END IF;
  ELSIF mode IN ('group-image','news-image') THEN
    IF TG_OP='DELETE' THEN
      object := OLD.item_id;
      source_kind := OLD.item_kind;
    ELSE
      object := NEW.item_id;
      source_kind := NEW.item_kind;
      IF TG_OP='UPDATE' THEN
        IF OLD.content_type IS NOT NULL AND NEW.content_type IS NULL THEN change := 'withdrawn';
        ELSIF OLD.content_type IS NULL AND NEW.content_type IS NOT NULL THEN change := 'restored';
        END IF;
      END IF;
    END IF;
    IF mode='group-image' THEN
      IF source_kind='linked' THEN SELECT name INTO label FROM church_groups WHERE department_id=department AND id=object;
      ELSE SELECT title INTO label FROM community_website_manual_groups WHERE department_id=department AND id=object;
      END IF;
    ELSE
      IF source_kind='imported' THEN SELECT title INTO label FROM community_posts WHERE department_id=department AND id=object;
      ELSE SELECT title INTO label FROM community_website_news_manual_articles WHERE department_id=department AND id=object;
      END IF;
    END IF;
  ELSIF mode='tag' THEN
    IF TG_OP='DELETE' THEN label := coalesce(OLD.label,OLD.name); ELSE label := coalesce(NEW.label,NEW.name); END IF;
  ELSIF mode='source-settings' THEN
    IF TG_OP='DELETE' THEN label := OLD.title; ELSE label := NEW.title; END IF;
  END IF;
  -- news import settings omit the label and do not touch their credential fields.
  SELECT display_name INTO actor_label FROM app_users WHERE id=actor_id;
  IF actor_label IS NULL THEN RETURN NULL; END IF;
  actor_label := coalesce(nullif(btrim(left(btrim(regexp_replace(actor_label,U&'[\0001-\001F\007F-\009F]','','g')),100)),''),'Administrator');
  label := nullif(btrim(left(btrim(regexp_replace(label,U&'[\0001-\001F\007F-\009F]','','g')),160)),'');
  INSERT INTO website_change_audit(department_id,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change)
    VALUES (department,actor_id,actor_label,category_name,change,object,kind_name,label,live);
  RETURN NULL;
END;
$$;

DO $$
DECLARE
  source record;
BEGIN
  FOR source IN SELECT * FROM (VALUES
    ('church_calendar_website_manual_appointments','native','calendar-manual','manual'),
    ('community_website_manual_groups','native','group-manual','manual'),
    ('community_website_news_manual_articles','native','news-manual','scheduled-news'),
    ('church_calendar_website_settings','settings','calendar-source','source-settings'),
    ('community_website_groups_settings','settings','groups-source','source-settings'),
    ('community_website_news_settings','settings','news-source','source-settings'),
    ('community_website_post_import_settings','settings','news-import','import-settings'),
    ('community_website_group_previews','native','group-linked','group-preview'),
    ('community_website_group_images','image','','group-image'),
    ('community_website_news_images','image','','news-image'),
    ('community_website_news_tags','settings','news-tags','tag')
  ) AS mapping(table_name,category,kind,mode)
  LOOP
    IF to_regclass('public.'||source.table_name) IS NOT NULL THEN
      EXECUTE format(
        'CREATE TRIGGER website_audit_source AFTER INSERT OR UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION record_website_source_change(%L,%L,%L)',
        source.table_name,source.category,source.kind,source.mode);
    END IF;
  END LOOP;
END;
$$;
