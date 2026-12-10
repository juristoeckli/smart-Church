import type { PoolClient } from "pg";
import type { GroupInfoAudience } from "./group-info-value.js";

type Query = Pick<PoolClient, "query">;
type GroupInfoAccount = { userId: string; manager: boolean; peopleManager: boolean; contactId: string | null };
export type GroupInfoAccess = { audiences: readonly GroupInfoAudience[]; canEdit: boolean };

export async function readGroupInfoAccount(db: Query, departmentId: string, userId: string, write = false) {
  const { rows } = await db.query<GroupInfoAccount>(
    `SELECT membership.user_id AS "userId", (membership.role='site_admin' OR COALESCE('groups_manage'=ANY(membership.permissions),false)) AS manager,
            (membership.role='site_admin' OR COALESCE('people_manage'=ANY(membership.permissions),false)) AS "peopleManager",
            membership.contact_id AS "contactId"
       FROM department_memberships membership JOIN app_users actor ON actor.id=membership.user_id
      WHERE membership.department_id=$1 AND membership.user_id=$2 AND actor.is_enabled
        AND NOT (actor.must_change_password AND actor.can_change_password)
      ${write ? "FOR SHARE OF membership,actor" : ""}`,
    [departmentId, userId],
  );
  return rows[0] ?? null;
}

export async function readGroupInfoAccess(db: Query, departmentId: string, groupId: string, account: GroupInfoAccount, write = false): Promise<GroupInfoAccess | null> {
  const { rows: [group] } = await db.query<{ status: string }>(
    `SELECT status FROM church_groups WHERE department_id=$1 AND id=$2
        AND smart_church_group_visible(id, department_id, $3) ${write ? "FOR UPDATE" : ""}`,
    [departmentId, groupId, account.userId],
  );
  if (!group || (group.status === "archived" && !account.manager)) return null;
  if (account.manager) return { audiences: ["location", "members", "leaders", "managers"], canEdit: group.status !== "archived" };
  if (group.status !== "active" || !account.contactId) return { audiences: ["location"], canEdit: false };
  const { rows: [member] } = await db.query<{ leader: boolean }>(
    `SELECT regexp_replace(lower(member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager') AS leader
       FROM group_members member JOIN contacts person ON person.id=member.contact_id
      WHERE person.department_id=$1 AND person.id=$2 AND person.archived_at IS NULL
        AND member.group_id=$3 AND member.status='active'
      ${write ? "FOR SHARE OF member,person" : ""}`,
    [departmentId, account.contactId, groupId],
  );
  if (member?.leader) return { audiences: ["location", "members", "leaders"], canEdit: true };
  return { audiences: member ? ["location", "members"] : ["location"], canEdit: false };
}
