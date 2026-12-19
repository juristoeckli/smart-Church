import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { lockGroupDirectoryCatalog } from "../community/group-directory-catalog.js";
import { hasGroupTypeRoleStorage } from "../community/group-type-roles.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { postAudiences, type PostAudience, type PostAudienceLimit } from "./post-audience.js";
import { isSavedPostingInvitation, postingInvitationMaxLength } from "./posting-invitation.js";
import { postAlertDefaults, type PostAlertDefault } from "./post-alert-settings.js";

type Query = Pick<PoolClient, "query">;
type Authoring = "members" | "leaders" | "roles";
type Policy = {
  enabled: boolean;
  authoring: Authoring;
  roleIds: string[];
  defaultVisibility: PostAudience;
  maxVisibility: PostAudienceLimit;
  defaultCommentsEnabled: boolean;
};
type TypePolicy = Policy & { revision: number; defaultEnabled: boolean };
type GroupPolicy = { revision: number; postingInvitation: string | null; postAlertDefault: PostAlertDefault }
  & { [K in keyof Policy]: Policy[K] | null };
type GroupPolicyInput = Omit<GroupPolicy, "postingInvitation" | "postAlertDefault">
  & Pick<Partial<GroupPolicy>, "postingInvitation" | "postAlertDefault">;
type EffectiveGroupPolicy = Policy & Pick<GroupPolicy, "postingInvitation" | "postAlertDefault">;
type RoleOption = { id: string; name: string; kind: "leadership" | "participation" };
type Account = { userId: string; contactId: string | null; siteAdmin: boolean; groupManager: boolean };
type GroupContext = {
  id: string;
  status: string;
  groupTypeId: string | null;
  typePolicy: TypePolicy | null;
  groupPolicy: GroupPolicy | null;
  member: boolean;
  leader: boolean;
  assignedRoleId: string | null;
};

const typeDefaults: TypePolicy = {
  revision: 0, enabled: true, defaultEnabled: true, authoring: "members", roleIds: [],
  defaultVisibility: "location", maxVisibility: "location", defaultCommentsEnabled: true,
};
const groupDefaults: GroupPolicy = {
  revision: 0, enabled: null, authoring: null, roleIds: null,
  defaultVisibility: null, maxVisibility: null, defaultCommentsEnabled: null, postingInvitation: null, postAlertDefault: null,
};
const maximumRevision = 2_147_483_647;
const uuid = { type: "string", format: "uuid" } as const;
const typeParams = { type: "object", additionalProperties: false, required: ["groupTypeId"], properties: { groupTypeId: uuid } } as const;
const groupParams = { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: uuid } } as const;
const fields = {
  enabled: { type: "boolean" },
  authoring: { type: "string", enum: ["members", "leaders", "roles"] },
  roleIds: { type: "array", uniqueItems: true, maxItems: 100, items: uuid },
  defaultVisibility: { type: "string", enum: postAudiences },
  maxVisibility: { type: "string", enum: ["location", "members"] },
  defaultCommentsEnabled: { type: "boolean" },
} as const;
const revision = { type: "integer", minimum: 0, maximum: maximumRevision } as const;
const typeFields = { revision, ...fields, defaultEnabled: { type: "boolean" } } as const;
const groupFields = {
  revision,
  enabled: { type: ["boolean", "null"] },
  authoring: { type: ["string", "null"], enum: [...fields.authoring.enum, null] },
  roleIds: { ...fields.roleIds, type: ["array", "null"] },
  defaultVisibility: { type: ["string", "null"], enum: [...fields.defaultVisibility.enum, null] },
  maxVisibility: { type: ["string", "null"], enum: [...fields.maxVisibility.enum, null] },
  defaultCommentsEnabled: { type: ["boolean", "null"] },
} as const;
const invitationSchema = { type: ["string", "null"], maxLength: postingInvitationMaxLength } as const;
const postAlertDefaultSchema = { type: ["string", "null"], enum: [...postAlertDefaults, null] } as const;
const staleMessage = "Posting settings changed. Refresh them and try again.";

