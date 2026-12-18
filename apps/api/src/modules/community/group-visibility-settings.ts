import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import type { ResolveGroupManager } from "./group-meeting-pins.js";
import { readChurchToolsFollowSourceVisibility } from "../churchtools-sync/group-visibility-import.js";

type GroupVisibility = "public" | "internal" | "restricted" | "hidden" | null;
type Viewer = { userId: string; name: string };
type Settings = { visibility: GroupVisibility; viewers: Viewer[]; localOverride: boolean; sourceVisibility: GroupVisibility; contactLeaderEnabled: boolean };
type GroupParams = { id: string };
type SettingsUpdate = {
  visibility: GroupVisibility;
  viewerIds: string[];
  expectedVisibility: GroupVisibility;
  expectedViewerIds: string[];
  overrideSource?: boolean;
  expectedLocalOverride?: boolean;
  contactLeaderEnabled?: boolean;
  expectedContactLeaderEnabled?: boolean;
};
type Queryable = Pick<PoolClient, "query">;

const base = "/api/groups/:id/visibility";
const uuid = { type: "string", format: "uuid" } as const;
const params = { type: "object", additionalProperties: false, required: ["id"], properties: { id: uuid } } as const;
const visibility = { type: ["string", "null"], enum: ["public", "internal", "restricted", "hidden", null] } as const;
const viewers = { type: "array", maxItems: 500, items: uuid } as const;
const notFound = { error: "Group not found." };
const managerRequired = { error: "Groups management access is required." };
const changed = { error: "Group visibility changed. Reload the settings before saving." };
const viewerName = "COALESCE(NULLIF(btrim(account.display_name),''),account.username)";
const canReceiveGrant = "account.is_enabled AND NOT account.is_service_user AND NOT (account.must_change_password AND account.can_change_password)";

function normalizedIds(ids: string[]) {
  return [...new Set(ids.map(id => id.toLowerCase()))].sort();
}

function sameIds(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}

async function readSettings(db: Queryable, departmentId: string, groupId: string) {
  const { rows: [settings] } = await db.query<Omit<Settings, "sourceVisibility">>(
    `SELECT grp.visibility, grp.visibility_local_override AS "localOverride",
      EXISTS(SELECT 1 FROM community_group_public_contact setting WHERE setting.department_id=grp.department_id AND setting.group_id=grp.id) AS "contactLeaderEnabled", COALESCE((
       SELECT jsonb_agg(jsonb_build_object('userId',account.id,'name',${viewerName}) ORDER BY lower(${viewerName}),account.id)
         FROM group_visibility_grants grant_row
         JOIN app_users account ON account.id=grant_row.user_id
        WHERE grant_row.department_id=grp.department_id AND grant_row.group_id=grp.id
     ),'[]'::jsonb) AS viewers
       FROM church_groups grp WHERE grp.department_id=$1 AND grp.id=$2`,
    [departmentId, groupId],
  );
  if (!settings) return null;
  return { ...settings, sourceVisibility: await readChurchToolsFollowSourceVisibility(db, departmentId, groupId) };
}

