import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { mfaKeyAvailable } from "../../auth-mfa.js";
import { canManagePeopleFields } from "../people-records/field-privacy.js";
import { readGrowthRoleSteps } from "../people-records/growth-role-steps.js";
import { groupCatalogWriter, type GroupCatalogDepartment } from "./group-directory-catalog.js";
import { readGroupInfoAccount } from "./group-info-access.js";

type Query = Pick<PoolClient, "query">;
type Kind = "leadership" | "participation";
type RoleFields = {
  name: string;
  abbreviation: string;
  kind: Kind;
  hidden: boolean;
  isDefault: boolean;
  growthStepId: string | null;
  mfaRequired: boolean;
};
type NewRole = Pick<RoleFields, "name" | "abbreviation" | "kind"> & Partial<RoleFields>;
type RoleChanges = Partial<RoleFields> & { expectedRevision: number; archived?: boolean; position?: number };
type GroupTypeRole = RoleFields & { id: string; groupTypeId: string; position: number; archivedAt: Date | null; revision: number };
type AssignableGroupTypeRole = { id: string; name: string; kind: Kind; role: "Leader" | "Member" };
type Assignment = { contactId: string; groupTypeRoleId: string | null };
type GroupTypeRoleAssignment = { groupTypeRoleId: string; groupTypeRoleName: string; groupTypeRoleArchived: boolean };
const rolePath = "/api/groups/types/:id/roles";
const uuid = { type: "string", format: "uuid" } as const;
const nullableUuid = { type: ["string", "null"], format: "uuid" } as const;
const idParams = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } } as const;
const roleParams = { ...idParams, required: ["id", "roleId"], properties: { id: uuid, roleId: uuid } } as const;
const roleFields = {
  name: { type: "string", minLength: 1, maxLength: 80 },
  abbreviation: { type: "string", minLength: 1, maxLength: 24 },
  kind: { type: "string", enum: ["leadership", "participation"] },
  hidden: { type: "boolean" },
  isDefault: { type: "boolean" },
  growthStepId: nullableUuid,
  mfaRequired: { type: "boolean" },
} as const;
const roleColumns = 'id,group_type_id AS "groupTypeId",name,abbreviation,kind,hidden,is_default AS "isDefault",growth_step_id AS "growthStepId",mfa_required AS "mfaRequired",position,archived_at AS "archivedAt",revision';
const maxPosition = 10_000;
const maxRevision = 2_147_483_647;

export async function hasGroupTypeRoleStorage(db: Query) {
  const { rows: [tables] } = await db.query<{ installed: boolean }>(
    "SELECT to_regclass('public.group_type_role_definitions') IS NOT NULL AND to_regclass('public.group_member_type_roles') IS NOT NULL AS installed",
  );
  return tables?.installed === true;
}

export async function readGroupTypeRoles(db: Query, departmentId: string, includeHidden: boolean, groupTypeId?: string, includeGrowth = false) {
  const { rows } = await db.query<GroupTypeRole>(
    `SELECT ${roleColumns.replace('growth_step_id', 'CASE WHEN $4 THEN growth_step_id END')} FROM group_type_role_definitions
      WHERE department_id=$1 AND ($2 OR NOT hidden) AND ($3::uuid IS NULL OR group_type_id=$3)
      ORDER BY position,lower(name),id`, [departmentId, includeHidden, groupTypeId ?? null, includeGrowth],
  );
  return rows;
}

export async function readAssignableGroupTypeRoles(db: Query, departmentId: string, groupId: string, roleIds?: string[]) {
  const { rows } = await db.query<AssignableGroupTypeRole>(
    `SELECT definition.id,definition.name,definition.kind,CASE definition.kind WHEN 'leadership' THEN 'Leader' ELSE 'Member' END AS role
       FROM church_groups grp
       JOIN group_type_definitions group_type ON group_type.department_id=grp.department_id AND group_type.legacy_label=grp.group_type
       JOIN group_type_role_definitions definition ON definition.department_id=group_type.department_id AND definition.group_type_id=group_type.id
      WHERE grp.department_id=$1 AND grp.id=$2 AND grp.source_system IS NULL
        AND group_type.archived_at IS NULL AND definition.archived_at IS NULL
        AND (($3::uuid[] IS NULL AND definition.is_default AND NOT definition.hidden AND definition.kind='participation') OR definition.id=ANY($3))
      ORDER BY definition.id FOR SHARE OF group_type,definition`, [departmentId, groupId, roleIds ?? null],
  );
  return rows;
}

export async function readAssignableGroupTypeRole(db: Query, departmentId: string, groupId: string, roleId?: string) {
  const [role] = await readAssignableGroupTypeRoles(db, departmentId, groupId, roleId ? [roleId] : undefined);
  return role ?? null;
}

