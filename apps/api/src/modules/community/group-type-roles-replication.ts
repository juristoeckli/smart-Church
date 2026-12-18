import type { PoolClient } from "pg";
import { readGrowthRoleSteps } from "../people-records/growth-role-steps.js";
import { validGroupTypeSnapshotTimestamp, type GroupTypeDefinition } from "./group-types-replication.js";

export const communityGroupTypeRolesVersion = 19;
export const communityGroupTypeRoleMfaVersion = 26;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const control = /[\u0000-\u001f\u007f]/u;
type Db = Pick<PoolClient, "query">;

type RoleDefinition = {
  id: string;
  group_type_id: string;
  name: string;
  abbreviation: string;
  kind: "leadership" | "participation";
  hidden: boolean;
  is_default: boolean;
  position: number;
  archived_at: string | null;
  revision: number;
  growth_step_id: string | null;
  mfa_required: boolean;
  mfa_policy_revision: number;
};

type RoleAssignment = { group_id: string; contact_id: string; group_type_role_id: string };

export type GroupTypeRoles = {
  groupTypeRoleDefinitions: RoleDefinition[];
  groupMemberTypeRoles: RoleAssignment[];
};

function validUuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && uuid.test(value);
}

function validText(value: unknown, maximum: number, minimum: number) {
  if (typeof value !== "string" || value.trim() !== value || control.test(value)) return false;
  const length = Array.from(value).length;
  return length >= minimum && length <= maximum;
}

function validDefinition(value: unknown, hasMfa: boolean): value is RoleDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== (hasMfa ? 13 : 11)) return false;
  const row = value as Partial<RoleDefinition>;
  return validUuid(row.id) && validUuid(row.group_type_id)
    && validText(row.name, 80, 1) && validText(row.abbreviation, 24, 1)
    && (row.kind === "leadership" || row.kind === "participation")
    && typeof row.hidden === "boolean" && typeof row.is_default === "boolean"
    && typeof row.position === "number" && Number.isInteger(row.position) && row.position >= 0 && row.position <= 10_000
    && typeof row.revision === "number" && Number.isInteger(row.revision) && row.revision > 0 && row.revision <= 2_147_483_647
    && validGroupTypeSnapshotTimestamp(row.archived_at)
    && (!row.is_default || (row.kind === "participation" && !row.hidden && row.archived_at === null))
    && (row.growth_step_id === null || validUuid(row.growth_step_id))
    && (hasMfa
      ? typeof row.mfa_required === "boolean" && typeof row.mfa_policy_revision === "number" && Number.isInteger(row.mfa_policy_revision)
        && row.mfa_policy_revision >= (row.mfa_required ? 1 : 0) && row.mfa_policy_revision <= row.revision
      : !Object.hasOwn(row, "mfa_required") && !Object.hasOwn(row, "mfa_policy_revision"));
}

function validAssignment(value: unknown): value is RoleAssignment {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return false;
  const row = value as Partial<RoleAssignment>;
  return validUuid(row.group_id) && validUuid(row.contact_id) && validUuid(row.group_type_role_id);
}

