ALTER TABLE community_posts
  DROP CONSTRAINT community_posts_visibility_check,
  ADD CONSTRAINT community_posts_visibility_check
    CHECK (visibility IN ('location','members','group') AND (visibility='location' OR group_id IS NOT NULL));

ALTER TABLE community_group_type_post_policies
  DROP CONSTRAINT community_group_type_post_policies_default_visibility_check,
  ADD CONSTRAINT community_group_type_post_policies_default_visibility_check
    CHECK (default_visibility IN ('location', 'members', 'group')),
  ADD CONSTRAINT community_group_type_post_policies_group_default_within_cap
    CHECK (max_visibility <> 'members' OR default_visibility <> 'group');

ALTER TABLE community_group_post_policies
  DROP CONSTRAINT community_group_post_policies_default_visibility_check,
  ADD CONSTRAINT community_group_post_policies_default_visibility_check
    CHECK (default_visibility IN ('location', 'members', 'group')),
  ADD CONSTRAINT community_group_post_policies_group_default_within_cap
    CHECK (max_visibility <> 'members' OR default_visibility <> 'group');

CREATE FUNCTION community_feed_limit_inherited_posts(target_department UUID, target_group UUID)
RETURNS VOID LANGUAGE sql AS $$
  UPDATE community_posts SET visibility='members',updated_at=clock_timestamp()
    WHERE department_id=target_department AND group_id=target_group AND visibility='group';
$$;

-- Public groups and internal groups have the same signed-in location audience.
-- Only an active public group can also admit anonymous viewers.
CREATE FUNCTION community_feed_group_audience_level(configured TEXT, lifecycle TEXT)
RETURNS INTEGER LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE smart_church_group_effective_visibility(configured,lifecycle)
    WHEN 'hidden' THEN 0 WHEN 'restricted' THEN 1 ELSE 2 END;
$$;

CREATE FUNCTION community_feed_limit_posts_after_group_change()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('smart_church.redundancy_restore',true)='on' THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    RETURN NEW;
  END IF;

  IF TG_OP='DELETE' THEN
    PERFORM community_feed_limit_inherited_posts(OLD.department_id,OLD.id);
    RETURN OLD;
  END IF;

  IF community_feed_group_audience_level(NEW.visibility,NEW.status)
       > community_feed_group_audience_level(OLD.visibility,OLD.status)
     OR ((NEW.visibility='public' AND NEW.status='active') IS TRUE
          AND (OLD.visibility='public' AND OLD.status='active') IS NOT TRUE) THEN
    PERFORM community_feed_limit_inherited_posts(OLD.department_id,OLD.id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER community_feed_limit_posts_on_group_audience
  BEFORE UPDATE OF visibility,status OR DELETE ON church_groups
  FOR EACH ROW EXECUTE FUNCTION community_feed_limit_posts_after_group_change();

CREATE FUNCTION community_feed_limit_posts_before_new_group_viewer()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('smart_church.redundancy_restore',true)='on' THEN RETURN NEW; END IF;

  -- Group policy writes and posting capability checks take locks on this row.
  -- Serialize grant insertion with both so old posts cannot slip past the downgrade.
  PERFORM 1 FROM church_groups
    WHERE department_id=NEW.department_id AND id=NEW.group_id FOR UPDATE;

  IF EXISTS (
    SELECT 1 FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
     WHERE membership.department_id=NEW.department_id AND membership.user_id=NEW.user_id AND account.is_enabled
  ) AND NOT smart_church_group_visible(NEW.group_id,NEW.department_id,NEW.user_id) THEN
    PERFORM community_feed_limit_inherited_posts(NEW.department_id,NEW.group_id);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER community_feed_limit_posts_on_new_group_viewer
  BEFORE INSERT OR UPDATE OF department_id,group_id,user_id ON group_visibility_grants
  FOR EACH ROW EXECUTE FUNCTION community_feed_limit_posts_before_new_group_viewer();
