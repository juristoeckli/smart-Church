import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type WebsitePeopleSourceRole = { kind: "managed"; roleId: string } | { kind: "legacy"; roleKey: string };
export type WebsitePeopleSourceApproval = WebsitePeopleSourceRole & { groupId: string };
export type WebsitePeopleSourceRoleChoice =
  | { kind: "managed"; roleId: string; label: string; hidden: boolean }
  | { kind: "legacy"; roleKey: string; label: string };
export type WebsitePeopleSourceGroup = { groupId: string; name: string; roles: WebsitePeopleSourceRoleChoice[] };
export type WebsitePeopleSourceContact = { contactId: string; firstName: string; lastName: string };

type LegacyLabel = { groupId: string; label: string };
type ManagedMatch = { groupId: string; roleId: string };
type LegacyMatch = { groupId: string; label: string };

export function normalizeWebsitePeopleLegacyRoleKey(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase();
  return key && key.length <= 80 && !/\p{Cc}/u.test(key) ? key : null;
}

export function isWebsitePeopleLegacyRoleKey(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePeopleLegacyRoleKey(value) === value;
}

function normalizedUuid(value: string) {
  return uuid.test(value) ? value.toLowerCase() : null;
}

const unassignedRole = `NOT EXISTS (
  SELECT 1 FROM group_member_type_roles managed
   WHERE managed.group_id=member.group_id AND managed.contact_id=member.contact_id
)`;

async function readLegacyLabels(db: Db, departmentId: string, groupIds: readonly string[]) {
  if (!groupIds.length) return [];
  const { rows } = await db.query<LegacyLabel>(
    `SELECT DISTINCT grp.id AS "groupId",member.role AS label
         FROM church_groups grp JOIN group_members member ON member.group_id=grp.id
         JOIN contacts person ON person.id=member.contact_id AND person.department_id=grp.department_id
        WHERE grp.department_id=$1 AND grp.id=ANY($2::uuid[]) AND grp.status='active'
          AND member.status='active' AND person.archived_at IS NULL AND ${unassignedRole}
        ORDER BY "groupId",label`,
    [departmentId, groupIds],
  );
  return rows;
}

/** Private draft source choices. Callers apply their own administrative authorization. */
export async function readWebsitePeopleSourceGroups(
  db: Db, departmentId: string, groupIds?: readonly string[],
): Promise<WebsitePeopleSourceGroup[]> {
  const scope = groupIds === undefined ? null : [...new Set(groupIds.flatMap(id => normalizedUuid(id) ?? []))];
  if (scope?.length === 0) return [];

  const { rows: groups } = await db.query<WebsitePeopleSourceGroup>(
    `SELECT grp.id AS "groupId",grp.name,COALESCE((
         SELECT jsonb_agg(jsonb_build_object('kind','managed','roleId',role.id,'label',role.name,'hidden',role.hidden)
                          ORDER BY role.position,lower(role.name),role.id)
           FROM group_type_definitions group_type
           JOIN group_type_role_definitions role ON role.department_id=group_type.department_id AND role.group_type_id=group_type.id
          WHERE grp.source_system IS NULL AND group_type.department_id=grp.department_id AND group_type.legacy_label=grp.group_type
            AND group_type.archived_at IS NULL AND role.archived_at IS NULL
       ),'[]'::jsonb) AS roles
       FROM church_groups grp
      WHERE grp.department_id=$1 AND grp.status='active' AND ($2::uuid[] IS NULL OR grp.id=ANY($2))
      ORDER BY lower(grp.name),grp.id`,
    [departmentId, scope],
  );
  const byId = new Map(groups.map(group => [group.groupId, group]));
  const seen = new Set<string>();
  for (const { groupId, label } of await readLegacyLabels(db, departmentId, [...byId.keys()])) {
    const roleKey = normalizeWebsitePeopleLegacyRoleKey(label);
    if (!roleKey) continue;
    const key = groupId + ":" + roleKey;
    if (seen.has(key)) continue;
    seen.add(key);
    byId.get(groupId)?.roles.push({ kind: "legacy", roleKey, label: label.trim() });
  }
  return groups;
}

