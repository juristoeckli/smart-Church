import type { PoolClient } from "pg";
import { feedGroupAudienceVersion, validPostAudience, type PostAudience, type PostAudienceLimit } from "./post-audience.js";
import { feedPostingInvitationVersion, isSavedPostingInvitation } from "./posting-invitation.js";
import { feedPostAlertVersion, isPostAlertDefault, type PostAlertDefault } from "./post-alert-settings.js";

export const feedPostingPolicyVersion = 14;
const maxPolicyRows = 100_000;
const maxRoleIds = 100;
const typeTable = "community_group_type_post_policies";
const groupTable = "community_group_post_policies";
const commonColumns = "revision,enabled,authoring,role_ids,default_visibility,max_visibility,default_comments_enabled";
const missingCoreData = "Community Feed group posting policies require their groups in the Core site snapshot.";
const missingCommunityData = "Community Feed posting policies require the corresponding Community group types and roles.";
const invalidPolicies = "The Community Feed posting policy snapshot is invalid or exceeds the supported limits.";

type Db = Pick<PoolClient, "query">;
type Authoring = "members" | "leaders" | "roles";

type PolicyFields = {
  revision: number;
  enabled: boolean | null;
  authoring: Authoring | null;
  role_ids: string[] | null;
  default_visibility: PostAudience | null;
  max_visibility: PostAudienceLimit | null;
  default_comments_enabled: boolean | null;
};

type TypePolicy = PolicyFields & {
  group_type_id: string;
  enabled: boolean;
  default_enabled: boolean;
  authoring: Authoring;
  role_ids: string[];
  default_visibility: PostAudience;
  max_visibility: PostAudienceLimit;
  default_comments_enabled: boolean;
};

type GroupPolicyFields = PolicyFields & { group_id: string; posting_invitation?: string | null; post_alert_default?: PostAlertDefault };
type GroupPolicy = GroupPolicyFields & { posting_invitation: string | null; post_alert_default: PostAlertDefault };

type PostingPolicies = { groupTypePostPolicies: TypePolicy[]; groupPostPolicies: GroupPolicy[] };

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(value);
}

function validRoleIds(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= maxRoleIds && value.every(uuid)
    && new Set(value).size === value.length;
}

function validAudienceLimit(value: unknown): value is PostAudienceLimit {
  return value === "location" || value === "members";
}

function validAuthoring(value: unknown): value is Authoring {
  return value === "members" || value === "leaders" || value === "roles";
}

function validPolicy(value: unknown): value is PolicyFields {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Partial<PolicyFields>;
  return typeof row.revision === "number" && Number.isInteger(row.revision) && row.revision >= 1 && row.revision <= 2_147_483_647
    && (row.enabled === null || typeof row.enabled === "boolean")
    && (row.authoring === null || validAuthoring(row.authoring))
    && (row.role_ids === null || validRoleIds(row.role_ids))
    && (row.authoring === "roles" ? Boolean(row.role_ids?.length) : !row.role_ids?.length)
    && (row.default_visibility === null || validPostAudience(row.default_visibility))
    && (row.max_visibility === null || validAudienceLimit(row.max_visibility))
    && (row.max_visibility !== "members" || row.default_visibility === null || row.default_visibility === "members")
    && (row.default_comments_enabled === null || typeof row.default_comments_enabled === "boolean");
}

function validTypePolicy(value: unknown): value is TypePolicy {
  if (!validPolicy(value) || Object.keys(value).length !== 9) return false;
  const row = value as Partial<TypePolicy>;
  return uuid(row.group_type_id) && typeof row.enabled === "boolean" && typeof row.default_enabled === "boolean"
    && validAuthoring(row.authoring) && validRoleIds(row.role_ids)
    && validPostAudience(row.default_visibility) && validAudienceLimit(row.max_visibility)
    && typeof row.default_comments_enabled === "boolean";
}

function validGroupPolicy(value: unknown, includesInvitation: boolean, includesPostAlerts: boolean): value is GroupPolicyFields {
  if (!validPolicy(value)) return false;
  const row = value as Partial<GroupPolicyFields>;
  return uuid(row.group_id) && Object.keys(value).length === 8 + Number(includesInvitation) + Number(includesPostAlerts)
    && (row.authoring === "roles" || row.role_ids === null)
    && (includesInvitation ? isSavedPostingInvitation(row.posting_invitation) : !Object.hasOwn(value, "posting_invitation"))
    && (includesPostAlerts ? isPostAlertDefault(row.post_alert_default) : !Object.hasOwn(value, "post_alert_default"));
}

