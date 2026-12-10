import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { churchToolsPublicGroupProjectionSql, readChurchToolsPublicGroup } from "../churchtools-sync/group-visibility-import.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { effectivePublicationSql } from "./feed-edit-settings.js";
import { readGroupPostCapabilities } from "./group-post-policy.js";

const uuid = { type: "string", format: "uuid" } as const;
const groupParams = { type: "object", required: ["groupId"], properties: { groupId: uuid } } as const;
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const publicBase = "/api/public/community-feed/external/groups";
const groupLimit = 30;
const postLimit = 30;
const unavailable = { error: "This external Community Feed is unavailable." };
const denied = { error: "You cannot manage external subscriptions for this group." };

type Params = { groupId: string };
type PublisherSettings = { enabled: boolean; canEdit: boolean };
type PublisherState = { enabled: boolean; eligible: boolean };
type ExternalGroup = { id: string; departmentId: string; name: string; locationName: string };
type ExternalPost = { id: string; title: string; body: string; publishedAt: Date };

async function publisherState(client: PoolClient, departmentId: string, groupId: string): Promise<PublisherState | null> {
  const { rows: [row] } = await client.query<{ enabled: boolean; activePublic: boolean; localOverride: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM community_feed_external_sources source
                   WHERE source.group_id=grp.id AND source.department_id=grp.department_id) AS enabled,
           (grp.status='active' AND grp.visibility='public'
             AND smart_church_group_visible(grp.id,grp.department_id,NULL)) AS "activePublic",
           grp.visibility_local_override AS "localOverride"
      FROM church_groups grp JOIN departments location ON location.id=grp.department_id
     WHERE grp.id=$1 AND grp.department_id=$2 AND 'community-feed'=ANY(location.enabled_modules)
  `, [groupId, departmentId]);
  if (!row) return null;
  const eligible = row.activePublic && (row.localOverride || Boolean(await readChurchToolsPublicGroup(client, departmentId, groupId)));
  return { enabled: row.enabled, eligible };
}

async function findExternalGroups(client: PoolClient, groupId: string | null, search = "") {
  const sourceProof = await churchToolsPublicGroupProjectionSql(client);
  const { rows } = await client.query<ExternalGroup>(`
    WITH candidates AS MATERIALIZED (
      SELECT grp.id,grp.department_id AS "departmentId",location.name AS "locationName",
             grp.visibility_local_override AS "localOverride",
             CASE WHEN grp.visibility_local_override THEN grp.name END AS "localName"
        FROM community_feed_external_sources source
        JOIN church_groups grp ON grp.department_id=source.department_id AND grp.id=source.group_id
        JOIN departments location ON location.id=grp.department_id
       WHERE ($1::uuid IS NULL OR grp.id=$1)
         AND grp.status='active' AND grp.visibility='public' AND 'community-feed'=ANY(location.enabled_modules)
    ), verified_sources AS MATERIALIZED (
      SELECT verified.group_id,verified.department_id,verified.name
        FROM (${sourceProof}) verified JOIN candidates candidate
          ON candidate.id=verified.group_id AND candidate."departmentId"=verified.department_id AND NOT candidate."localOverride"
    ), eligible AS MATERIALIZED (
      SELECT candidate.id,candidate."departmentId",candidate."locationName",COALESCE(candidate."localName",verified.name) AS name
        FROM candidates candidate LEFT JOIN verified_sources verified
          ON verified.group_id=candidate.id AND verified.department_id=candidate."departmentId"
       WHERE candidate."localName" IS NOT NULL OR verified.name IS NOT NULL
    )
    SELECT id,"departmentId",name,"locationName" FROM eligible
     WHERE smart_church_group_visible(id,"departmentId",NULL)
       AND ($2='' OR strpos(lower(name),lower($2))>0 OR strpos(lower("locationName"),lower($2))>0)
     ORDER BY lower(name),lower("locationName"),id LIMIT $3
  `, [groupId, search, groupLimit]);
  return rows;
}

function exposeGroup({ id, name, locationName }: ExternalGroup) {
  return { id, name, locationName };
}

async function readExternalPosts(client: PoolClient, group: ExternalGroup) {
  const published = effectivePublicationSql("post");
  const { rows } = await client.query<ExternalPost>(`
    SELECT post.id,post.title,post.body,${published} AS "publishedAt" FROM community_posts post
     WHERE post.department_id=$1 AND post.group_id=$2 AND post.visibility='group'
       AND post.expired_at IS NULL AND (post.expires_at IS NULL OR post.expires_at>now())
       AND ${published}<=now()
     ORDER BY ${published} DESC,post.id DESC LIMIT $3
  `, [group.departmentId, group.id, postLimit]);
  return rows.map(({ id, title, body, publishedAt }) => ({ id, title, body, publishedAt: publishedAt.toISOString() }));
}

async function readSnapshot<T>(pool: Pool, work: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function registerExternalFeedSource(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation, realtime } = context;
  const localPath = "/api/modules/community-feed/groups/:groupId/external-subscriptions";

  async function publisherScope(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !activation.isEnabled() || !isDatabaseReady()) {
      reply.code(503).send(unavailable);
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const actor = request.authenticatedUser?.id;
    if (!actor) {
      reply.code(403).send(denied);
      return null;
    }
    return { pool, departmentId, actor };
  }

  app.get<{ Params: Params }>(localPath, { schema: { params: groupParams } }, async (request, reply) => {
    const scope = await publisherScope(request, reply);
    if (!scope) return reply;
    const { departmentId, actor } = scope;
    const groupId = request.params.groupId.toLowerCase();
    const result = await readSnapshot(scope.pool, async client => {
      const capability = (await readGroupPostCapabilities(client, departmentId, actor, [groupId])).get(groupId);
      if (!capability) return { status: 404, error: unavailable } as const;
      const groupManager = request.activeDepartmentRole === "site_admin" || request.activeDepartmentPermissions?.includes("groups_manage");
      if (!capability.canManagePostPolicy && !groupManager) return { status: 403, error: denied } as const;
      const state = await publisherState(client, departmentId, groupId);
      if (!state) return { status: 404, error: unavailable } as const;
      const settings: PublisherSettings = { enabled: state.enabled, canEdit: capability.canManagePostPolicy && (state.eligible || state.enabled) };
      return { status: 200, settings } as const;
    });
    return result.status === 200 ? result.settings : reply.code(result.status).send(result.error);
  });

  app.put<{ Params: Params; Body: { enabled: boolean } }>(localPath, {
    config: { realtimeBroadcast: false },
    schema: { params: groupParams, body: {
      type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } },
    } },
  }, async (request, reply) => {
    const scope = await publisherScope(request, reply);
    if (!scope || !validateMutation(request, reply)) return reply;
    const { departmentId, actor } = scope;
    const groupId = request.params.groupId.toLowerCase();
    const { enabled } = request.body;
    const client = await scope.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const capability = (await readGroupPostCapabilities(client, departmentId, actor, [groupId], true)).get(groupId);
      if (!capability || !capability.canManagePostPolicy) {
        await client.query("ROLLBACK");
        return capability ? reply.code(403).send(denied) : reply.code(404).send(unavailable);
      }
      const state = await publisherState(client, departmentId, groupId);
      if (!state || (enabled && !state.eligible)) {
        await client.query("ROLLBACK");
        if (!state) return reply.code(404).send(unavailable);
        return reply.code(409).send({ error: "Make this active group public before allowing external subscriptions." });
      }
      const saved = enabled
        ? await client.query("INSERT INTO community_feed_external_sources(department_id,group_id) VALUES($1,$2) ON CONFLICT DO NOTHING", [departmentId, groupId])
        : await client.query("DELETE FROM community_feed_external_sources WHERE department_id=$1 AND group_id=$2", [departmentId, groupId]);
      await client.query("COMMIT");
      if (saved.rowCount) realtime.publish("module:community-feed:changed", departmentId, { action: "group-external-subscriptions" });
      const settings: PublisherSettings = { enabled, canEdit: state.eligible || enabled };
      return settings;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  });

  function publicScope(reply: FastifyReply) {
    reply.header("Access-Control-Allow-Origin", "*")
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Robots-Tag", "noindex, nofollow");
    return pool && activation.isEnabled() && isDatabaseReady() ? pool : null;
  }

  app.get<{ Querystring: { groupId?: unknown; q?: unknown } }>(publicBase, async (request, reply) => {
    const publicPool = publicScope(reply);
    if (!publicPool) return reply.code(404).send(unavailable);
    const { groupId, q } = request.query;
    if (groupId !== undefined && (typeof groupId !== "string" || !uuidPattern.test(groupId))) return reply.code(404).send(unavailable);
    if (q !== undefined && (typeof q !== "string" || q.length > 100 || q.includes("\0"))) {
      return reply.code(400).send({ error: "Enter a search of up to 100 characters." });
    }
    const sourceId = typeof groupId === "string" ? groupId.toLowerCase() : null;
    const search = sourceId ? "" : q?.trim() ?? "";
    try {
      const groups = await readSnapshot(publicPool, client => findExternalGroups(client, sourceId, search));
      if (sourceId && !groups.length) return reply.code(404).send(unavailable);
      return { groups: groups.map(exposeGroup) };
    } catch (error) {
      request.log.error({ err: error }, "Could not read public external Community Feed groups.");
      return reply.code(404).send(unavailable);
    }
  });

  app.get<{ Params: Params }>(publicBase + "/:groupId/posts", async (request, reply) => {
    const publicPool = publicScope(reply);
    const { groupId } = request.params;
    if (!publicPool || !uuidPattern.test(groupId)) return reply.code(404).send(unavailable);
    try {
      const result = await readSnapshot(publicPool, async client => {
        const [group] = await findExternalGroups(client, groupId.toLowerCase());
        if (!group) return null;
        return { group: exposeGroup(group), posts: await readExternalPosts(client, group) };
      });
      return result ?? reply.code(404).send(unavailable);
    } catch (error) {
      request.log.error({ err: error }, "Could not read public external Community Feed posts.");
      return reply.code(404).send(unavailable);
    }
  });
}
