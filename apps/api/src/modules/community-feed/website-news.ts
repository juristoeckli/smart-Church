import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { publicWebsitePostsCte, readPublicWebsiteGroups } from "./website-feed.js";

const base = "/api/modules/community-feed/website-news";
const maxTitle = 120;
const maxGroups = 100;
const maxRevision = 2_147_483_647;
const importInterval = "30 minutes";
const batchSize = 50;
const uuid = { type: "string", format: "uuid" } as const;
const revision = { type: "integer", minimum: 0, maximum: maxRevision } as const;
const settingsFields = {
  expectedRevision: revision,
  title: { type: "string", minLength: 1, maxLength: maxTitle },
  displayLimit: { type: "integer", minimum: 1, maximum: 50 },
  groupIds: { type: "array", maxItems: maxGroups, items: uuid },
  enabled: { type: "boolean" },
} as const;
const administratorRequired = { error: "Site administrator access is required to manage Website News." };
const unavailable = { error: "Website News is temporarily unavailable." };
const moduleDisabled = { error: "Community Feed is disabled for this location." };
const stale = { error: "Website News settings changed. Reload before saving." };
const invalidGroups = { error: "Choose public groups approved by the Website import source." };
const sourceUnavailable = { error: "Enable the Website post import source before importing news." };
const pageDisabled = { error: "Enable Website News before importing posts." };

type Revision = { expectedRevision: number };
type PageSettings = { title: string; displayLimit: number; groupIds: string[]; enabled: boolean };
type SavedSettings = PageSettings & {
  pageId: string; revision: number; lastImportAt: Date | null; nextImportAt: Date | null; importComplete: boolean | null;
};
type WebsiteNewsSettings = Omit<SavedSettings, "pageId"> & { pageId: string | null };
type Source = { publicationId: string; groupIds: string[] };
type AdminAccess = { pool: Pool; departmentId: string; userId: string };
type GroupCount = { id: string; name: string; count: number };
type DueImport = { department_id: string; due_at: string };
type Change = { mode: "settings"; settings: PageSettings } | { mode: "import" };

const columns = `page_id AS "pageId",revision,title,display_limit AS "displayLimit",group_ids AS "groupIds",enabled,
  last_import_at AS "lastImportAt",next_import_at AS "nextImportAt",import_complete AS "importComplete"`;
const emptySettings: WebsiteNewsSettings = {
  pageId: null, revision: 0, title: "Church News", displayLimit: 20, groupIds: [], enabled: false,
  lastImportAt: null, nextImportAt: null, importComplete: null,
};

async function readSettings(client: PoolClient, departmentId: string, lock = false): Promise<WebsiteNewsSettings> {
  const { rows: [settings] } = await client.query<SavedSettings>(
    `SELECT ${columns} FROM community_website_news_settings WHERE department_id=$1${lock ? " FOR UPDATE" : ""}`, [departmentId],
  );
  return settings ?? emptySettings;
}

async function readSource(client: PoolClient, departmentId: string, lock = false): Promise<Source | null> {
  const { rows: [source] } = await client.query<Source>(`
    SELECT publication_id AS "publicationId",group_ids AS "groupIds"
      FROM community_website_post_import_settings
     WHERE department_id=$1 AND token_hash IS NOT NULL${lock ? " FOR SHARE" : ""}`, [departmentId]);
  return source ?? null;
}

async function readGroupCounts(client: PoolClient, departmentId: string, source: Source | null): Promise<GroupCount[]> {
  if (!source || !source.groupIds.length) return [];
  const { rows } = await client.query<GroupCount>(`
    ${await publicWebsitePostsCte(client)}, imported_counts AS (
      SELECT cached.group_id, count(*)::int AS count
        FROM community_website_news_posts cached
        JOIN eligible_posts live ON live.id=cached.post_id AND live."groupId"=cached.group_id
       WHERE cached.department_id=$1 AND cached.publication_id=$3
       GROUP BY cached.group_id
    )
    SELECT eligible.id,eligible.name,COALESCE(imported_counts.count,0) AS count
      FROM visible_groups eligible LEFT JOIN imported_counts ON imported_counts.group_id=eligible.id
     ORDER BY lower(eligible.name),eligible.id`, [departmentId, source.groupIds, source.publicationId]);
  return rows;
}