function uniqueKeys<T>(rows: T[], key: (row: T) => string) {
  return new Set(rows.map(key)).size === rows.length;
}

export function feedPostingPoliciesFromSnapshot(input: unknown): PostingPolicies {
  const snapshot = input as { version?: unknown; groupTypePostPolicies?: unknown; groupPostPolicies?: unknown } | null | undefined;
  const typePolicies = snapshot?.groupTypePostPolicies;
  const groupPolicies = snapshot?.groupPostPolicies;
  const includesInvitation = Number(snapshot?.version) >= feedPostingInvitationVersion;
  const includesPostAlerts = Number(snapshot?.version) >= feedPostAlertVersion;
  if (!snapshot || Number(snapshot.version) < feedPostingPolicyVersion) {
    if ([typePolicies, groupPolicies].some(rows => rows !== undefined && (!Array.isArray(rows) || rows.length))) {
      throw new Error("The older Community Feed snapshot contains unsupported posting policies.");
    }
    return { groupTypePostPolicies: [], groupPostPolicies: [] };
  }
  if (!Array.isArray(typePolicies) || typePolicies.length > maxPolicyRows || !typePolicies.every(validTypePolicy)
    || !uniqueKeys(typePolicies, row => row.group_type_id)
    || !Array.isArray(groupPolicies) || groupPolicies.length > maxPolicyRows || !groupPolicies.every(row => validGroupPolicy(row, includesInvitation, includesPostAlerts))
    || !uniqueKeys(groupPolicies, row => row.group_id)) {
    throw new Error(invalidPolicies);
  }
  if (Number(snapshot.version) < feedGroupAudienceVersion && [...typePolicies, ...groupPolicies].some(policy => policy.default_visibility === "group")) {
    throw new Error("The older Community Feed snapshot contains unsupported inherited group audiences.");
  }
  return {
    groupTypePostPolicies: typePolicies,
    groupPostPolicies: groupPolicies.map(row => ({
      ...row, posting_invitation: row.posting_invitation ?? null, post_alert_default: row.post_alert_default ?? null,
    })),
  };
}

export function countFeedPostingPolicies(policies: PostingPolicies) {
  return policies.groupTypePostPolicies.length + policies.groupPostPolicies.length;
}

export async function loadFeedPostingPolicies(db: Db, departmentId: string): Promise<PostingPolicies> {
  const { rows: groupTypePostPolicies } = await db.query<TypePolicy>(
    `SELECT group_type_id,default_enabled,${commonColumns} FROM ${typeTable} WHERE department_id=$1 ORDER BY group_type_id`, [departmentId],
  );
  const { rows: groupPostPolicies } = await db.query<GroupPolicy>(
    `SELECT group_id,${commonColumns},posting_invitation,post_alert_default FROM ${groupTable} WHERE department_id=$1 ORDER BY group_id`, [departmentId],
  );
  return { groupTypePostPolicies, groupPostPolicies };
}

