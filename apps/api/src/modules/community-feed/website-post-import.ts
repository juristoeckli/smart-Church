import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { readPublicWebsiteGroups, readPublicWebsitePosts } from "./website-feed.js";

const settingsPath = "/api/modules/community-feed/website-import/settings";
const credentialPath = "/api/modules/community-feed/website-import/credential";
const previewPath = "/api/modules/community-feed/website-import/preview";
const publicPath = "/api/public/community-feed/website-import";
const maxPosts = 500;
const maxGroups = 100;
const maxRevision = 2_147_483_647;
const administratorRequired = { error: "Site administrator access is required to manage website post imports." };
const moduleDisabled = { error: "Community Feed is disabled for this location." };
const unavailable = { error: "Website post import is temporarily unavailable." };
const notFound = { error: "Website post import is unavailable." };
const stale = { error: "Website post import settings changed. Reload before saving." };
const invalidGroups = { error: "Choose active public groups from this location." };

const uuid = { type: "string", format: "uuid" } as const;
const revision = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const credentialBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revision },
} as const;
const settingsBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision", "groupIds"],
  properties: { expectedRevision: revision, groupIds: { type: "array", maxItems: maxGroups, items: uuid } },
} as const;
const snapshotProperties = {
  schemaVersion: { type: "integer", const: 1 },
  revision,
  complete: { type: "boolean" },
  posts: { type: "array", maxItems: maxPosts, items: {
    type: "object", additionalProperties: false, required: ["id", "groupId", "title", "body", "publishedAt", "groupName"],
    properties: {
      id: uuid, groupId: uuid, title: { type: "string" }, body: { type: "string" },
      publishedAt: { type: "string", format: "date-time" }, groupName: { type: "string" },
    },
  } },
} as const;
const snapshotRequired = ["schemaVersion", "publicationId", "revision", "complete", "posts"] as const;
const errorResponse = {
  type: "object", additionalProperties: false, required: ["error"], properties: { error: { type: "string" } },
} as const;

type Revision = { expectedRevision: number };
type Change = { mode: "approve"; groupIds: string[] } | { mode: "rotate" | "revoke" };
type SavedSettings = { publicationId: string; revision: number; groupIds: string[]; enabled: boolean };
type PublicSettings = { publicationId: string | null; revision: number; groupIds: string[]; enabled: boolean };
type AdminAccess = { pool: Pool; departmentId: string; userId: string };
type Db = Pick<PoolClient, "query">;

const columns = `publication_id AS "publicationId",revision,group_ids AS "groupIds",token_hash IS NOT NULL AS enabled`;
const emptySettings: PublicSettings = { publicationId: null, revision: 0, groupIds: [], enabled: false };

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

async function readSettings(db: Db, departmentId: string): Promise<PublicSettings> {
  const { rows: [settings] } = await db.query<SavedSettings>(
    `SELECT ${columns} FROM community_website_post_import_settings WHERE department_id=$1`, [departmentId],
  );
  return settings ?? emptySettings;
}

async function readAuthority(client: PoolClient, { departmentId, userId }: AdminAccess, write: boolean) {
  const { rows: [row] } = await client.query<{ module_enabled: boolean }>(`
    SELECT 'community-feed'=ANY(site.enabled_modules) AS module_enabled
      FROM departments site
      JOIN department_memberships membership ON membership.department_id=site.id
      JOIN app_users account ON account.id=membership.user_id
     WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,membership,account" : ""}`, [departmentId, userId]);
  if (!row) return 403;
  return row.module_enabled ? 200 : 404;
}

