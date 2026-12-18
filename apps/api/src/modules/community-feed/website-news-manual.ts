import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { publicHttpsUrl } from "../church-calendar/website-calendar-occurrences.js";
import { listWebsiteNewsImageItems, websiteNewsImageScope } from "./website-news-public.js";
import { readWebsiteContentImageInfo, saveWebsiteContentImage, removeWebsiteContentImage, readWebsiteContentImageBytes } from "../../website-content-image.js";

const base = "/api/modules/community-feed/website-news/manual-articles";
const table = "community_website_news_manual_articles";
const pageSize = 50;
const maxRevision = 2_147_483_647;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const utcTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/;
const controls = /\p{Cc}/u;
const multilineControls = /[^\P{Cc}\t\n]/u;
const denied = { error: "Site administrator access is required to manage standalone Website News." };
const unavailable = { error: "Standalone Website News is temporarily unavailable." };
const disabled = { error: "Community Feed is disabled for this location." };
const missing = { error: "Standalone Website News article was not found." };
const stale = { error: "This Website News article changed. Reload before saving." };
const invalid = { error: "Enter valid Website News article details." };
const invalidSchedule = { error: "Enter valid UTC publication times with the end after the start." };
const invalidTags = { error: "Choose Website News topics from this location." };

type ArticleInput = { title: string; summary: string; body: string; url: string | null; tagIds: string[] };
type Article = ArticleInput & { id: string; revision: number; publishAt: Date | null; unpublishAt: Date | null };
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type Target = { Params: { id: string } };
type Schedule = { publishAt?: Date | null; unpublishAt?: Date | null };

const columns = 'id,revision,title,summary,body,url,tag_ids AS "tagIds",publish_at AS "publishAt",unpublish_at AS "unpublishAt"';

/** Append to a WITH query with $1 equal to the live public page's location. */
export const websiteManualNewsCte = `manual_website_news_articles AS (
  SELECT article.id,article.title,article.summary,article.body,article.url,article.publish_at AS published_at,article.tag_ids
    FROM ${table} article
    JOIN community_website_news_settings settings ON settings.department_id=article.department_id AND settings.enabled
    JOIN departments site ON site.id=settings.department_id AND 'community-feed'=ANY(site.enabled_modules)
   WHERE article.department_id=$1 AND article.publish_at<=transaction_timestamp()
     AND (article.unpublish_at IS NULL OR article.unpublish_at>transaction_timestamp())
), manual_website_news_topics AS (
  SELECT article.id AS article_id,topic.slug,COALESCE(topic.label,topic.name) AS name,topic.sort_order
    FROM manual_website_news_articles article
    JOIN community_website_news_tags topic ON topic.department_id=$1 AND topic.id=ANY(article.tag_ids) AND topic.visible
)`;

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function fields(value: unknown, required: string[], optional: string[] = []): value is Record<string, unknown> {
  return record(value) && required.every(key => Object.hasOwn(value, key))
    && Object.keys(value).every(key => required.includes(key) || optional.includes(key));
}

function validRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= maxRevision;
}

function normalizedText(value: unknown, length: number, multiline = false) {
  if (typeof value !== "string") return null;
  const clean = (multiline ? value.replace(/\r\n?/g, "\n") : value).trim();
  return [...clean].length <= length && !(multiline ? multilineControls : controls).test(clean) ? clean : null;
}

function normalizeInput(value: unknown, update: boolean): ArticleInput | null {
  const required = ["title", "summary", "body", "url", "tagIds", ...(update ? ["expectedRevision"] : [])];
  if (!fields(value, required)) return null;
  const title = normalizedText(value.title, 160);
  const summary = normalizedText(value.summary, 1000, true);
  const body = normalizedText(value.body, 8000, true);
  if (!title || summary === null || body === null || (typeof value.url !== "string" && value.url !== null)) return null;
  const rawLink = value.url?.trim();
  const url = rawLink && rawLink.length <= 2000 ? publicHttpsUrl(rawLink) : null;
  if (rawLink && (!url || url.length > 2000)) return null;
  if (!Array.isArray(value.tagIds) || value.tagIds.length > 100 || !value.tagIds.every(id => typeof id === "string" && uuid.test(id))) return null;
  const tagIds = value.tagIds.map((id: string) => id.toLowerCase()).sort();
  if (new Set(tagIds).size !== tagIds.length) return null;
  return { title, summary, body, url, tagIds };
}