function settingsResponse(settings: WebsiteNewsSettings, source: Source | null, groups: GroupCount[]) {
  return { ...settings, sourceEnabled: source !== null, groups, postCount: groups.reduce((count, group) => count + group.count, 0) };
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

async function lockImportSource(client: PoolClient, departmentId: string, wait: boolean) {
  // The public import approval and credential changes use the same location lock.
  if (wait) {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-post-import:' || $1::text,0))", [departmentId]);
    return true;
  }
  const { rows: [lock] } = await client.query<{ acquired: boolean }>(
    "SELECT pg_try_advisory_xact_lock(hashtextextended('website-post-import:' || $1::text,0)) AS acquired", [departmentId],
  );
  return lock?.acquired === true;
}

async function refreshWebsiteNews(client: PoolClient, departmentId: string, source: Source) {
  // The native import sees the complete eligible source set in this statement, independently of the public JSON cap.
  const { rows: [settings] } = await client.query<SavedSettings>(`
    ${await publicWebsitePostsCte(client)}, upserted AS (
      INSERT INTO community_website_news_posts AS cached(department_id,publication_id,post_id,group_id,group_name,title,body,published_at)
        SELECT $1,$3,id,"groupId","groupName",title,body,"publishedAt" FROM eligible_posts
      ON CONFLICT (department_id,publication_id,post_id) DO UPDATE SET
        group_id=EXCLUDED.group_id,group_name=EXCLUDED.group_name,title=EXCLUDED.title,body=EXCLUDED.body,published_at=EXCLUDED.published_at
      WHERE (cached.group_id,cached.group_name,cached.title,cached.body,cached.published_at)
        IS DISTINCT FROM (EXCLUDED.group_id,EXCLUDED.group_name,EXCLUDED.title,EXCLUDED.body,EXCLUDED.published_at)
    ), pruned AS (
      DELETE FROM community_website_news_posts cached WHERE cached.department_id=$1
        AND (cached.publication_id<>$3 OR NOT EXISTS (SELECT 1 FROM eligible_posts live WHERE live.id=cached.post_id))
    )
    UPDATE community_website_news_settings SET last_import_at=statement_timestamp(),
      next_import_at=statement_timestamp()+interval '${importInterval}',import_complete=true
     WHERE department_id=$1 RETURNING ${columns}`, [departmentId, source.groupIds, source.publicationId]);
  if (!settings) throw new Error("Website News was removed during import.");
  return settings;
}

function sameSettings(current: WebsiteNewsSettings, desired: PageSettings) {
  return current.title === desired.title && current.displayLimit === desired.displayLimit && current.enabled === desired.enabled
    && current.groupIds.length === desired.groupIds.length && current.groupIds.every((id, index) => id === desired.groupIds[index]);
}

async function saveSettings(client: PoolClient, departmentId: string, current: WebsiteNewsSettings, desired: PageSettings) {
  const args = [departmentId, desired.title, desired.displayLimit, desired.groupIds, desired.enabled];
  const { rows: [settings] } = current.pageId
    ? await client.query<SavedSettings>(`UPDATE community_website_news_settings SET title=$2,display_limit=$3,group_ids=$4,enabled=$5,revision=revision+1,
        next_import_at=CASE WHEN NOT $5 THEN NULL WHEN NOT enabled THEN statement_timestamp() ELSE next_import_at END
        WHERE department_id=$1 AND revision=$6 RETURNING ${columns}`, [...args, current.revision])
    : await client.query<SavedSettings>(`INSERT INTO community_website_news_settings(department_id,title,display_limit,group_ids,enabled,page_id,revision,next_import_at)
        VALUES ($1,$2,$3,$4,$5,$6,1,CASE WHEN $5 THEN statement_timestamp() END)
        ON CONFLICT (department_id) DO NOTHING RETURNING ${columns}`, [...args, randomUUID()]);
  return settings ?? null;
}

export function registerWebsiteNewsSettings(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;

  async function adminScope(request: FastifyRequest, reply: FastifyReply): Promise<AdminAccess | null> {
    reply.header("Cache-Control", "private, no-store");
    if (!activation.isEnabled() || !pool || !isDatabaseReady()) {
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

  async function mutate(request: FastifyRequest, reply: FastifyReply, expectedRevision: number, change: Change) {
    const access = await adminScope(request, reply);
    if (!access || !validateMutation(request, reply)) return reply;
    const { departmentId } = access;
    const client = await access.pool.connect();
    const reject = async (status: number, payload: { error: string }) => {
      await client.query("ROLLBACK");
      return reply.code(status).send(payload);
    };
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        return await reject(423, { error: "This location is read-only." });
      }
      await lockImportSource(client, departmentId, true);
      const authority = await readAuthority(client, access, true);
      if (authority !== 200) return await reject(authority, authority === 403 ? administratorRequired : moduleDisabled);
      await beginWebsiteAudit(client, departmentId, access.userId);
      const current = await readSettings(client, departmentId, true);
      if (current.revision !== expectedRevision) return await reject(409, stale);
      const source = await readSource(client, departmentId, true);
      let saved: WebsiteNewsSettings = current;
      if (change.mode === "import") {
        if (!current.pageId || !current.enabled) return await reject(409, pageDisabled);
        if (!source) return await reject(409, sourceUnavailable);
        saved = await refreshWebsiteNews(client, departmentId, source);
      } else {
        const desired = { ...change.settings, title: change.settings.title.trim(), groupIds: change.settings.groupIds.map(id => id.toLowerCase()) };
        if (!desired.title || [...desired.title].length > maxTitle || desired.title.includes("\0")) {
          return await reject(400, { error: "Enter a title for Website News." });
        }
        if (new Set(desired.groupIds).size !== desired.groupIds.length) {
          return await reject(400, { error: "Choose each public group only once." });
        }
        const added = desired.groupIds.filter(id => !current.groupIds.includes(id));
        if (added.length) {
          const approved = new Set(source?.groupIds ?? []);
          if (added.some(id => !approved.has(id)) || (await readPublicWebsiteGroups(client, departmentId, added)).length !== added.length) {
            return await reject(400, invalidGroups);
          }
        }
        if (!current.pageId || !sameSettings(current, desired)) {
          if (current.revision >= maxRevision) return await reject(409, stale);
          const next = await saveSettings(client, departmentId, current, desired);
          if (!next) return await reject(409, stale);
          saved = next;
        }
      }
      const groups = await readGroupCounts(client, departmentId, source);
      await client.query("COMMIT");
      return settingsResponse(saved, source, groups);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  app.get(base + "/settings", async (request, reply) => {
    const access = await adminScope(request, reply);
    if (!access) return reply;
    const client = await access.pool.connect();
    try {
      await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      const authority = await readAuthority(client, access, false);
      if (authority !== 200) {
        await client.query("COMMIT");
        return reply.code(authority).send(authority === 403 ? administratorRequired : moduleDisabled);
      }
      const settings = await readSettings(client, access.departmentId);
      const source = await readSource(client, access.departmentId);
      const groups = await readGroupCounts(client, access.departmentId, source);
      await client.query("COMMIT");
      return settingsResponse(settings, source, groups);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  });
  app.put<{ Body: Revision & PageSettings }>(base + "/settings", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: Object.keys(settingsFields), properties: settingsFields } },
  }, (request, reply) => {
    const { expectedRevision, ...settings } = request.body;
    return mutate(request, reply, expectedRevision, { mode: "settings", settings });
  });
  app.post<{ Body: Revision }>(base + "/import", {
    config: { realtimeBroadcast: false },
    schema: { body: { type: "object", additionalProperties: false, required: ["expectedRevision"], properties: { expectedRevision: revision } } },
  }, (request, reply) => mutate(request, reply, request.body.expectedRevision, { mode: "import" }));
}

export async function runDueWebsiteNewsImports(
  context: Pick<ModuleServerContext, "pool" | "activation" | "isDatabaseReady" | "lockDepartmentForWrite">,
  onError?: (error: unknown, departmentId: string) => void,
) {
  const { pool, activation, isDatabaseReady } = context;
  if (!pool || !activation.isEnabled() || !isDatabaseReady()) return;
  const cursor: { last?: DueImport } = {};
  while (true) {
    const { rows }: { rows: DueImport[] } = await pool.query<DueImport>(`
      SELECT page.department_id,page.next_import_at::text AS due_at
        FROM community_website_news_settings page
        JOIN community_website_post_import_settings source ON source.department_id=page.department_id AND source.token_hash IS NOT NULL
        JOIN departments site ON site.id=page.department_id AND 'community-feed'=ANY(site.enabled_modules)
       WHERE page.enabled AND page.next_import_at<=now()
         AND ($1::timestamptz IS NULL OR (page.next_import_at,page.department_id)>($1::timestamptz,$2::uuid))
       ORDER BY page.next_import_at,page.department_id LIMIT $3`, [cursor.last?.due_at ?? null, cursor.last?.department_id ?? null, batchSize]);
    for (const candidate of rows) {
      cursor.last = candidate;
      const { department_id: departmentId } = candidate;
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        if (!await context.lockDepartmentForWrite(client, departmentId) || !await lockImportSource(client, departmentId, false)) {
          await client.query("ROLLBACK");
          continue;
        }
        const site = await client.query(`SELECT 1 FROM departments WHERE id=$1 AND 'community-feed'=ANY(enabled_modules) FOR SHARE`, [departmentId]);
        const { rows: [due] } = site.rowCount ? await client.query(
          `SELECT 1 FROM community_website_news_settings WHERE department_id=$1 AND enabled AND next_import_at<=now() FOR UPDATE`, [departmentId],
        ) : { rows: [] };
        const source = due ? await readSource(client, departmentId, true) : null;
        if (source) await refreshWebsiteNews(client, departmentId, source);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        onError?.(error, departmentId);
      } finally {
        client.release();
      }
    }
    if (rows.length < batchSize) return;
  }
}