async function readSnapshot<T>(pool: Pool, read: (client: PoolClient) => Promise<T>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const result = await read(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function importSnapshot(client: PoolClient, departmentId: string, settings: PublicSettings) {
  const selected = settings.groupIds.length ? await readPublicWebsitePosts(client, departmentId, settings.groupIds, maxPosts + 1) : [];
  return {
    schemaVersion: 1, publicationId: settings.publicationId, revision: settings.revision, complete: selected.length <= maxPosts,
    posts: selected.slice(0, maxPosts).map(({ id, groupId, title, body, publishedAt, groupName }) => ({
      id, groupId, title, body, publishedAt: publishedAt.toISOString(), groupName,
    })),
  };
}

export function registerWebsitePostImport(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function adminScope(request: FastifyRequest, reply: FastifyReply): Promise<AdminAccess | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled()) {
      reply.code(404).send(moduleDisabled);
      return null;
    }
    if (!pool || !isDatabaseReady()) {
      reply.code(503).send(unavailable);
      return null;
    }
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") {
      reply.code(403).send(administratorRequired);
      return null;
    }
    return { pool, departmentId, userId: user.id };
  }

  async function adminRead<T>(request: FastifyRequest, reply: FastifyReply,
    read: (client: PoolClient, access: AdminAccess) => Promise<T>) {
    const access = await adminScope(request, reply);
    if (!access) return reply;
    return readSnapshot(access.pool, async client => {
      const authority = await readAuthority(client, access, false);
      if (authority !== 200) return reply.code(authority).send(authority === 403 ? administratorRequired : moduleDisabled);
      return read(client, access);
    });
  }

  async function mutate(request: FastifyRequest, reply: FastifyReply, expectedRevision: number, change: Change) {
    const access = await adminScope(request, reply);
    if (!access || !validateMutation(request, reply)) return reply;
    const { departmentId } = access;
    const client = await access.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      // The configuration row does not exist until the first successful mutation.
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-post-import:' || $1::text,0))", [departmentId]);
      const authority = await readAuthority(client, access, true);
      if (authority !== 200) {
        await client.query("ROLLBACK");
        return reply.code(authority).send(authority === 403 ? administratorRequired : moduleDisabled);
      }
      await beginWebsiteAudit(client, departmentId, access.userId);
      const current = await readSettings(client, departmentId);
      if (current.revision !== expectedRevision) {
        await client.query("ROLLBACK");
        return reply.code(409).send(stale);
      }
      const groupIds = change.mode === "approve" ? change.groupIds.map(id => id.toLowerCase()) : current.groupIds;
      const groups = await readPublicWebsiteGroups(client, departmentId, null);
      if (change.mode === "approve") {
        if (new Set(groupIds).size !== groupIds.length) {
          await client.query("ROLLBACK");
          return reply.code(400).send({ error: "Choose each public group only once." });
        }
        const allowed = new Set([...current.groupIds, ...groups.map(group => group.id)]);
        if (groupIds.some(id => !allowed.has(id))) {
          await client.query("ROLLBACK");
          return reply.code(400).send(invalidGroups);
        }
      }
      const approvalsChanged = groupIds.length !== current.groupIds.length || groupIds.some((id, index) => id !== current.groupIds[index]);
      const changed = change.mode === "rotate" || (change.mode === "revoke" && current.enabled)
        || (change.mode === "approve" && (current.publicationId === null || approvalsChanged));
      if (!changed) {
        await client.query("COMMIT");
        return { ...current, groups };
      }
      if (current.revision >= maxRevision) {
        await client.query("ROLLBACK");
        return reply.code(409).send(stale);
      }

      const token = change.mode === "rotate" ? randomBytes(32).toString("hex") : null;
      const tokenHash = token ? hashToken(token) : null;
      const { rows: [settings] } = current.publicationId
        ? await client.query<SavedSettings>(`
          UPDATE community_website_post_import_settings SET revision=revision+1,group_ids=$2,
            token_hash=CASE WHEN $3::boolean THEN $4::text ELSE token_hash END
           WHERE department_id=$1 AND revision=$5
          RETURNING ${columns}`, [departmentId, groupIds, change.mode !== "approve", tokenHash, expectedRevision])
        : await client.query<SavedSettings>(`
          INSERT INTO community_website_post_import_settings (department_id,publication_id,revision,group_ids,token_hash)
          VALUES ($1,$2,1,$3,$4) ON CONFLICT(department_id) DO NOTHING
          RETURNING ${columns}`, [departmentId, randomUUID(), groupIds, tokenHash]);
      if (!settings) {
        await client.query("ROLLBACK");
        return reply.code(409).send(stale);
      }
      await client.query("COMMIT");
      return { ...settings, groups, ...(token ? { token } : {}) };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  app.get(settingsPath, (request, reply) => adminRead(request, reply, async (client, { departmentId }) => ({
    ...await readSettings(client, departmentId), groups: await readPublicWebsiteGroups(client, departmentId, null),
  })));
  app.put<{ Body: Revision & { groupIds: string[] } }>(settingsPath, {
    config: { realtimeBroadcast: false }, schema: { body: settingsBody },
  }, (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "approve", groupIds: request.body.groupIds }));

  app.post<{ Body: Revision }>(credentialPath, { config: { realtimeBroadcast: false }, schema: { body: credentialBody } },
    (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "rotate" }));
  app.delete<{ Body: Revision }>(credentialPath, { config: { realtimeBroadcast: false }, schema: { body: credentialBody } },
    (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "revoke" }));

  app.get(previewPath, {
    schema: { response: { 200: {
      type: "object", additionalProperties: false, required: snapshotRequired,
      properties: { ...snapshotProperties, publicationId: { type: ["string", "null"], format: "uuid" } },
    } } },
  }, (request, reply) => adminRead(request, reply, async (client, { departmentId }) =>
    importSnapshot(client, departmentId, await readSettings(client, departmentId))));

  app.get(publicPath, {
    schema: { response: {
      200: { type: "object", additionalProperties: false, required: snapshotRequired, properties: { ...snapshotProperties, publicationId: uuid } },
      404: errorResponse,
      503: errorResponse,
    } },
  }, async (request, reply) => {
    reply.type("application/json").header("Cache-Control", "private, no-store")
      .header("Referrer-Policy", "no-referrer").header("X-Robots-Tag", "noindex, nofollow")
      .header("X-Content-Type-Options", "nosniff");
    const authorization = request.headers.authorization;
    const token = typeof authorization === "string" ? /^Bearer ([0-9a-f]{64})$/.exec(authorization)?.[1] : undefined;
    if (!token || !activation.isEnabled()) return reply.code(404).send(notFound);
    if (!pool || !isDatabaseReady()) return reply.code(503).send(unavailable);
    try {
      const snapshot = await readSnapshot(pool, async client => {
        const { rows: [settings] } = await client.query<SavedSettings & { departmentId: string }>(`
          SELECT ${columns},source.department_id AS "departmentId"
            FROM community_website_post_import_settings source JOIN departments site ON site.id=source.department_id
           WHERE source.token_hash=$1 AND 'community-feed'=ANY(site.enabled_modules)`, [hashToken(token)]);
        return settings ? importSnapshot(client, settings.departmentId, settings) : null;
      });
      return snapshot ?? reply.code(404).send(notFound);
    } catch (error) {
      request.log.error({ err: error }, "Could not read website post import.");
      return reply.code(503).send(unavailable);
    }
  });
}
