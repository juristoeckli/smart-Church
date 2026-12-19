import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import {
  deleteWorshipSongCategory, listWorshipSongCategories, listWorshipSongCategoryGrants, saveWorshipSongCategory,
  setWorshipSongCategoryAccessEnabled, setWorshipSongCategoryGrant, worshipSongCategoryAccessEnabled,
  type WorshipSongCategoryGrant, type WorshipSongCategoryPermission,
} from "./worship-song-category-access.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, admin?: boolean) => Promise<string | null>;
  validMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type Actor = { departmentId: string; userId: string };
type CategoryParams = { categoryId: string };
type NameBody = { name: string };
type GrantSubject = { subject: "member" | "group"; subjectId: string; displayName: string };
type GrantBody = Omit<WorshipSongCategoryGrant, "permission"> & { permission: WorshipSongCategoryPermission | null };
const categoryPath = "/api/worship/song-categories";
const uuid = { type: "string", format: "uuid" } as const;
const categoryParams = { type: "object", required: ["categoryId"], properties: { categoryId: uuid } } as const;
const nameBody = { type: "object", required: ["name"], additionalProperties: false,
  properties: { name: { type: "string", minLength: 1, maxLength: 80 } } } as const;
const grantBody = { type: "object", required: ["subject", "subjectId", "permission"], additionalProperties: false,
  properties: { subject: { type: "string", enum: ["member", "group"] }, subjectId: uuid,
    permission: { anyOf: [{ type: "string", enum: ["view", "edit"] }, { type: "null" }] } } } as const;

const categoryErrors = {
  forbidden: [403, "Only location administrators can manage song categories."],
  invalid: [400, "Enter valid song category details."],
  missing: [404, "Song category not found."],
  duplicate: [409, "A song category with this name already exists."],
  "in-use": [409, "Remove this category from all songs before deleting it."],
  "unknown-subject": [404, "Choose an available member or group at this location."],
} as const;

function categoryError(reply: FastifyReply, status: keyof typeof categoryErrors) {
  const [code, error] = categoryErrors[status];
  return reply.code(code).send({ error });
}

export function registerWorshipSongCategoryRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function resolveActor(request: FastifyRequest, reply: FastifyReply, admin = false): Promise<Actor | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "The worship library is unavailable." });
      return null;
    }
    const departmentId = await deps.resolveScope(request, reply, admin);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || (admin && (user.isServiceUser || request.headers.authorization))) {
      reply.code(403).send({ error: "A location administrator browser session is required." });
      return null;
    }
    return { departmentId, userId: user.id };
  }

  async function mutate<T>(
    request: FastifyRequest, reply: FastifyReply, write: (client: PoolClient, actor: Actor) => Promise<T>,
  ): Promise<T | null> {
    const actor = await resolveActor(request, reply, true);
    if (!actor || !deps.validMutation(request, reply)) return null;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(client, actor.departmentId)) {
        await client.query("ROLLBACK");
        reply.code(423).send({ error: "This location is read-only." });
        return null;
      }
      const result = await write(client, actor);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  app.get(categoryPath, async (request, reply) => {
    const actor = await resolveActor(request, reply);
    if (!actor) return reply;
    const [enabled, categories] = await Promise.all([
      worshipSongCategoryAccessEnabled(pool!, actor.departmentId), listWorshipSongCategories(pool!, actor),
    ]);
    return { enabled, categories, canManage: !request.headers.authorization && request.activeDepartmentRole === "site_admin" };
  });

  app.put<{ Body: { enabled: boolean } }>(categoryPath + "/settings", {
    schema: { body: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } } } },
  }, async (request, reply) => {
    const { enabled } = request.body;
    const result = await mutate(request, reply, (client, actor) => setWorshipSongCategoryAccessEnabled(client, actor, enabled));
    if (!result) return reply;
    return result === "saved" ? { enabled } : categoryError(reply, result);
  });

  app.get<{ Querystring: { q?: string } }>(categoryPath + "/subjects", {
    schema: { querystring: { type: "object", properties: { q: { type: "string", maxLength: 80 } } } },
  }, async (request, reply) => {
    const actor = await resolveActor(request, reply, true);
    if (!actor) return reply;
    const { rows } = await pool!.query<GrantSubject>(`
      SELECT * FROM (
        SELECT 'member' AS subject,account.id AS "subjectId",COALESCE(NULLIF(account.display_name,''),account.username) AS "displayName"
        FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id AND account.is_enabled
        WHERE membership.department_id=$1 AND NOT account.is_service_user
        UNION ALL
        SELECT 'group' AS subject,group_row.id AS "subjectId",group_row.name AS "displayName"
        FROM church_groups group_row WHERE group_row.department_id=$1 AND COALESCE(to_jsonb(group_row)->>'status','active')='active'
      ) subjects WHERE $2='' OR strpos(lower("displayName"),lower($2))>0
      ORDER BY lower("displayName"),subject,"subjectId" LIMIT 50`, [actor.departmentId, request.query.q?.trim() ?? ""]);
    return { subjects: rows };
  });

  app.post<{ Body: NameBody }>(categoryPath, { schema: { body: nameBody } }, async (request, reply) => {
    const result = await mutate(request, reply, (client, actor) => saveWorshipSongCategory(client, actor, request.body));
    if (!result) return reply;
    if (result.status !== "saved") return categoryError(reply, result.status);
    return reply.code(201).send(result.category);
  });

  app.patch<{ Params: CategoryParams; Body: NameBody }>(categoryPath + "/:categoryId", {
    schema: { params: categoryParams, body: nameBody },
  }, async (request, reply) => {
    const result = await mutate(request, reply, (client, actor) => saveWorshipSongCategory(client, actor,
      { id: request.params.categoryId, name: request.body.name }));
    if (!result) return reply;
    return result.status === "saved" ? result.category : categoryError(reply, result.status);
  });

  app.delete<{ Params: CategoryParams }>(categoryPath + "/:categoryId", { schema: { params: categoryParams } }, async (request, reply) => {
    const result = await mutate(request, reply, (client, actor) => deleteWorshipSongCategory(client, actor, request.params.categoryId));
    if (!result) return reply;
    return result === "deleted" ? reply.code(204).send() : categoryError(reply, result);
  });

  app.get<{ Params: CategoryParams }>(categoryPath + "/:categoryId/grants", { schema: { params: categoryParams } }, async (request, reply) => {
    const actor = await resolveActor(request, reply, true);
    if (!actor) return reply;
    const result = await listWorshipSongCategoryGrants(pool!, actor, request.params.categoryId);
    if (result.status !== "found") return categoryError(reply, result.status);
    if (!result.grants.length) return { grants: [] };
    const { rows } = await pool!.query<GrantSubject>(`
      SELECT 'member' AS subject,account.id AS "subjectId",COALESCE(NULLIF(account.display_name,''),account.username) AS "displayName"
        FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
       WHERE membership.department_id=$1 AND account.id=ANY($2::uuid[])
      UNION ALL
      SELECT 'group' AS subject,id AS "subjectId",name AS "displayName"
        FROM church_groups WHERE department_id=$1 AND id=ANY($3::uuid[])`,
    [actor.departmentId, result.grants.filter(grant => grant.subject === "member").map(grant => grant.subjectId),
      result.grants.filter(grant => grant.subject === "group").map(grant => grant.subjectId)]);
    const names = new Map(rows.map(row => [row.subject + ":" + row.subjectId, row.displayName]));
    return { grants: result.grants.map(grant => ({ ...grant, displayName: names.get(grant.subject + ":" + grant.subjectId) ?? "" })) };
  });

  app.put<{ Params: CategoryParams; Body: GrantBody }>(categoryPath + "/:categoryId/grants", {
    schema: { params: categoryParams, body: grantBody },
  }, async (request, reply) => {
    const result = await mutate(request, reply,
      (client, actor) => setWorshipSongCategoryGrant(client, actor, request.params.categoryId, request.body));
    if (!result) return reply;
    return result === "saved" ? reply.code(204).send() : categoryError(reply, result);
  });
}
