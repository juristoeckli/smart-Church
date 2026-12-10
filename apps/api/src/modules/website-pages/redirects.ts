import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { isServerModuleEnabled } from "../module-sdk.js";
import { maxRevision, normalizeWebsitePageId, websitePageRevision, websitePagesModuleId, type WebsitePageGraphNode } from "./model.js";
import { projectPublishedWebsitePageGraph, readWebsitePageGraph } from "./publication-source.js";
import { normalizeWebsiteRedirectPath } from "./redirect-path.js";
export { normalizeWebsiteRedirectPath, websiteRedirectRequestPath } from "./redirect-path.js";

type Db = Pick<PoolClient, "query">;
type SiteRedirectStatus = 301 | 302;
type RedirectInput = { sourcePath: string; targetPageId: string; status: SiteRedirectStatus; enabled: boolean };
type RedirectRule = RedirectInput & { id: string; revision: number };
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type PublishedGraph = ReturnType<typeof projectPublishedWebsitePageGraph>;
type Scope = { Params: { id: string } };
type Browse = { Querystring: { q?: string; offset?: number } };

const adminBase = "/api/modules/website-pages/redirects";
const publicBase = "/api/public/website-pages/";
const pageSize = 50;
const config = { realtimeBroadcast: false } as const;
const columns = `id,revision,source_path AS "sourcePath",target_page_id AS "targetPageId",
  http_status AS status,enabled`;
const invalid = { error: "Enter a valid Website redirect." };
const unavailableTarget = { error: "Choose a currently published page from this website." };
const sourceLive = { error: "A published page already uses this redirect source." };
const inUse = { error: "A redirect already uses this source path." };
const stale = { error: "This Website redirect changed. Reload before saving." };
const missing = { error: "Website redirect not found." };

function fields(value: unknown, expected: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}

function inputRule(body: Record<string, unknown>): RedirectInput | null {
  const sourcePath = normalizeWebsiteRedirectPath(body.sourcePath);
  const targetPageId = normalizeWebsitePageId(body.targetPageId);
  const { status, enabled } = body;
  if (!sourcePath || !targetPageId || (status !== 301 && status !== 302) || typeof enabled !== "boolean") return null;
  return { sourcePath, targetPageId, status, enabled };
}

function result(body?: unknown, status = 200): Result {
  return { body, status };
}

function presented(rule: RedirectRule, graph: PublishedGraph) {
  return { ...rule, targetPath: graph.paths.get(rule.targetPageId)?.path ?? null, sourceIsLive: graph.pageIds.has(rule.sourcePath) };
}

async function lookup(client: Db, departmentId: string, id: string) {
  const { rows: [rule] } = await client.query<RedirectRule>(
    `SELECT ${columns} FROM website_page_redirects WHERE department_id=$1 AND id=$2`, [departmentId, id],
  );
  return rule;
}

async function nativeGraph(client: Db, departmentId: string) {
  return projectPublishedWebsitePageGraph((await readWebsitePageGraph(client, departmentId)).values());
}

/** Use the caller's repeatable read snapshot after giving the current published page precedence. */
export async function readWebsitePageRedirect(
  client: Db, requestedSiteId: string, rawSourcePath: string,
): Promise<{ status: SiteRedirectStatus; location: string } | null> {
  const siteId = normalizeWebsitePageId(requestedSiteId), sourcePath = normalizeWebsiteRedirectPath(rawSourcePath);
  if (!siteId || !sourcePath || !isServerModuleEnabled(websitePagesModuleId)) return null;
  const { rows: [rule] } = await client.query<{
    departmentId: string; targetPageId: string; status: SiteRedirectStatus;
  }>(`
    SELECT site.department_id AS "departmentId",rule.target_page_id AS "targetPageId",rule.http_status AS status
      FROM website_page_settings site JOIN departments location ON location.id=site.department_id
      JOIN website_page_redirects rule ON rule.department_id=site.department_id
     WHERE site.site_id=$1 AND site.enabled AND $3=ANY(location.enabled_modules) AND rule.enabled AND rule.source_path=$2`,
  [siteId, sourcePath, websitePagesModuleId]);
  if (!rule) return null;
  const { rows: published } = await client.query<Pick<WebsitePageGraphNode, "id" | "slug" | "published">>(`
    SELECT id,slug,published-'blocks' AS published FROM website_pages
     WHERE department_id=$1 AND published IS NOT NULL AND published_at<=transaction_timestamp()`, [rule.departmentId]);
  const graph = projectPublishedWebsitePageGraph(published);
  const targetPath = graph.paths.get(rule.targetPageId)?.path;
  if (!targetPath || graph.pageIds.has(sourcePath)) return null;
  return { status: rule.status, location: publicBase + siteId + targetPath };
}