export async function replaceGroupMemberTypeRoles(db: Query, departmentId: string, groupId: string, changes: Assignment[]) {
  if (!changes.length) return;
  const values = JSON.stringify(changes);
  await db.query(
    `DELETE FROM group_member_type_roles assignment
       USING jsonb_to_recordset($3::jsonb) AS input("contactId" uuid,"groupTypeRoleId" uuid)
       WHERE assignment.department_id=$1 AND assignment.group_id=$2
         AND assignment.contact_id=input."contactId" AND input."groupTypeRoleId" IS NULL`,
    [departmentId, groupId, values],
  );
  await db.query(
    `INSERT INTO group_member_type_roles AS assignment(department_id,group_id,contact_id,group_type_role_id)
       SELECT $1,$2,"contactId","groupTypeRoleId" FROM jsonb_to_recordset($3::jsonb) AS input("contactId" uuid,"groupTypeRoleId" uuid)
       WHERE "groupTypeRoleId" IS NOT NULL
       ON CONFLICT(group_id,contact_id) DO UPDATE SET group_type_role_id=EXCLUDED.group_type_role_id
       WHERE assignment.department_id=EXCLUDED.department_id AND assignment.group_type_role_id IS DISTINCT FROM EXCLUDED.group_type_role_id`,
    [departmentId, groupId, values],
  );
}

export async function readGroupMemberTypeRoles(db: Query, departmentId: string, groupId: string) {
  const { rows } = await db.query<GroupTypeRoleAssignment & { contactId: string }>(
    `SELECT assignment.contact_id AS "contactId",definition.id AS "groupTypeRoleId",definition.name AS "groupTypeRoleName",
       (definition.archived_at IS NOT NULL OR group_type.archived_at IS NOT NULL OR group_type.legacy_label IS DISTINCT FROM grp.group_type)
          AS "groupTypeRoleArchived"
       FROM group_member_type_roles assignment
       JOIN church_groups grp ON grp.id=assignment.group_id AND grp.department_id=assignment.department_id AND grp.source_system IS NULL
       JOIN group_type_role_definitions definition ON definition.department_id=assignment.department_id AND definition.id=assignment.group_type_role_id
       JOIN group_type_definitions group_type ON group_type.department_id=definition.department_id AND group_type.id=definition.group_type_id
      WHERE assignment.department_id=$1 AND assignment.group_id=$2`, [departmentId, groupId],
  );
  return new Map(rows.map(({ contactId, ...assignment }) => [contactId, assignment]));
}

async function canManageRoleMfa(db: Query, userId: string) {
  const { rows: [actor] } = await db.query<{ allowed: boolean }>(
    `SELECT (role='server_admin' OR COALESCE('server_manage'=ANY(server_permissions),false)) AS allowed
       FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user AND NOT is_demo_account
       AND NOT (must_change_password AND can_change_password)`, [userId],
  );
  return actor?.allowed === true;
}

function normalizeRole(input: RoleFields) {
  const name = input.name.trim();
  const abbreviation = input.abbreviation.trim();
  if (!name || !abbreviation || /\p{Cc}/u.test(name) || /\p{Cc}/u.test(abbreviation)) return null;
  return { ...input, name, abbreviation };
}

