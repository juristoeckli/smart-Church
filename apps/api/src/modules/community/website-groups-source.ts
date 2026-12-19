import type { PoolClient } from "pg";
import { churchToolsPublicGroupProjectionSql } from "../churchtools-sync/group-visibility-import.js";

type Db = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type WebsiteGroupSource = { id: string; name: string; description: string; locationName: string };
export type WebsiteGroupSourceFacets = { categoryId: string | null; targetGroupId: string | null; ageGroupIds: string[] };

const facetColumns = `,
  (SELECT category.id
     FROM group_category_assignments assignment
     JOIN group_category_definitions category ON category.department_id=assignment.department_id AND category.id=assignment.category_id
    WHERE assignment.department_id=$1 AND assignment.group_id=source.id) AS "categoryId",
  (SELECT definition.id
     FROM group_audience_assignments assignment
     JOIN group_audience_definitions definition ON definition.department_id=assignment.department_id
       AND definition.id=assignment.definition_id AND definition.kind=assignment.kind
    WHERE assignment.department_id=$1 AND assignment.group_id=source.id AND assignment.kind='target') AS "targetGroupId",
  ARRAY(SELECT definition.id
     FROM group_audience_assignments assignment
     JOIN group_audience_definitions definition ON definition.department_id=assignment.department_id
       AND definition.id=assignment.definition_id AND definition.kind=assignment.kind
    WHERE assignment.department_id=$1 AND assignment.group_id=source.id AND assignment.kind='age'
    ORDER BY definition.sort_order,lower(definition.name),definition.id) AS "ageGroupIds"`;

/** $1 is the site. $2 is a UUID array of selected groups, or null to consider all groups in the site. */
export async function publicWebsiteGroupSourceCte(db: Db) {
  const verifiedGroup = await churchToolsPublicGroupProjectionSql(db);
  return `WITH verified_sources AS MATERIALIZED (
    SELECT verified.group_id,verified.name,verified.description FROM (${verifiedGroup}) verified
     WHERE verified.department_id=$1 AND ($2::uuid[] IS NULL OR verified.group_id=ANY($2))
  ), public_website_groups AS MATERIALIZED (
    SELECT grp.id,CASE WHEN grp.visibility_local_override THEN grp.name ELSE verified.name END AS name,
           CASE WHEN grp.visibility_local_override THEN grp.description ELSE verified.description END AS description
      FROM church_groups grp LEFT JOIN verified_sources verified ON verified.group_id=grp.id
     WHERE grp.department_id=$1 AND grp.status='active' AND grp.visibility='public'
       AND ($2::uuid[] IS NULL OR grp.id=ANY($2))
       AND (grp.visibility_local_override OR verified.group_id IS NOT NULL)
       AND smart_church_group_visible(grp.id,grp.department_id,NULL)
  )`;
}

export async function listPublicWebsiteGroupIds(db: Db, departmentId: string): Promise<string[]> {
  const { rows } = await db.query<{ id: string }>(
    `${await publicWebsiteGroupSourceCte(db)} SELECT id FROM public_website_groups ORDER BY id`,
    [departmentId, null],
  );
  return rows.map(row => row.id);
}

export async function readPublicWebsiteGroupSources(
  db: Db, departmentId: string, groupIds: readonly string[], options: { includeFacets: true },
): Promise<Array<WebsiteGroupSource & WebsiteGroupSourceFacets>>;
export async function readPublicWebsiteGroupSources(
  db: Db, departmentId: string, groupIds: readonly string[], options?: { includeFacets?: boolean },
): Promise<WebsiteGroupSource[]>;
export async function readPublicWebsiteGroupSources(
  db: Db, departmentId: string, groupIds: readonly string[], options?: { includeFacets?: boolean },
): Promise<WebsiteGroupSource[]> {
  const selected = [...new Set(groupIds.filter(id => uuid.test(id)).map(id => id.toLowerCase()))];
  if (!selected.length) return [];
  const { rows } = await db.query<WebsiteGroupSource>(
    `${await publicWebsiteGroupSourceCte(db)}
      SELECT source.id,source.name,source.description,site.name AS "locationName"${options?.includeFacets ? facetColumns : ""}
        FROM public_website_groups source JOIN departments site ON site.id=$1
       ORDER BY lower(source.name),source.id`,
    [departmentId, selected],
  );
  return rows;
}