function parseUtc(value: unknown) {
  if (value === null || value === undefined) return value;
  if (typeof value !== "string" || !utcTime.test(value) || value.startsWith("0000-")) return false;
  const expected = value.length === 20 ? value.slice(0, 19) + ".000Z" : value;
  const parsed = new Date(expected);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === expected ? parsed : false;
}

function parseSchedule(body: Record<string, unknown>): Schedule | null {
  const publishAt = parseUtc(body.publishAt), unpublishAt = parseUtc(body.unpublishAt);
  return publishAt === false || unpublishAt === false ? null : { publishAt, unpublishAt };
}

async function authority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
  const { rows: [row] } = await client.query<{ active: boolean }>(`
    SELECT 'community-feed'=ANY(site.enabled_modules) AS active
      FROM departments site
      JOIN department_memberships member ON member.department_id=site.id
      JOIN app_users account ON account.id=member.user_id
     WHERE site.id=$1 AND member.user_id=$2 AND member.role='site_admin'
       AND account.is_enabled AND NOT account.is_service_user
       AND NOT (account.must_change_password AND account.can_change_password)
     ${write ? "FOR SHARE OF site,member,account" : ""}`, [departmentId, userId]);
  if (!row) return result(denied, 403);
  return row.active ? null : result(disabled, 404);
}

async function currentTags(client: PoolClient, departmentId: string, tagIds: string[]) {
  if (!tagIds.length) return [];
  const { rows } = await client.query<{ id: string }>(`
    SELECT id FROM community_website_news_tags WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id`,
  [departmentId, tagIds]);
  return rows.map(row => row.id);
}

async function validTags(client: PoolClient, departmentId: string, desired: ArticleInput, previous?: Article) {
  const existing = new Set(previous?.tagIds);
  const additions = desired.tagIds.filter(id => !existing.has(id));
  return (await currentTags(client, departmentId, additions)).length === additions.length;
}

function values(article: ArticleInput) {
  return [article.title, article.summary, article.body, article.url, article.tagIds] as const;
}

async function insertDraft(client: PoolClient, departmentId: string, input: ArticleInput) {
  await client.query(`
    INSERT INTO community_website_news_settings(department_id,page_id,revision,title,display_limit,group_ids,enabled)
    VALUES ($1,$2,1,'Church News',20,'{}',false) ON CONFLICT (department_id) DO NOTHING`, [departmentId, randomUUID()]);
  const { rows: [draft] } = await client.query<Article>(`
    INSERT INTO ${table}(department_id,id,revision,title,summary,body,url,tag_ids)
    VALUES ($1,$2,1,$3,$4,$5,$6,$7) RETURNING ${columns}`, [departmentId, randomUUID(), ...values(input)]);
  return result(draft, 201);
}