export function registerGroupTypeRoles(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  const write = groupCatalogWriter(context, department, "A role in this group type already uses this name or abbreviation.");
  routes.get<{ Params: { id: string } }>(rolePath, { schema: { params: idParams } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await department(request, reply);
    if (!departmentId) return reply;
    const current = await context.pool!.query("SELECT 1 FROM group_type_definitions WHERE department_id=$1 AND id=$2", [departmentId, request.params.id]);
    if (!current.rowCount) return reply.code(404).send({ error: "Group type not found at this location." });
    const manager = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("groups_manage");
    const canEditGrowth = manager && canManagePeopleFields(request);
    const canManageMfa = Boolean(manager && !request.headers.authorization && request.authenticatedUser && await canManageRoleMfa(context.pool!, request.authenticatedUser.id));
    return {
      canManageMfa,
      roles: await readGroupTypeRoles(context.pool!, departmentId, manager, request.params.id, canEditGrowth),
      ...(canEditGrowth ? { growthSteps: await readGrowthRoleSteps(context.pool!, departmentId) } : {}),
    };
  });

  routes.post<{ Params: { id: string }; Body: NewRole }>(rolePath, { schema: { params: idParams, body: {
    type: "object", additionalProperties: false, required: ["name", "abbreviation", "kind"], properties: roleFields,
  } } }, async (request, reply) => {
    let savedDepartmentId: string | undefined;
    const response = await write(request, reply, async (db, departmentId) => {
      const actor = request.authenticatedUser;
      const account = actor && await readGroupInfoAccount(db, departmentId, actor.id, true);
      if (!actor || !account?.manager) {
        reply.code(403);
        return { error: "Your permission to manage group type roles changed." };
      }
      const { id } = request.params;
      const { rows: [type] } = await db.query<{ archived_at: Date | null }>(
        "SELECT archived_at FROM group_type_definitions WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, id],
      );
      if (!type) { reply.code(404); return { error: "Group type not found at this location." }; }
      if (type.archived_at) { reply.code(409); return { error: "Restore the group type before changing its roles." }; }
      const values = normalizeRole({ hidden: false, isDefault: false, growthStepId: null, mfaRequired: false, ...request.body });
      if (!values || (values.isDefault && (values.kind !== "participation" || values.hidden))) {
        reply.code(400); return { error: "Enter valid role details. A visible participation role can be the default." };
      }
      if (values.mfaRequired && !await context.validateAccountSecuritySession?.(request, db, departmentId, "groups_manage")) {
        reply.code(403); return { error: "Server management access is required to change a role's MFA requirement." };
      }
      if (values.mfaRequired && !mfaKeyAvailable()) {
        reply.code(503); return { error: "Two-factor authentication is unavailable." };
      }
      if (values.growthStepId && !account.peopleManager) {
        reply.code(403); return { error: "People management access is required to set a role's growth step." };
      }
      if (values.growthStepId && !(await readGrowthRoleSteps(db, departmentId, true)).some(({ id }) => id === values.growthStepId)) {
        reply.code(400); return { error: "Choose a growth step from this location." };
      }
      if (values.isDefault && !await clearDefaultRole(db, departmentId, id)) {
        reply.code(409); return { error: "The previous default role cannot be revised further." };
      }
      const { rows: [role] } = await db.query<GroupTypeRole>(
        `INSERT INTO group_type_role_definitions(id,department_id,group_type_id,name,abbreviation,kind,hidden,is_default,growth_step_id,mfa_required,mfa_policy_revision,position)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$11,CASE WHEN $11 THEN 1 ELSE 0 END,
             (SELECT LEAST(COALESCE(MAX(position)+1,0),$10) FROM group_type_role_definitions WHERE department_id=$2 AND group_type_id=$3))
           RETURNING ${roleColumns}`,
        [randomUUID(), departmentId, id, values.name, values.abbreviation, values.kind, values.hidden, values.isDefault, values.growthStepId, maxPosition, values.mfaRequired],
      );
      savedDepartmentId = departmentId;
      reply.code(201);
      return { role };
    });
    if (savedDepartmentId && reply.statusCode < 400) context.realtime.publish("core:groups:changed", savedDepartmentId, { action: "group-type-role-added" });
    return response;
  });

  routes.patch<{ Params: { id: string; roleId: string }; Body: RoleChanges }>(rolePath + "/:roleId", { schema: { params: roleParams, body: {
    type: "object", additionalProperties: false, required: ["expectedRevision"], minProperties: 2,
    properties: { ...roleFields, expectedRevision: { type: "integer", minimum: 1, maximum: maxRevision },
      archived: { type: "boolean" }, position: { type: "integer", minimum: 0, maximum: maxPosition } },
  } } }, async (request, reply) => {
    let savedDepartmentId: string | undefined;
    const response = await write(request, reply, async (db, departmentId) => {
      const actor = request.authenticatedUser;
      const account = actor && await readGroupInfoAccount(db, departmentId, actor.id, true);
      if (!actor || !account?.manager) {
        reply.code(403); return { error: "Your permission to manage group type roles changed." };
      }
      const { id, roleId } = request.params;
      const { rows: [type] } = await db.query<{ archived_at: Date | null }>(
        "SELECT archived_at FROM group_type_definitions WHERE department_id=$1 AND id=$2 FOR SHARE", [departmentId, id],
      );
      if (!type) { reply.code(404); return { error: "Group type not found at this location." }; }
      if (type.archived_at) { reply.code(409); return { error: "Restore the group type before changing its roles." }; }
      const { rows: [previous] } = await db.query<GroupTypeRole>(
        `SELECT ${roleColumns} FROM group_type_role_definitions WHERE department_id=$1 AND group_type_id=$2 AND id=$3 FOR UPDATE`, [departmentId, id, roleId],
      );
      if (!previous) { reply.code(404); return { error: "Role not found in this group type." }; }
      const input = request.body;
      if (input.expectedRevision !== previous.revision) {
        reply.code(409); return { error: "This group type role changed. Reload it before saving." };
      }
      const position = input.position ?? previous.position;
      const archived = input.archived ?? Boolean(previous.archivedAt);
      const hidden = input.hidden ?? previous.hidden;
      const kind = input.kind ?? previous.kind;
      const eligibleDefault = !archived && !hidden && kind === "participation";
      const values = normalizeRole({
        name: input.name ?? previous.name, abbreviation: input.abbreviation ?? previous.abbreviation, kind, hidden,
        isDefault: input.isDefault ?? (eligibleDefault && previous.isDefault),
        growthStepId: input.growthStepId === undefined ? previous.growthStepId : input.growthStepId,
        mfaRequired: input.mfaRequired ?? previous.mfaRequired,
      });
      if (!values || (values.isDefault && !eligibleDefault)) {
        reply.code(400); return { error: "Enter valid role details. A visible, active participation role can be the default." };
      }
      const mfaPolicyChanged = values.mfaRequired !== previous.mfaRequired
        || (previous.mfaRequired && archived !== Boolean(previous.archivedAt));
      if (mfaPolicyChanged && !await context.validateAccountSecuritySession?.(request, db, departmentId, "groups_manage")) {
        reply.code(403); return { error: "Server management access is required to change a role's MFA requirement." };
      }
      if (mfaPolicyChanged && values.mfaRequired && (!previous.mfaRequired || !archived) && !mfaKeyAvailable()) {
        reply.code(503); return { error: "Two-factor authentication is unavailable." };
      }
      if (input.growthStepId !== undefined && input.growthStepId !== previous.growthStepId && !account.peopleManager) {
        reply.code(403); return { error: "People management access is required to change a role's growth step." };
      }
      if (input.growthStepId && input.growthStepId !== previous.growthStepId
        && !(await readGrowthRoleSteps(db, departmentId, true)).some(({ id }) => id === input.growthStepId)) {
        reply.code(400); return { error: "Choose a growth step from this location." };
      }
      if (kind !== previous.kind && (await db.query(
        "SELECT 1 FROM group_member_type_roles WHERE department_id=$1 AND group_type_role_id=$2 LIMIT 1", [departmentId, roleId],
      )).rowCount) {
        reply.code(409); return { error: "A role that is assigned to people cannot change between leadership and participation." };
      }
      if (values.name === previous.name && values.abbreviation === previous.abbreviation && kind === previous.kind
        && hidden === previous.hidden && values.isDefault === previous.isDefault && position === previous.position
        && archived === Boolean(previous.archivedAt) && values.growthStepId === previous.growthStepId && !mfaPolicyChanged) {
        return { role: { ...previous, growthStepId: account.peopleManager ? previous.growthStepId : null } };
      }
      if (previous.revision === maxRevision) {
        reply.code(409); return { error: "This group type role cannot be revised further." };
      }
      if (values.isDefault && !previous.isDefault && !await clearDefaultRole(db, departmentId, id)) {
        reply.code(409); return { error: "The previous default role cannot be revised further." };
      }
      const { rows: [role] } = await db.query<GroupTypeRole>(
        `UPDATE group_type_role_definitions SET name=$4,abbreviation=$5,kind=$6,hidden=$7,is_default=$8,growth_step_id=$9,position=$10,
           archived_at=CASE WHEN $11 THEN COALESCE(archived_at,clock_timestamp()) ELSE NULL END,revision=revision+1,
           mfa_required=$12,mfa_policy_revision=mfa_policy_revision+CASE WHEN $13 THEN 1 ELSE 0 END
         WHERE department_id=$1 AND group_type_id=$2 AND id=$3 RETURNING ${roleColumns}`,
        [departmentId, id, roleId, values.name, values.abbreviation, kind, hidden, values.isDefault, values.growthStepId, position, archived, values.mfaRequired, mfaPolicyChanged],
      );
      savedDepartmentId = departmentId;
      return { role: { ...role, growthStepId: account.peopleManager ? role.growthStepId : null } };
    });
    if (savedDepartmentId && reply.statusCode < 400) context.realtime.publish("core:groups:changed", savedDepartmentId, { action: "group-type-role-changed" });
    return response;
  });
}

async function clearDefaultRole(db: Query, departmentId: string, groupTypeId: string) {
  const previous = await db.query<{ revision: number }>(
    "SELECT revision FROM group_type_role_definitions WHERE department_id=$1 AND group_type_id=$2 AND is_default FOR UPDATE",
    [departmentId, groupTypeId],
  );
  if (!previous.rowCount) return true;
  if (previous.rows[0].revision === maxRevision) return false;
  await db.query(
    "UPDATE group_type_role_definitions SET is_default=false,revision=revision+1 WHERE department_id=$1 AND group_type_id=$2 AND is_default",
    [departmentId, groupTypeId],
  );
  return true;
}