function effectivePolicy(type: TypePolicy, group: GroupPolicy): Policy {
  const maxVisibility = type.maxVisibility === "members" || group.maxVisibility === "members" ? "members" : "location";
  const authoring = group.authoring ?? type.authoring;
  return {
    enabled: type.enabled && (group.enabled ?? type.defaultEnabled),
    authoring,
    roleIds: authoring === "roles" ? (group.authoring ? group.roleIds ?? [] : type.roleIds) : [],
    defaultVisibility: maxVisibility === "members" ? "members" : group.defaultVisibility ?? type.defaultVisibility,
    maxVisibility,
    defaultCommentsEnabled: group.defaultCommentsEnabled ?? type.defaultCommentsEnabled,
  };
}

function effectiveGroupPolicy(group: GroupContext, policy = group.groupPolicy ?? groupDefaults): EffectiveGroupPolicy {
  const effective = effectivePolicy(group.typePolicy ?? typeDefaults, policy);
  return {
    ...effective,
    postingInvitation: group.status === "active" && effective.enabled ? policy.postingInvitation : null,
    postAlertDefault: policy.postAlertDefault,
  };
}

async function readAccount(db: Query, departmentId: string, userId: string, lock: boolean) {
  const { rows: [account] } = await db.query<Account>(
    `SELECT membership.user_id AS "userId",membership.contact_id AS "contactId",membership.role='site_admin' AS "siteAdmin",
            (membership.role='site_admin' OR COALESCE('groups_manage'=ANY(membership.permissions),false)) AS "groupManager"
       FROM department_memberships membership JOIN app_users actor ON actor.id=membership.user_id
      WHERE membership.department_id=$1 AND membership.user_id=$2 AND actor.is_enabled
        AND NOT (actor.must_change_password AND actor.can_change_password)
      ${lock ? "FOR SHARE OF membership,actor" : ""}`,
    [departmentId, userId],
  );
  return account ?? null;
}

const policyJson = (alias: string) => `json_build_object(
  'revision',${alias}.revision, 'enabled',${alias}.enabled,
  'authoring',${alias}.authoring, 'roleIds',${alias}.role_ids,
  'defaultVisibility',${alias}.default_visibility, 'maxVisibility',${alias}.max_visibility,
  'defaultCommentsEnabled',${alias}.default_comments_enabled${alias === "type_policy" ? ",'defaultEnabled',type_policy.default_enabled" : ",'postingInvitation',group_policy.posting_invitation,'postAlertDefault',group_policy.post_alert_default"})`;

async function readGroups(db: Query, departmentId: string, account: Account | null, groupIds: string[], lock: boolean) {
  if (lock && account?.contactId) {
    await db.query(
      `SELECT 1 FROM group_members member
         JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1
        WHERE person.id=$2 AND member.group_id=ANY($3::uuid[])
        ORDER BY member.group_id FOR SHARE OF member,person`,
      [departmentId, account.contactId, groupIds],
    );
  }
  const hasManagedRoles = await hasGroupTypeRoleStorage(db);
  return db.query<GroupContext>(
    `SELECT grp.id,COALESCE(to_jsonb(grp)->>'status','active') AS status, ${hasManagedRoles ? 'managed_type.id' : 'NULL::uuid'} AS "groupTypeId",
            ${hasManagedRoles ? `CASE WHEN type_policy.revision IS NOT NULL THEN ${policyJson("type_policy")} END` : 'NULL::json'} AS "typePolicy",
            CASE WHEN group_policy.revision IS NOT NULL THEN ${policyJson("group_policy")} END AS "groupPolicy",
            (member.group_id IS NOT NULL) AS member,
            COALESCE(regexp_replace(lower(member.role),'[^a-z]','','g') IN ('leader','coleader','groupowner','groupmanager'),false) AS leader,
            ${hasManagedRoles ? 'assigned_role.id' : 'NULL::uuid'} AS "assignedRoleId"
       FROM church_groups grp
       LEFT JOIN contacts person ON person.department_id=grp.department_id AND person.id=$3 AND person.archived_at IS NULL
       LEFT JOIN group_members member ON member.group_id=grp.id AND member.contact_id=person.id AND member.status='active'
       LEFT JOIN community_group_post_policies group_policy ON group_policy.department_id=grp.department_id AND group_policy.group_id=grp.id
       ${hasManagedRoles ? `LEFT JOIN group_type_definitions managed_type
          ON managed_type.department_id=grp.department_id AND managed_type.legacy_label=grp.group_type AND grp.source_system IS NULL
        LEFT JOIN community_group_type_post_policies type_policy
          ON type_policy.department_id=managed_type.department_id AND type_policy.group_type_id=managed_type.id
        LEFT JOIN group_member_type_roles assignment
          ON assignment.department_id=grp.department_id AND assignment.group_id=grp.id AND assignment.contact_id=member.contact_id
        LEFT JOIN group_type_role_definitions assigned_role ON assigned_role.department_id=grp.department_id
         AND assigned_role.group_type_id=managed_type.id AND assigned_role.id=assignment.group_type_role_id AND assigned_role.archived_at IS NULL` : ""}
      WHERE grp.department_id=$1 AND grp.id=ANY($2::uuid[]) AND $4::uuid IS NOT NULL
        AND smart_church_group_visible(grp.id,grp.department_id,$4)`,
    [departmentId, groupIds, account?.contactId ?? null, account?.userId ?? null],
  );
}

