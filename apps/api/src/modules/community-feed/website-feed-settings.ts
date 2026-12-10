import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";

export const feedWebsiteEmbedVersion = 19;
export const websiteFeedLimits = { label: 120, groups: 100, posts: 50 } as const;

const base = "/api/modules/community-feed/website-feeds";
const uuid = { type: "string", format: "uuid" } as const;
const idParams = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const locationPolicy = "grp.status='active' AND grp.visibility='public'";
const managerRequired = { error: "Site administrator access is required to manage website feeds." };
const notFound = { error: "Website feed not found." };
const stale = { error: "Website feed settings changed. Reload them before saving." };
const invalidGroups = { error: "Choose active public groups from this location." };

const settingsFields = {
  label: { type: "string", minLength: 1, maxLength: websiteFeedLimits.label },
  groupIds: { type: "array", maxItems: websiteFeedLimits.groups, items: uuid },
  maxPosts: { type: "integer", minimum: 1, maximum: websiteFeedLimits.posts },
} as const;
const versionField = { expectedUpdatedAt: { type: "string", format: "date-time" } } as const;
const versionBody = { type: "object", additionalProperties: false, required: ["expectedUpdatedAt"], properties: versionField } as const;
const columns = `id,label,group_ids AS "groupIds",max_posts AS "maxPosts",is_enabled AS "isEnabled",
  to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "createdAt",
  to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"`;

type FeedSettings = { label: string; groupIds: string[]; maxPosts: number };
type Feed = FeedSettings & { id: string; isEnabled: boolean; createdAt: string; updatedAt: string };
type Params = { id: string };
type Revision = { expectedUpdatedAt: string };

export function isWebsiteFeedLabel(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= websiteFeedLimits.label * 2
    && [...value].length <= websiteFeedLimits.label && value === value.trim() && !value.includes("\0");
}

function issueLink() {
  const token = randomBytes(32).toString("hex");
  return {
    tokenHash: createHash("sha256").update(token).digest("hex"),
    embedUrl: "/api/public/community-feed/embed/" + token,
  };
}

function normalizeSettings(input: FeedSettings): FeedSettings {
  return {
    label: input.label.trim(),
    groupIds: [...new Set(input.groupIds.map(id => id.toLowerCase()))].sort(),
    maxPosts: input.maxPosts,
  };
}

async function validGroupIds(client: PoolClient, departmentId: string, groupIds: string[]) {
  if (!groupIds.length) return true;
  const matching = await client.query(
    `SELECT grp.id FROM church_groups grp WHERE grp.department_id=$1 AND grp.id=ANY($2::uuid[]) AND ${locationPolicy}
      ORDER BY grp.id FOR SHARE`, [departmentId, groupIds],
  );
  return matching.rowCount === groupIds.length;
}