export async function hasFeedPostingPolicies(db: Db, departmentId: string) {
  const result = await db.query<{ present: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM ${typeTable} WHERE department_id=$1)
         OR EXISTS (SELECT 1 FROM ${groupTable} WHERE department_id=$1) AS present`, [departmentId],
  );
  return result.rows[0]?.present === true;
}

export async function protectFeedPostingPolicies(db: Db, departmentId: string, input: unknown) {
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedPostingPolicyVersion) && await hasFeedPostingPolicies(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing group posting policies.");
  }
  if (!(version >= feedPostingInvitationVersion)) {
    const { rowCount } = await db.query(
      `SELECT 1 FROM ${groupTable} WHERE department_id=$1 AND posting_invitation IS NOT NULL LIMIT 1`, [departmentId],
    );
    if (rowCount) throw new Error("The incoming Community Feed snapshot omits existing group posting invitations.");
  }
  if (!(version >= feedPostAlertVersion)) {
    const { rowCount } = await db.query(
      `SELECT 1 FROM ${groupTable} WHERE department_id=$1 AND post_alert_default IS NOT NULL LIMIT 1`, [departmentId],
    );
    if (rowCount) throw new Error("The incoming Community Feed snapshot omits existing group post alert defaults.");
  }
}

function requiresCommunity(policies: PostingPolicies) {
  return policies.groupTypePostPolicies.length > 0 || policies.groupPostPolicies.some(policy => policy.role_ids?.length);
}

function objectRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function resourceIds(rows: unknown) {
  return new Set(Array.isArray(rows) ? rows.map(row => objectRecord(row).id).filter(uuid) : []);
}

function matchesCommunity(policies: PostingPolicies, types: unknown, roles: unknown) {
  const typeIds = resourceIds(types);
  const typeByRole = new Map<string, string>();
  if (Array.isArray(roles)) {
    for (const item of roles) {
      const row = objectRecord(item);
      if (uuid(row.id) && uuid(row.group_type_id)) typeByRole.set(row.id, row.group_type_id);
    }
  }
  return policies.groupTypePostPolicies.every(policy => typeIds.has(policy.group_type_id)
      && policy.role_ids.every(roleId => typeByRole.get(roleId) === policy.group_type_id))
    && policies.groupPostPolicies.every(policy => (policy.role_ids ?? []).every(roleId => typeByRole.has(roleId)));
}

export function assertFeedPostingPolicySnapshotDependencies(policies: PostingPolicies, dependencies: ReadonlyMap<string, unknown>) {
  if (policies.groupPostPolicies.length) {
    const core = objectRecord(dependencies.get("core-site"));
    const groups = resourceIds(objectRecord(core.tables).church_groups);
    if (!policies.groupPostPolicies.every(policy => groups.has(policy.group_id))) throw new Error(missingCoreData);
  }
  if (requiresCommunity(policies)) {
    const community = objectRecord(dependencies.get("community"));
    if (!matchesCommunity(policies, community.groupTypeDefinitions, community.groupTypeRoleDefinitions)) {
      throw new Error(missingCommunityData);
    }
  }
}

export async function feedPostingPolicyDependencyBlockers(
  db: Db, departmentId: string, policies: PostingPolicies, moduleIds?: ReadonlySet<string>,
) {
  const blockers: string[] = [];
  if (policies.groupPostPolicies.length) {
    const { rows } = await db.query<{ id: string }>(
      "SELECT id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])",
      [departmentId, policies.groupPostPolicies.map(policy => policy.group_id)],
    );
    if ((moduleIds && !moduleIds.has("core-site")) || rows.length !== policies.groupPostPolicies.length) blockers.push(missingCoreData);
  }
  if (requiresCommunity(policies)) {
    const relations = await db.query<{ types: string | null; roles: string | null }>(
      "SELECT to_regclass('public.group_type_definitions')::text AS types,to_regclass('public.group_type_role_definitions')::text AS roles",
    );
    const types = relations.rows[0]?.types
      ? (await db.query("SELECT id FROM group_type_definitions WHERE department_id=$1", [departmentId])).rows : [];
    const roles = relations.rows[0]?.roles
      ? (await db.query("SELECT id,group_type_id FROM group_type_role_definitions WHERE department_id=$1", [departmentId])).rows : [];
    if ((moduleIds && !moduleIds.has("community")) || !matchesCommunity(policies, types, roles)) blockers.push(missingCommunityData);
  }
  return blockers;
}

export async function restoreFeedPostingPolicies(db: Db, departmentId: string, policies: PostingPolicies) {
  const blockers = await feedPostingPolicyDependencyBlockers(db, departmentId, policies);
  if (blockers.length) throw new Error(blockers.join(" "));

  await db.query(`DELETE FROM ${groupTable} WHERE department_id=$1`, [departmentId]);
  await db.query(`DELETE FROM ${typeTable} WHERE department_id=$1`, [departmentId]);
  const recordColumns = `revision integer,enabled boolean,authoring text,role_ids uuid[],
    default_visibility text,max_visibility text,default_comments_enabled boolean`;
  for (let first = 0; first < policies.groupTypePostPolicies.length; first += 500) {
    await db.query(
      `INSERT INTO ${typeTable}(department_id,group_type_id,default_enabled,${commonColumns})
       SELECT $1,group_type_id,default_enabled,${commonColumns}
       FROM jsonb_to_recordset($2::jsonb) AS policy(group_type_id uuid,default_enabled boolean,${recordColumns})`,
      [departmentId, JSON.stringify(policies.groupTypePostPolicies.slice(first, first + 500))],
    );
  }
  for (let first = 0; first < policies.groupPostPolicies.length; first += 500) {
    await db.query(
      `INSERT INTO ${groupTable}(department_id,group_id,${commonColumns},posting_invitation,post_alert_default)
       SELECT $1,group_id,${commonColumns},posting_invitation,post_alert_default
       FROM jsonb_to_recordset($2::jsonb) AS policy(group_id uuid,${recordColumns},posting_invitation text,post_alert_default text)`,
      [departmentId, JSON.stringify(policies.groupPostPolicies.slice(first, first + 500))],
    );
  }
}
