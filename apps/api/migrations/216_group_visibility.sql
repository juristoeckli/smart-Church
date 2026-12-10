ALTER TABLE church_groups ADD COLUMN visibility TEXT
  CHECK (visibility IN ('public','internal','restricted','hidden'));

CREATE TABLE group_visibility_grants (
  department_id UUID NOT NULL,
  group_id UUID NOT NULL,
  user_id UUID NOT NULL,
  PRIMARY KEY (department_id,group_id,user_id),
  FOREIGN KEY (department_id,group_id) REFERENCES church_groups(department_id,id) ON DELETE CASCADE,
  FOREIGN KEY (user_id,department_id) REFERENCES department_memberships(user_id,department_id) ON DELETE CASCADE
);

CREATE INDEX group_visibility_grants_account_idx ON group_visibility_grants(user_id,department_id);

CREATE FUNCTION smart_church_group_effective_visibility(configured TEXT, lifecycle TEXT)
RETURNS TEXT
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE
    WHEN lifecycle='draft' AND configured IN ('public','internal') THEN 'restricted'
    ELSE COALESCE(configured,'internal')
  END;
$$;

-- A null visibility preserves the existing signed-in location audience.
-- Signup links and their separate publication approvals are checked at their own entry points.
CREATE FUNCTION smart_church_group_visible(target_group UUID, target_department UUID, viewer UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE PARALLEL SAFE AS $$
  SELECT COALESCE((
    SELECT CASE
      WHEN viewer IS NULL THEN audience.mode='public' AND lifecycle.status='active'
      WHEN membership.user_id IS NULL THEN FALSE
      WHEN audience.mode IN ('public','internal') THEN TRUE
      WHEN membership.role='site_admin' OR COALESCE('groups_manage'=ANY(membership.permissions),FALSE) THEN TRUE
      WHEN EXISTS (
        SELECT 1 FROM group_visibility_grants access
        WHERE access.department_id=grp.department_id AND access.group_id=grp.id AND access.user_id=viewer
      ) THEN TRUE
      WHEN audience.mode='restricted' THEN EXISTS (
        SELECT 1 FROM group_members member
        JOIN contacts person ON person.id=member.contact_id AND person.department_id=grp.department_id
        WHERE member.group_id=grp.id AND member.contact_id=membership.contact_id AND member.status='active'
          AND person.archived_at IS NULL
      )
      ELSE FALSE
    END
    FROM church_groups grp
    LEFT JOIN (
      SELECT grant_row.* FROM department_memberships grant_row
      JOIN app_users account ON account.id=grant_row.user_id AND account.is_enabled
      WHERE grant_row.user_id=viewer AND grant_row.department_id=target_department
    ) membership ON membership.department_id=grp.department_id
    CROSS JOIN LATERAL (SELECT COALESCE(to_jsonb(grp)->>'status','active') AS status) lifecycle
    CROSS JOIN LATERAL (SELECT smart_church_group_effective_visibility(grp.visibility,lifecycle.status) AS mode) audience
    WHERE grp.id=target_group AND grp.department_id=target_department
  ),FALSE);
$$;