export function registerWebsiteFeedSettings(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function location(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !isDatabaseReady()) {
      reply.code(503).send({ error: "Website feeds are unavailable." });
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    if (request.activeDepartmentRole !== "site_admin" || request.authenticatedUser?.isServiceUser) {
      reply.code(403).send(managerRequired);
      return null;
    }
    return departmentId;
  }

  async function mutate<T>(request: FastifyRequest, reply: FastifyReply,
    update: (client: PoolClient, departmentId: string) => Promise<T>) {
    const departmentId = await location(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const manager = await client.query(
        `SELECT 1 FROM department_memberships membership JOIN app_users account ON account.id=membership.user_id
          WHERE membership.department_id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
            AND account.is_enabled AND NOT account.is_service_user
            AND NOT (account.must_change_password AND account.can_change_password)
          FOR SHARE OF membership,account`, [departmentId, request.authenticatedUser?.id],
      );
      if (!manager.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send(managerRequired);
      }
      const result = await update(client, departmentId);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async function checkRevision(client: PoolClient, departmentId: string, id: string, revision: string, reply: FastifyReply) {
    const { rows: [row] } = await client.query<{ current: boolean; groupIds: string[] }>(
      "SELECT updated_at=$3::timestamptz AS current,group_ids AS \"groupIds\" FROM community_website_feeds WHERE department_id=$1 AND id=$2 FOR UPDATE",
      [departmentId, id, revision],
    );
    if (!row) { reply.code(404); return notFound; }
    if (!row.current) { reply.code(409); return stale; }
    return { groupIds: row.groupIds };
  }

  app.get(base, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const [feeds, candidates] = await Promise.all([
      pool!.query<Feed>(`SELECT ${columns} FROM community_website_feeds WHERE department_id=$1 ORDER BY lower(label),id`, [departmentId]),
      pool!.query<{ id: string; name: string }>(
        `SELECT grp.id,grp.name FROM church_groups grp
          WHERE grp.department_id=$1 AND ${locationPolicy} ORDER BY lower(grp.name),grp.id`, [departmentId],
      ),
    ]);
    return { feeds: feeds.rows, groups: candidates.rows };
  });

  app.post<{ Body: FeedSettings }>(base, {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: Object.keys(settingsFields), properties: settingsFields } },
  }, (request, reply) => mutate(request, reply, async (client, departmentId) => {
    const settings = normalizeSettings(request.body);
    if (!isWebsiteFeedLabel(settings.label)) { reply.code(400); return { error: "Enter a name for the website feed." }; }
    if (!await validGroupIds(client, departmentId, settings.groupIds)) { reply.code(400); return invalidGroups; }
    const { tokenHash, embedUrl } = issueLink();
    const { rows: [feed] } = await client.query<Feed>(
      `INSERT INTO community_website_feeds(id,department_id,label,group_ids,max_posts,token_hash)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING ${columns}`,
      [randomUUID(), departmentId, settings.label, settings.groupIds, settings.maxPosts, tokenHash],
    );
    reply.code(201);
    return { feed, embedUrl };
  }));

  app.put<{ Params: Params; Body: FeedSettings & Revision }>(base + "/:id", {
    config: { realtimeBroadcast: false },
    schema: { params: idParams, body: { type: "object", additionalProperties: false,
      required: [...Object.keys(settingsFields), "expectedUpdatedAt"], properties: { ...settingsFields, ...versionField } } },
  }, (request, reply) => mutate(request, reply, async (client, departmentId) => {
    const { id } = request.params;
    const current = await checkRevision(client, departmentId, id, request.body.expectedUpdatedAt, reply);
    if ("error" in current) return current;
    const settings = normalizeSettings(request.body);
    if (!isWebsiteFeedLabel(settings.label)) { reply.code(400); return { error: "Enter a name for the website feed." }; }
    const addedGroupIds = settings.groupIds.filter(groupId => !current.groupIds.includes(groupId));
    if (!await validGroupIds(client, departmentId, addedGroupIds)) { reply.code(400); return invalidGroups; }
    const { rows: [feed] } = await client.query<Feed>(
      `UPDATE community_website_feeds SET label=$3,group_ids=$4,max_posts=$5,
         updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
       WHERE department_id=$1 AND id=$2 RETURNING ${columns}`,
      [departmentId, id, settings.label, settings.groupIds, settings.maxPosts],
    );
    return { feed };
  }));

  app.post<{ Params: Params; Body: Revision }>(base + "/:id/rotate", {
    config: { realtimeBroadcast: false },
    schema: { params: idParams, body: versionBody },
  }, (request, reply) => mutate(request, reply, async (client, departmentId) => {
    const { id } = request.params;
    const current = await checkRevision(client, departmentId, id, request.body.expectedUpdatedAt, reply);
    if ("error" in current) return current;
    const { tokenHash, embedUrl } = issueLink();
    const { rows: [feed] } = await client.query<Feed>(
      `UPDATE community_website_feeds SET token_hash=$3,is_enabled=true,
         updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
       WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, id, tokenHash],
    );
    return { feed, embedUrl };
  }));

  app.post<{ Params: Params; Body: Revision }>(base + "/:id/revoke", {
    config: { realtimeBroadcast: false },
    schema: { params: idParams, body: versionBody },
  }, (request, reply) => mutate(request, reply, async (client, departmentId) => {
    const { id } = request.params;
    const current = await checkRevision(client, departmentId, id, request.body.expectedUpdatedAt, reply);
    if ("error" in current) return current;
    const { rows: [feed] } = await client.query<Feed>(
      `UPDATE community_website_feeds SET is_enabled=false,
         updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
       WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, id],
    );
    return { feed };
  }));
}