export function registerGroupVisibilitySettings(
  routes: FastifyInstance,
  context: ModuleServerContext,
  resolveManagerDepartment: ResolveGroupManager,
) {
  const { pool } = context;

  routes.get<{ Params: GroupParams }>(base, { schema: { params } }, async (request, reply) => {
    const departmentId = await resolveManagerDepartment(request, reply);
    if (!departmentId) return reply;
    reply.header("Cache-Control", "private, no-store");
    const settings = await readSettings(pool!, departmentId, request.params.id);
    return settings ?? reply.code(404).send(notFound);
  });

  routes.get<{ Params: GroupParams; Querystring: { q?: string } }>(base + "/candidates", {
    schema: { params, querystring: { type: "object", additionalProperties: false, properties: { q: { type: "string", maxLength: 100 } } } },
  }, async (request, reply) => {
    const departmentId = await resolveManagerDepartment(request, reply);
    if (!departmentId) return reply;
    reply.header("Cache-Control", "private, no-store");
    const group = await pool!.query("SELECT 1 FROM church_groups WHERE department_id=$1 AND id=$2", [departmentId, request.params.id]);
    if (!group.rowCount) return reply.code(404).send(notFound);
    const { rows } = await pool!.query<Viewer>(
      `SELECT account.id AS "userId",${viewerName} AS name
         FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
        WHERE membership.department_id=$1 AND ${canReceiveGrant}
          AND ($2='' OR strpos(lower(${viewerName}),lower($2))>0 OR strpos(lower(account.username),lower($2))>0)
        ORDER BY lower(${viewerName}),account.id LIMIT 50`,
      [departmentId, request.query.q?.trim() ?? ""],
    );
    return { viewers: rows };
  });

  routes.put<{ Params: GroupParams; Body: SettingsUpdate }>(base, {
    config: { realtimeBroadcast: false },
    schema: {
      params,
      body: {
        type: "object", additionalProperties: false, required: ["visibility", "viewerIds", "expectedVisibility", "expectedViewerIds"],
        properties: {
          visibility, viewerIds: viewers, expectedVisibility: visibility, expectedViewerIds: viewers,
          overrideSource: { type: "boolean" }, expectedLocalOverride: { type: "boolean" },
          contactLeaderEnabled: { type: "boolean" }, expectedContactLeaderEnabled: { type: "boolean" },
        },
      },
    },
  }, async (request, reply) => {
    const departmentId = await resolveManagerDepartment(request, reply);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    reply.header("Cache-Control", "private, no-store");
    const groupId = request.params.id;
    const { visibility: requestedVisibility, expectedVisibility, overrideSource, expectedLocalOverride,
      contactLeaderEnabled, expectedContactLeaderEnabled } = request.body;
    if (contactLeaderEnabled !== undefined && expectedContactLeaderEnabled === undefined) return reply.code(400).send(changed);
    const nextIds = normalizedIds(request.body.viewerIds);
    const expectedIds = normalizedIds(request.body.expectedViewerIds);
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const manager = await client.query(
        `SELECT 1 FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
          WHERE membership.department_id=$1 AND membership.user_id=$2 AND ${canReceiveGrant}
            AND (membership.role='site_admin' OR 'groups_manage'=ANY(membership.permissions))
          FOR SHARE OF membership,account`,
        [departmentId, request.authenticatedUser?.id],
      );
      if (!manager.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send(managerRequired);
      }
      const group = await client.query(
        "SELECT id FROM church_groups WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, groupId],
      );
      if (!group.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(404).send(notFound);
      }

      const current = (await readSettings(client, departmentId, groupId))!;
      const currentIds = normalizedIds(current.viewers.map(viewer => viewer.userId));
      if (current.visibility !== expectedVisibility || !sameIds(currentIds, expectedIds)
        || (expectedLocalOverride !== undefined && expectedLocalOverride !== current.localOverride)
        || (expectedContactLeaderEnabled !== undefined && expectedContactLeaderEnabled !== current.contactLeaderEnabled)) {
        await client.query("ROLLBACK");
        return reply.code(409).send(changed);
      }
      if (overrideSource === false && current.sourceVisibility === null) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "ChurchTools visibility is unavailable. Reload the settings before saving." });
      }
      const localOverride = overrideSource ?? (current.localOverride || current.visibility !== requestedVisibility);
      const nextVisibility = overrideSource === false ? current.sourceVisibility : requestedVisibility;
      const nextContactLeader = contactLeaderEnabled ?? current.contactLeaderEnabled;
      if (current.visibility === nextVisibility && current.localOverride === localOverride && sameIds(currentIds, nextIds)
        && current.contactLeaderEnabled === nextContactLeader) {
        await client.query("COMMIT");
        return current;
      }

      const prior = new Set(currentIds);
      // Retained grants remain removable even if their accounts are no longer eligible for new grants.
      const added = nextIds.filter(id => !prior.has(id));
      if (added.length) {
        const eligible = await client.query(
          `SELECT membership.user_id FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
            WHERE membership.department_id=$1 AND membership.user_id=ANY($2::uuid[]) AND ${canReceiveGrant}
            ORDER BY membership.user_id FOR SHARE OF membership,account`,
          [departmentId, added],
        );
        if (eligible.rowCount !== added.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose active viewer accounts from this location." });
        }
        await client.query(
          "INSERT INTO group_visibility_grants(department_id,group_id,user_id) SELECT $1,$2,unnest($3::uuid[])",
          [departmentId, groupId, added],
        );
      }
      if (currentIds.some(id => !nextIds.includes(id))) {
        await client.query(
          "DELETE FROM group_visibility_grants WHERE department_id=$1 AND group_id=$2 AND NOT (user_id=ANY($3::uuid[]))",
          [departmentId, groupId, nextIds],
        );
      }
      if (current.visibility !== nextVisibility || current.localOverride !== localOverride) {
        await client.query(
          "UPDATE church_groups SET visibility=$3,visibility_local_override=$4 WHERE department_id=$1 AND id=$2",
          [departmentId, groupId, nextVisibility, localOverride],
        );
      }
      if (nextContactLeader !== current.contactLeaderEnabled) {
        if (nextContactLeader) await client.query("INSERT INTO community_group_public_contact(department_id,group_id) VALUES($1,$2)", [departmentId, groupId]);
        else await client.query("DELETE FROM community_group_public_contact WHERE department_id=$1 AND group_id=$2", [departmentId, groupId]);
      }
      const result = (await readSettings(client, departmentId, groupId))!;
      await client.query("COMMIT");
      context.realtime.publish("core:groups:changed", departmentId, { action: "group-visibility-changed" });
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
}