export function groupTypeRolesFromSnapshot(
  snapshot: { version: number; groupTypeRoleDefinitions?: unknown; groupMemberTypeRoles?: unknown },
  types: GroupTypeDefinition[],
): GroupTypeRoles {
  const { groupTypeRoleDefinitions, groupMemberTypeRoles } = snapshot;
  if (snapshot.version < communityGroupTypeRolesVersion) {
    if ([groupTypeRoleDefinitions, groupMemberTypeRoles].some(rows => rows !== undefined && (!Array.isArray(rows) || rows.length))) {
      throw new Error("The older Community snapshot contains unsupported group type roles.");
    }
    return { groupTypeRoleDefinitions: [], groupMemberTypeRoles: [] };
  }
  if (!Array.isArray(groupTypeRoleDefinitions) || groupTypeRoleDefinitions.length > 100_000
    || !Array.isArray(groupMemberTypeRoles) || groupMemberTypeRoles.length > 500_000) {
    throw new Error("The Community group type role snapshot is invalid or exceeds the supported limits.");
  }
  const hasMfa = snapshot.version >= communityGroupTypeRoleMfaVersion;
  const typeIds = new Set(types.map(type => type.id));
  const roleIds = new Set<string>();
  const defaultTypes = new Set<string>();
  for (const row of groupTypeRoleDefinitions) {
    if (!validDefinition(row, hasMfa) || roleIds.has(row.id) || !typeIds.has(row.group_type_id)) {
      throw new Error("The Community snapshot contains an invalid or duplicate group type role.");
    }
    roleIds.add(row.id);
    if (row.is_default) {
      if (defaultTypes.has(row.group_type_id)) throw new Error("A Community group type has more than one default role.");
      defaultTypes.add(row.group_type_id);
    }
  }
  const memberIds = new Set<string>();
  for (const row of groupMemberTypeRoles) {
    if (!validAssignment(row) || !roleIds.has(row.group_type_role_id)) {
      throw new Error("The Community snapshot contains an invalid group type role assignment.");
    }
    const key = `${row.group_id}:${row.contact_id}`;
    if (memberIds.has(key)) throw new Error("The Community snapshot assigns more than one type role to a group member.");
    memberIds.add(key);
  }
  return {
    groupTypeRoleDefinitions: hasMfa ? groupTypeRoleDefinitions : groupTypeRoleDefinitions.map(row => ({ ...row, mfa_required: false, mfa_policy_revision: 0 })),
    groupMemberTypeRoles,
  };
}

export const missingGroupTypeRoleGrowthSteps = "Community group type roles require the corresponding People Records growth steps.";

function hasGrowthSteps(roles: GroupTypeRoles, steps: unknown[]) {
  const ids = new Set(steps.flatMap(step => {
    const id = step && typeof step === "object" && "id" in step && typeof step.id === "string" ? step.id.toLowerCase() : null;
    return validUuid(id) ? [id] : [];
  }));
  return roles.groupTypeRoleDefinitions.every(role => role.growth_step_id === null || ids.has(role.growth_step_id));
}

export function assertGroupTypeRoleGrowthSnapshot(roles: GroupTypeRoles, snapshot: unknown) {
  if (!roles.groupTypeRoleDefinitions.some(role => role.growth_step_id)) return;
  const growth = snapshot && typeof snapshot === "object" && "growth" in snapshot ? snapshot.growth : null;
  const steps = Array.isArray(growth) && growth.length === 1 && Array.isArray(growth[0]?.steps) ? growth[0].steps : [];
  if (!hasGrowthSteps(roles, steps)) throw new Error(missingGroupTypeRoleGrowthSteps);
}

export async function groupTypeRoleGrowthStepsAvailable(
  client: Db,
  departmentId: string,
  roles: GroupTypeRoles,
  moduleIds?: ReadonlySet<string>,
) {
  if (!roles.groupTypeRoleDefinitions.some(role => role.growth_step_id)) return true;
  if (moduleIds && !moduleIds.has("people-records")) return false;
  return hasGrowthSteps(roles, await readGrowthRoleSteps(client, departmentId));
}

export async function loadGroupTypeRoles(client: Db, departmentId: string): Promise<GroupTypeRoles> {
  const { rows: groupTypeRoleDefinitions } = await client.query<RoleDefinition>(
    `SELECT id,group_type_id,name,abbreviation,kind,hidden,is_default,position,revision,growth_step_id,mfa_required,mfa_policy_revision,
            to_char(archived_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS archived_at
       FROM group_type_role_definitions WHERE department_id=$1 ORDER BY id`,
    [departmentId],
  );
  const { rows: groupMemberTypeRoles } = await client.query<RoleAssignment>(
    `SELECT group_id,contact_id,group_type_role_id
       FROM group_member_type_roles WHERE department_id=$1 ORDER BY group_id,contact_id`,
    [departmentId],
  );
  return { groupTypeRoleDefinitions, groupMemberTypeRoles };
}