async function lockGroupPolicies(db: Query, departmentId: string, groupIds: string[]) {
  await lockGroupDirectoryCatalog(db, departmentId);
  await db.query(
    "SELECT id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",
    [departmentId, groupIds],
  );
}

export async function readGroupPostCapabilities(db: Query, departmentId: string, userId: string, groupIds: string[], lock = false) {
  const result = new Map<string, { canPost: boolean; canManagePostPolicy: boolean; policy: EffectiveGroupPolicy }>();
  if (!groupIds.length) return result;
  if (lock) await lockGroupPolicies(db, departmentId, groupIds);
  const account = await readAccount(db, departmentId, userId, lock);
  const { rows } = await readGroups(db, departmentId, account, groupIds, lock);
  for (const group of rows) {
    const policy = effectiveGroupPolicy(group);
    const allowedRole = group.assignedRoleId !== null && policy.roleIds.includes(group.assignedRoleId);
    const memberAuthor = group.member && (policy.authoring === "members"
      || (policy.authoring === "leaders" && group.leader) || (policy.authoring === "roles" && allowedRole));
    result.set(group.id, {
      canPost: group.status === "active" && policy.enabled && Boolean(account?.siteAdmin || memberAuthor),
      canManagePostPolicy: canManageGroupPolicy(account, group),
      policy,
    });
  }
  return result;
}

function canManageGroupPolicy(account: Account | null, group: GroupContext) {
  if (group.status === "archived") return false;
  return Boolean(account?.groupManager || (group.status === "active" && group.leader));
}

function configuredTypeSummary(group: GroupContext) {
  if (!group.groupTypeId) return null;
  const { enabled, defaultEnabled, maxVisibility } = group.typePolicy ?? typeDefaults;
  return { enabled, defaultEnabled, maxVisibility };
}


async function readTypeSettings(db: Query, departmentId: string, groupTypeId: string) {
  if (!await hasGroupTypeRoleStorage(db)) return null;
  const { rows: [type] } = await db.query<{ archived: boolean; policy: TypePolicy | null }>(
    `SELECT definition.archived_at IS NOT NULL AS archived,
            CASE WHEN type_policy.revision IS NOT NULL THEN ${policyJson("type_policy")} END AS policy
       FROM group_type_definitions definition
       LEFT JOIN community_group_type_post_policies type_policy
         ON type_policy.department_id=definition.department_id AND type_policy.group_type_id=definition.id
      WHERE definition.department_id=$1 AND definition.id=$2`,
    [departmentId, groupTypeId],
  );
  return type ?? null;
}

async function selectableRoles(db: Query, departmentId: string, groupTypeId: string | null, includeHidden: boolean) {
  if (!groupTypeId) return [];
  const { rows } = await db.query<RoleOption>(
    `SELECT id,name,kind FROM group_type_role_definitions WHERE department_id=$1 AND group_type_id=$2
      AND archived_at IS NULL AND ($3 OR NOT hidden) ORDER BY position,lower(name),id`,
    [departmentId, groupTypeId, includeHidden],
  );
  return rows;
}

function validPolicyRoles(policy: TypePolicy | GroupPolicy, roles: RoleOption[], preservedRoleIds: string[] = []) {
  if (policy.authoring !== "roles") return policy.roleIds === null || policy.roleIds.length === 0;
  const ids = policy.roleIds ?? [];
  return ids.length > 0 && new Set(ids).size === ids.length
    && ids.every(id => roles.some(role => role.id === id) || preservedRoleIds.includes(id));
}