const inputKeys = ["sourcePath", "targetPageId", "status", "enabled"];
async function storeRule(client: Db, departmentId: string, original: unknown, id?: string) {
  if (!fields(original, id ? [...inputKeys, "expectedRevision"] : inputKeys)) return result(invalid, 400);
  const input = inputRule(original);
  if (!input || (id && !websitePageRevision(original.expectedRevision))) return result(invalid, 400);
  const existing = id ? await lookup(client, departmentId, id) : undefined;
  if (id && !existing) return result(missing, 404);
  if (existing && existing.revision !== original.expectedRevision) return result(stale, 409);

  const graph = await nativeGraph(client, departmentId);
  const { sourcePath, targetPageId, status, enabled } = input;
  if ((!existing || existing.sourcePath !== sourcePath) && graph.pageIds.has(sourcePath)) return result(sourceLive, 409);
  if (!graph.paths.has(targetPageId)) {
    if (!existing || existing.targetPageId !== targetPageId) return result(unavailableTarget, 400);
    const { rowCount } = await client.query("SELECT 1 FROM website_pages WHERE department_id<>$1 AND id=$2 LIMIT 1",
      [departmentId, targetPageId]);
    if (rowCount) return result(unavailableTarget, 400);
  }
  if (existing && existing.sourcePath === sourcePath && existing.targetPageId === targetPageId
    && existing.status === status && existing.enabled === enabled) return result(presented(existing, graph));
  if (existing && existing.revision >= maxRevision) return result(stale, 409);

  const { rows: [rule] } = existing
    ? await client.query<RedirectRule>(`
        UPDATE website_page_redirects item SET source_path=$4,target_page_id=$5,http_status=$6,enabled=$7,revision=revision+1
         WHERE item.department_id=$1 AND item.id=$2 AND item.revision=$3
           AND NOT EXISTS (SELECT 1 FROM website_page_redirects other WHERE other.department_id=$1 AND other.source_path=$4 AND other.id<>$2)
        RETURNING ${columns}`, [departmentId, existing.id, existing.revision, sourcePath, targetPageId, status, enabled])
    : await client.query<RedirectRule>(`
        INSERT INTO website_page_redirects(department_id,id,revision,source_path,target_page_id,http_status,enabled)
        VALUES($1,$2,1,$3,$4,$5,$6) ON CONFLICT (department_id,source_path) DO NOTHING RETURNING ${columns}`,
      [departmentId, randomUUID(), sourcePath, targetPageId, status, enabled]);
  return rule ? result(presented(rule, graph), existing ? 200 : 201) : result(inUse, 409);
}

const paths = { type: "object", properties: { q: { type: "string", maxLength: 120 },
  offset: { type: "integer", minimum: 0, maximum: 2_147_483_647 } } };

function offsetMore(count: number, offset: number) {
  return count > pageSize ? offset + pageSize : null;
}

export function registerWebsitePageRedirects(app: FastifyInstance, operate: AdminOperation) {
  app.get<Browse>(adminBase, { schema: { querystring: paths } }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId) => {
      const q = request.query.q?.trim() ?? "", offset = request.query.offset ?? 0;
      if (q.includes("\0")) return result({ redirects: [], nextOffset: null });
      const { rows } = await client.query<RedirectRule>(`
        SELECT ${columns} FROM website_page_redirects WHERE department_id=$1 AND strpos(lower(source_path),lower($2))>0
         ORDER BY source_path,id LIMIT $3 OFFSET $4`, [departmentId, q, pageSize + 1, offset]);
      const graph = await nativeGraph(client, departmentId);
      return result({ redirects: rows.slice(0, pageSize).map(rule => presented(rule, graph)), nextOffset: offsetMore(rows.length, offset) });
    }));
  app.get<Browse>(adminBase + "/targets", { schema: { querystring: paths } }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId) => {
      const q = request.query.q?.trim().toLowerCase() ?? "", offset = request.query.offset ?? 0;
      const nodes = await readWebsitePageGraph(client, departmentId);
      const graph = projectPublishedWebsitePageGraph(nodes.values());
      const rows = Array.from(graph.paths.entries()).flatMap(([id, { path }]) => {
        const title = nodes.get(id)?.published?.title;
        return title && (title.toLowerCase().includes(q) || path.includes(q)) ? [{ id, title, path }] : [];
      }).slice(offset, offset + pageSize + 1);
      return result({ targets: rows.slice(0, pageSize), nextOffset: offsetMore(rows.length, offset) });
    }));
  app.post(adminBase, { config }, (request, reply) => operate(request, reply, true,
    (client, departmentId) => storeRule(client, departmentId, request.body)));
  app.get<Scope>(adminBase + "/:id", (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const id = normalizeWebsitePageId(request.params.id);
    const rule = id ? await lookup(client, departmentId, id) : undefined;
    return rule ? result(presented(rule, await nativeGraph(client, departmentId))) : result(missing, 404);
  }));
  app.put<Scope>(adminBase + "/:id", { config }, (request, reply) => operate(request, reply, true, (client, departmentId) => {
    const id = normalizeWebsitePageId(request.params.id);
    return id ? storeRule(client, departmentId, request.body, id) : Promise.resolve(result(missing, 404));
  }));
  app.delete<Scope>(adminBase + "/:id", { config }, (request, reply) => operate(request, reply, true, async (client, departmentId) => {
    const id = normalizeWebsitePageId(request.params.id);
    if (!id) return result(missing, 404);
    const body = request.body;
    if (!fields(body, ["expectedRevision"]) || !websitePageRevision(body.expectedRevision)) return result(invalid, 400);
    const rule = await lookup(client, departmentId, id);
    if (!rule) return result(missing, 404);
    const deleted = await client.query(
      "DELETE FROM website_page_redirects WHERE department_id=$1 AND id=$2 AND revision=$3", [departmentId, id, body.expectedRevision],
    );
    return deleted.rowCount ? result(undefined, 204) : result(stale, 409);
  }));
}