export async function protectExistingGroupTypeRoles(client: Db, departmentId: string) {
  const { rowCount } = await client.query("SELECT 1 FROM group_type_role_definitions WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (rowCount) throw new Error("The incoming Community snapshot omits existing managed group type roles.");
}

/** Roles are archived rather than removed, so recorded MFA history must remain present and monotonic. */
export async function protectExistingGroupTypeRoleMfa(client: Db, departmentId: string, incoming?: GroupTypeRoles) {
  const { rows: existing } = await client.query<Pick<RoleDefinition, "id" | "group_type_id" | "mfa_required" | "mfa_policy_revision" | "archived_at">>(
    `SELECT id,group_type_id,mfa_required,mfa_policy_revision,archived_at
       FROM group_type_role_definitions WHERE department_id=$1 AND mfa_policy_revision>0`, [departmentId],
  );
  if (!existing.length) return;
  const byId = new Map(incoming?.groupTypeRoleDefinitions.map(row => [row.id,row]));
  for (const local of existing) {
    const remote = byId.get(local.id);
    if (!remote) throw new Error("The incoming Community snapshot omits existing group type role MFA policy history.");
    if (remote.group_type_id !== local.group_type_id || remote.mfa_policy_revision < local.mfa_policy_revision
      || (remote.mfa_policy_revision === local.mfa_policy_revision && (remote.mfa_required !== local.mfa_required
        || (local.mfa_required && Boolean(remote.archived_at) !== Boolean(local.archived_at))))) {
      throw new Error("The incoming Community snapshot conflicts with existing group type role MFA policy history.");
    }
  }
}

export async function clearGroupTypeRoles(client: Db, departmentId: string) {
  await client.query("DELETE FROM group_member_type_roles WHERE department_id=$1", [departmentId]);
  await client.query("DELETE FROM group_type_role_definitions WHERE department_id=$1", [departmentId]);
}

export async function restoreGroupTypeRoles(client: Db, departmentId: string, roles: GroupTypeRoles) {
  for (let first = 0; first < roles.groupTypeRoleDefinitions.length; first += 500) {
    const batch = roles.groupTypeRoleDefinitions.slice(first, first + 500);
    await client.query(
      `INSERT INTO group_type_role_definitions
         (id,department_id,group_type_id,name,abbreviation,kind,hidden,is_default,position,archived_at,revision,growth_step_id,mfa_required,mfa_policy_revision)
       SELECT incoming.id,$1,incoming.group_type_id,incoming.name,incoming.abbreviation,incoming.kind,
              incoming.hidden,incoming.is_default,incoming.position,incoming.archived_at,incoming.revision,incoming.growth_step_id,incoming.mfa_required,incoming.mfa_policy_revision
       FROM jsonb_to_recordset($2::jsonb) incoming(id uuid,group_type_id uuid,name text,abbreviation text,
         kind text,hidden boolean,is_default boolean,position integer,archived_at timestamptz,revision integer,growth_step_id uuid,mfa_required boolean,mfa_policy_revision integer)`,
      [departmentId, JSON.stringify(batch)],
    );
  }
  for (let first = 0; first < roles.groupMemberTypeRoles.length; first += 500) {
    const batch = roles.groupMemberTypeRoles.slice(first, first + 500);
    const result = await client.query(
      `INSERT INTO group_member_type_roles(department_id,group_id,contact_id,group_type_role_id)
       SELECT $1,incoming.group_id,incoming.contact_id,incoming.group_type_role_id
       FROM jsonb_to_recordset($2::jsonb) incoming(group_id uuid,contact_id uuid,group_type_role_id uuid)
       JOIN church_groups grp ON grp.id=incoming.group_id AND grp.department_id=$1 AND grp.source_system IS NULL
       JOIN contacts contact ON contact.id=incoming.contact_id AND contact.department_id=$1
       JOIN group_members member ON member.group_id=grp.id AND member.contact_id=contact.id
       JOIN group_type_role_definitions definition ON definition.id=incoming.group_type_role_id AND definition.department_id=$1
         AND lower(btrim(member.role))=CASE definition.kind WHEN 'leadership' THEN 'leader' ELSE 'member' END`,
      [departmentId, JSON.stringify(batch)],
    );
    if (result.rowCount !== batch.length) throw new Error("A Community group type role assignment does not match a native membership in the restored location.");
  }
}