async function save(client: PoolClient, departmentId: string, previous: Article, input: ArticleInput) {
  if (!await validTags(client, departmentId, input, previous)) return result(invalidTags, 400);
  if (JSON.stringify(values(previous)) === JSON.stringify(values(input))) return result(previous);
  if (previous.revision >= maxRevision) return result(stale, 409);
  const { rows: [article] } = await client.query<Article>(`
    UPDATE ${table} SET title=$3,summary=$4,body=$5,url=$6,tag_ids=$7,
      publish_at=NULL,unpublish_at=NULL,revision=revision+1
    WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, previous.id, ...values(input)]);
  return result(article);
}

async function writeSchedule(client: PoolClient, departmentId: string, previous: Article, schedule: Schedule | null) {
  let publishAt: Date | null = null, unpublishAt: Date | null = null;
  if (schedule) {
    const { rows: [clock] } = await client.query<{ now: Date }>("SELECT statement_timestamp() AS now");
    const now = clock!.now;
    const active = previous.publishAt !== null && previous.publishAt <= now && (previous.unpublishAt === null || previous.unpublishAt > now);
    // Reapplying immediate publication to an active article preserves its original sorting time.
    publishAt = schedule.publishAt ?? (active ? previous.publishAt! : now);
    unpublishAt = schedule.unpublishAt ?? null;
    if (unpublishAt !== null && unpublishAt <= publishAt) return result(invalidSchedule, 400);
  }
  if (publishAt?.getTime() === previous.publishAt?.getTime() && unpublishAt?.getTime() === previous.unpublishAt?.getTime()) {
    return result(previous);
  }
  if (previous.revision >= maxRevision) return result(stale, 409);
  const { rows: [article] } = await client.query<Article>(`
    UPDATE ${table} SET publish_at=$3,unpublish_at=$4,revision=revision+1
     WHERE department_id=$1 AND id=$2 RETURNING ${columns}`, [departmentId, previous.id, publishAt, unpublishAt]);
  return result(article);
}

export function registerWebsiteNewsManual(app: FastifyInstance, context: ModuleServerContext) {
  const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
  const noStore = async (_request: FastifyRequest, reply: FastifyReply, payload: unknown) => {
    reply.header("Cache-Control", "private, no-store");
    return payload;
  };
  const mutation = { onSend: noStore, config: { realtimeBroadcast: false as const } };

  async function run(request: FastifyRequest, reply: FastifyReply, write: boolean, operation: Operation) {
    if (!pool || !activation.isEnabled() || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    if (write && !validateMutation(request, reply)) return reply;

    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (write) {
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        // Use the same write lock as the Website News settings, import and topic editor.
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-post-import:' || $1::text,0))", [departmentId]);
      }
      let outcome = await authority(client, departmentId, user.id, write);
      if (!outcome) {
        if (write) await beginWebsiteAudit(client, departmentId, user.id);
        outcome = await operation(client, departmentId);
      }
      await client.query(outcome.status < 400 ? "COMMIT" : "ROLLBACK");
      return reply.code(outcome.status).send(outcome.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  function target(request: FastifyRequest<Target>, reply: FastifyReply, operation: (client: PoolClient, departmentId: string, article: Article) => Promise<Result>) {
    return run(request, reply, true, async (client, departmentId) => {
      if (!uuid.test(request.params.id)) return result(missing, 404);
      const expected = record(request.body) ? request.body.expectedRevision : undefined;
      if (!validRevision(expected)) return result(invalid, 400);
      const { rows: [current] } = await client.query<Article>(`
        SELECT ${columns} FROM ${table} WHERE department_id=$1 AND id=$2 FOR UPDATE`, [departmentId, request.params.id]);
      if (!current) return result(missing, 404);
      if (current.revision !== expected) return result(stale, 409);
      return operation(client, departmentId, current);
    });
  }

  app.get<{ Querystring: { q?: string; offset?: number } }>(base, {
    onSend: noStore,
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize },
    } } },
  }, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    const offset = request.query.offset ?? 0;
    if (q.includes("\0")) return result(invalid, 400);
    const { rows } = await client.query<Article>(`
      SELECT ${columns} FROM ${table}
       WHERE department_id=$1 AND ($2='' OR strpos(lower(concat_ws(' ',title,summary,body)),lower($2))>0)
       ORDER BY lower(title),id LIMIT $3 OFFSET $4`, [departmentId, q, pageSize + 1, offset]);
    const { rows: [clock] } = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
    if (clock) reply.header("x-website-news-clock", clock.now.toISOString());
    return result({ articles: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null });
  }));


  const imageBase = "/api/modules/community-feed/website-news/images";
  const imageTable = "community_website_news_images" as const;
  type ImageParams = { Params: { kind: string; id: string } };
  async function imageOwner(client: PoolClient, departmentId: string, request: FastifyRequest<ImageParams>): Promise<{kind: "manual" | "imported"; id: string} | null> {
    const { kind, id } = request.params;
    if (!uuid.test(id) || (kind !== "manual" && kind !== "imported")) return null;
    const itemId = id.toLowerCase();
    const owned = kind === "manual"
      ? (await client.query("SELECT 1 FROM community_website_news_manual_articles WHERE department_id=$1 AND id=$2", [departmentId, itemId])).rowCount
      : await websiteNewsImageScope(client, null, departmentId, kind, itemId);
    return owned ? { kind, id: itemId } : null;
  }
  app.get<{ Querystring: {q?: string; offset?: number} }>(imageBase + "/imported-items", {
    onSend: noStore,
    schema: { querystring: {type: "object", additionalProperties: false, properties: {
      q: {type: "string",maxLength: 120}, offset: {type: "integer",minimum: 0,maximum: maxRevision-pageSize},
    }}},
  }, (request, reply) => run(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    if (q.includes("\0")) return result(invalid, 400);
    return result(await listWebsiteNewsImageItems(client, departmentId, q, request.query.offset ?? 0));
  }));
  app.get<ImageParams>(imageBase + "/:kind/:id", { onSend: noStore }, (request, reply) =>
    run(request, reply, false, async (client, departmentId) => {
      const owner = await imageOwner(client, departmentId, request);
      return owner ? result(await readWebsiteContentImageInfo(client,imageTable,departmentId,owner.kind,owner.id)) : result(missing,404);
    }));
  app.put<ImageParams>(imageBase + "/:kind/:id", { ...mutation, bodyLimit: 1_500_000 }, (request, reply) =>
    run(request, reply, true, async (client, departmentId) => {
      const owner = await imageOwner(client, departmentId, request);
      return owner ? saveWebsiteContentImage(client,imageTable,departmentId,owner.kind,owner.id,request.body) : result(missing,404);
    }));
  app.delete<ImageParams>(imageBase + "/:kind/:id", mutation, (request, reply) =>
    run(request, reply, true, async (client, departmentId) => {
      const owner = await imageOwner(client, departmentId, request);
      return owner ? removeWebsiteContentImage(client,imageTable,departmentId,owner.kind,owner.id,request.body) : result(missing,404);
    }));
  app.get<ImageParams>(imageBase + "/:kind/:id/content", {onSend:noStore}, (request, reply) =>
    run(request, reply, false, async (client, departmentId) => {
      const owner = await imageOwner(client, departmentId, request);
      const image = owner ? await readWebsiteContentImageBytes(client,imageTable,departmentId,owner.kind,owner.id) : null;
      if (!image) return result(missing,404);
      reply.type(image.contentType).header("Content-Disposition","inline").header("X-Content-Type-Options","nosniff");
      return result(image.content);
    }));

  app.post(base, mutation, (request, reply) => run(request, reply, true, async (client, departmentId) => {
    const input = normalizeInput(request.body, false);
    if (!input) return result(invalid, 400);
    if (!await validTags(client, departmentId, input)) return result(invalidTags, 400);
    return insertDraft(client, departmentId, input);
  }));

  app.put<Target>(base + "/:id", mutation, (request, reply) => target(request, reply, async (client, departmentId, current) => {
    const input = normalizeInput(request.body, true);
    return input ? save(client, departmentId, current, input) : result(invalid, 400);
  }));

  app.post<Target>(base + "/:id/publish", mutation, (request, reply) => target(request, reply, async (client, departmentId, current) => {
    if (!fields(request.body, ["expectedRevision"], ["publishAt", "unpublishAt"])) return result(invalidSchedule, 400);
    const schedule = parseSchedule(request.body);
    return schedule ? writeSchedule(client, departmentId, current, schedule) : result(invalidSchedule, 400);
  }));

  app.post<Target>(base + "/:id/withdraw", mutation, (request, reply) => target(request, reply, async (client, departmentId, current) =>
    fields(request.body, ["expectedRevision"]) ? writeSchedule(client, departmentId, current, null) : result(invalid, 400)));

  app.post<Target>(base + "/:id/duplicate", mutation, (request, reply) => target(request, reply, async (client, departmentId, current) =>
    fields(request.body, ["expectedRevision"])
      ? insertDraft(client, departmentId, { ...current, tagIds: await currentTags(client, departmentId, current.tagIds) })
      : result(invalid, 400)));

  app.delete<Target>(base + "/:id", mutation, (request, reply) => target(request, reply, async (client, departmentId, current) => {
    if (!fields(request.body, ["expectedRevision"])) return result(invalid, 400);
    await client.query(`DELETE FROM ${table} WHERE department_id=$1 AND id=$2`, [departmentId, current.id]);
    return result(undefined, 204);
  }));
}