/** Prepare the approved source for caller-owned cache intersections in the same transaction. */
export async function prepareWebsitePeopleSourceContacts(
  db: Db, departmentId: string, approvals: readonly WebsitePeopleSourceApproval[],
) {
  const managed: ManagedMatch[] = [];
  const selectedLegacy = new Map<string, Set<string>>();
  for (const approval of approvals) {
    const groupId = normalizedUuid(approval.groupId);
    if (!groupId) continue;
    if (approval.kind === "managed") {
      const roleId = normalizedUuid(approval.roleId);
      if (roleId) managed.push({ groupId, roleId });
    } else if (approval.kind === "legacy" && isWebsitePeopleLegacyRoleKey(approval.roleKey)) {
      const keys = selectedLegacy.get(groupId) ?? new Set<string>();
      keys.add(approval.roleKey);
      selectedLegacy.set(groupId, keys);
    }
  }

  const legacy: LegacyMatch[] = [];
  for (const { groupId, label } of await readLegacyLabels(db, departmentId, [...selectedLegacy.keys()])) {
    const key = normalizeWebsitePeopleLegacyRoleKey(label);
    if (key && selectedLegacy.get(groupId)?.has(key)) legacy.push({ groupId, label });
  }
  const params: [string, string, string] = [departmentId, JSON.stringify(managed), JSON.stringify(legacy)];
  const cte = `WITH approved_contacts AS (
      SELECT member.contact_id
        FROM jsonb_to_recordset($2::jsonb) AS approved("groupId" uuid,"roleId" uuid)
        JOIN church_groups grp ON grp.id=approved."groupId" AND grp.department_id=$1 AND grp.source_system IS NULL AND grp.status='active'
        JOIN group_type_definitions group_type ON group_type.department_id=grp.department_id
          AND group_type.legacy_label=grp.group_type AND group_type.archived_at IS NULL
        JOIN group_type_role_definitions role ON role.id=approved."roleId" AND role.department_id=grp.department_id
          AND role.group_type_id=group_type.id AND role.archived_at IS NULL
        JOIN group_member_type_roles assignment ON assignment.department_id=grp.department_id
          AND assignment.group_id=grp.id AND assignment.group_type_role_id=role.id
        JOIN group_members member ON member.group_id=assignment.group_id AND member.contact_id=assignment.contact_id
          AND member.status='active' AND lower(btrim(member.role))=CASE role.kind WHEN 'leadership' THEN 'leader' ELSE 'member' END
      UNION
      SELECT member.contact_id
        FROM jsonb_to_recordset($3::jsonb) AS approved("groupId" uuid,label text)
        JOIN church_groups grp ON grp.id=approved."groupId" AND grp.department_id=$1 AND grp.status='active'
        JOIN group_members member ON member.group_id=grp.id AND member.status='active' AND member.role=approved.label
       WHERE ${unassignedRole}
    ), eligible_website_people AS (
      SELECT person.id AS contact_id,person.first_name,person.last_name
        FROM approved_contacts approved JOIN contacts person ON person.id=approved.contact_id AND person.department_id=$1
       WHERE person.archived_at IS NULL
    )`;
  return { cte, params };
}

/** Reevaluate approvals in the caller's transaction and return names for private drafts only. */
export async function readWebsitePeopleSourceContacts(
  db: Db, departmentId: string, approvals: readonly WebsitePeopleSourceApproval[],
): Promise<WebsitePeopleSourceContact[]> {
  if (!approvals.length) return [];
  const { cte, params } = await prepareWebsitePeopleSourceContacts(db, departmentId, approvals);
  const { rows } = await db.query<WebsitePeopleSourceContact>(
    `${cte}
      SELECT contact_id AS "contactId",first_name AS "firstName",last_name AS "lastName" FROM eligible_website_people
      ORDER BY lower(last_name),lower(first_name),contact_id`, params,
  );
  return rows;
}
