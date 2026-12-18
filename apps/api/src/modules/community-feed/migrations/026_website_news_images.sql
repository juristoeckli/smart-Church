CREATE TABLE community_website_news_images (
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  item_kind TEXT NOT NULL CHECK (item_kind IN ('imported','manual')),
  item_id UUID NOT NULL,
  revision INTEGER NOT NULL CHECK (revision>0),
  content_type TEXT,
  content BYTEA,
  metadata JSONB,
  PRIMARY KEY (department_id,item_kind,item_id),
  CHECK ((content_type IS NULL)=(content IS NULL) AND (content IS NULL)=(metadata IS NULL)),
  CHECK (content IS NULL OR (octet_length(content) BETWEEN 1 AND 1048576 AND content_type IN ('image/png','image/jpeg','image/webp')
    AND jsonb_typeof(metadata)='object'))
);

-- An image belongs to one source item, even while that item is unpublished.
CREATE FUNCTION community_website_news_remove_owner_image() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM community_website_news_images
   WHERE department_id=OLD.department_id AND item_kind=TG_ARGV[0] AND item_id=OLD.id;
  RETURN OLD;
END;
$$;
CREATE TRIGGER community_website_news_imported_remove_image
  AFTER DELETE ON community_posts FOR EACH ROW EXECUTE FUNCTION community_website_news_remove_owner_image('imported');
CREATE TRIGGER community_website_news_manual_remove_image
  AFTER DELETE ON community_website_news_manual_articles FOR EACH ROW EXECUTE FUNCTION community_website_news_remove_owner_image('manual');