function policyProblem(policy: TypePolicy | GroupPolicy, roles: RoleOption[], preservedRoleIds?: string[]) {
  if (!validPolicyRoles(policy, roles, preservedRoleIds)) return "Choose available roles from this group type.";
  if (policy.maxVisibility === "members" && policy.defaultVisibility !== null && policy.defaultVisibility !== "members") {
    return "The default audience cannot be wider than the allowed audience.";
  }
  return null;
}

export function registerGroupPostPolicies(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  const typePath = "/api/modules/community-feed/group-types/:groupTypeId/post-policy";
  const groupPath = "/api/modules/community-feed/groups/:groupId/post-policy";
  const unavailable = (reply: FastifyReply) => reply.code(503).send({ error: "Posting settings are unavailable." });
  const denied = (reply: FastifyReply) => reply.code(403).send({ error: "You cannot manage posting settings here." });

  async function write(
    request: FastifyRequest, reply: FastifyReply,
    change: (db: PoolClient, departmentId: string, userId: string) => Promise<unknown>,
  ) {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    if (!validateMutation(request, reply)) return reply;
    const departmentId = await resolveDepartmentId(request, reply);
    const userId = request.authenticatedUser?.id;
    if (!departmentId) return reply;
    if (!userId) return denied(reply);
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const result = await change(client, departmentId, userId);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      if (reply.statusCode < 400) {
        realtime.publish("module:community-feed:changed", departmentId, { action: "group-post-policy" });
      }
      return reply.header("Cache-Control", "private, no-store").send(result);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  }

  app.get<{ Params: { groupTypeId: string } }>(typePath, { schema: { params: typeParams } }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const account = await readAccount(pool, departmentId, request.authenticatedUser!.id, false);
    if (!account?.groupManager) return denied(reply);
    const { groupTypeId } = request.params;
    const type = await readTypeSettings(pool, departmentId, groupTypeId);
    if (!type) return reply.code(404).send({ error: "Group type not found." });
    const policy = type.policy ?? typeDefaults;
    const roles = await selectableRoles(pool, departmentId, groupTypeId, true);
    return reply.header("Cache-Control", "private, no-store").send({ policy, effective: effectivePolicy(policy, groupDefaults), roles, canEdit: !type.archived });
  });

  app.put<{ Params: { groupTypeId: string }; Body: TypePolicy }>(typePath, {
    schema: { params: typeParams, body: { type: "object", additionalProperties: false, required: Object.keys(typeFields), properties: typeFields } },
  }, (request, reply) => write(request, reply, async (db, departmentId, userId) => {
    await lockGroupDirectoryCatalog(db, departmentId);
    if (!(await readAccount(db, departmentId, userId, true))?.groupManager) {
      reply.code(403); return { error: "You cannot manage posting settings here." };
    }
    const { groupTypeId } = request.params;
    const type = await readTypeSettings(db, departmentId, groupTypeId);
    if (!type) { reply.code(404); return { error: "Group type not found." }; }
    if (type.archived) { reply.code(409); return { error: "Restore this group type before editing its posting settings." }; }
    const priorRevision = type.policy?.revision ?? 0;
    if (request.body.revision !== priorRevision || priorRevision >= maximumRevision) {
      reply.code(409); return { error: staleMessage };
    }
    const policy = { ...request.body, revision: priorRevision + 1, roleIds: request.body.roleIds.map(id => id.toLowerCase()) };
    const roles = await selectableRoles(db, departmentId, groupTypeId, true);
    const problem = policyProblem(policy, roles, type.policy?.roleIds);
    if (problem) { reply.code(400); return { error: problem }; }
    await db.query(
      `INSERT INTO community_group_type_post_policies
         (department_id,group_type_id,revision,enabled,default_enabled,authoring,role_ids,default_visibility,max_visibility,default_comments_enabled)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       ON CONFLICT (department_id,group_type_id) DO UPDATE SET
         revision=EXCLUDED.revision,enabled=EXCLUDED.enabled,default_enabled=EXCLUDED.default_enabled,authoring=EXCLUDED.authoring,
         role_ids=EXCLUDED.role_ids,default_visibility=EXCLUDED.default_visibility,max_visibility=EXCLUDED.max_visibility,
         default_comments_enabled=EXCLUDED.default_comments_enabled`,
      [departmentId, groupTypeId, policy.revision, policy.enabled, policy.defaultEnabled, policy.authoring, policy.roleIds,
        policy.defaultVisibility, policy.maxVisibility, policy.defaultCommentsEnabled],
    );
    return { policy, effective: effectivePolicy(policy, groupDefaults), roles, canEdit: true };
  }));

  app.get<{ Params: { groupId: string } }>(groupPath, { schema: { params: groupParams } }, async (request, reply) => {
    if (!pool || !isDatabaseReady()) return unavailable(reply);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const account = await readAccount(pool, departmentId, request.authenticatedUser!.id, false);
    const { rows: [group] } = await readGroups(pool, departmentId, account, [request.params.groupId], false);
    if (!group) return reply.code(404).send({ error: "Group not found." });
    const canEdit = canManageGroupPolicy(account, group);
    if (!canEdit && !account?.groupManager) return denied(reply);
    const policy = group.groupPolicy ?? groupDefaults;
    const roles = await selectableRoles(pool, departmentId, group.groupTypeId, Boolean(account?.groupManager));
    return reply.header("Cache-Control", "private, no-store").send({ policy, effective: effectiveGroupPolicy(group, policy), typePolicy: configuredTypeSummary(group), roles, canEdit });
  });

  app.put<{ Params: { groupId: string }; Body: GroupPolicyInput }>(groupPath, {
    schema: { params: groupParams, body: { type: "object", additionalProperties: false, required: Object.keys(groupFields), properties: { ...groupFields, postingInvitation: invitationSchema, postAlertDefault: postAlertDefaultSchema } } },
  }, (request, reply) => write(request, reply, async (db, departmentId, userId) => {
    const { groupId } = request.params;
    await lockGroupPolicies(db, departmentId, [groupId]);
    const account = await readAccount(db, departmentId, userId, true);
    const { rows: [group] } = await readGroups(db, departmentId, account, [groupId], true);
    if (!group) { reply.code(404); return { error: "Group not found." }; }
    if (!canManageGroupPolicy(account, group)) { reply.code(403); return { error: "You cannot manage posting settings here." }; }
    const priorRevision = group.groupPolicy?.revision ?? 0;
    if (request.body.revision !== priorRevision || priorRevision >= maximumRevision) {
      reply.code(409); return { error: staleMessage };
    }
    const postingInvitation = request.body.postingInvitation === undefined
      ? group.groupPolicy?.postingInvitation ?? null : request.body.postingInvitation?.trim() || null;
    if (!isSavedPostingInvitation(postingInvitation)) {
      reply.code(400); return { error: "Enter a short plain-text invitation." };
    }
    const postAlertDefault = request.body.postAlertDefault === undefined
      ? group.groupPolicy?.postAlertDefault ?? null : request.body.postAlertDefault;
    const policy = {
      ...request.body, revision: priorRevision + 1, roleIds: request.body.roleIds?.map(id => id.toLowerCase()) ?? null,
      postingInvitation, postAlertDefault,
    };
    const roles = await selectableRoles(db, departmentId, group.groupTypeId, Boolean(account?.groupManager));
    const problem = policyProblem(policy, roles, group.groupPolicy?.roleIds ?? []);
    if (problem) { reply.code(400); return { error: problem }; }
    if (policy.authoring !== "roles") policy.roleIds = null;
    await db.query(
      `INSERT INTO community_group_post_policies
         (department_id,group_id,revision,enabled,authoring,role_ids,default_visibility,max_visibility,default_comments_enabled,posting_invitation,post_alert_default)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (department_id,group_id) DO UPDATE SET
         revision=EXCLUDED.revision,enabled=EXCLUDED.enabled,authoring=EXCLUDED.authoring,role_ids=EXCLUDED.role_ids,
         default_visibility=EXCLUDED.default_visibility,max_visibility=EXCLUDED.max_visibility,default_comments_enabled=EXCLUDED.default_comments_enabled,posting_invitation=EXCLUDED.posting_invitation,
         post_alert_default=EXCLUDED.post_alert_default`,
      [departmentId, groupId, policy.revision, policy.enabled, policy.authoring, policy.roleIds, policy.defaultVisibility,
        policy.maxVisibility, policy.defaultCommentsEnabled, policy.postingInvitation, policy.postAlertDefault],
    );
    return { policy, effective: effectiveGroupPolicy(group, policy), typePolicy: configuredTypeSummary(group), roles, canEdit: true };
  }));
}
