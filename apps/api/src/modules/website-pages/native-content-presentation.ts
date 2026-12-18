import { isDeepStrictEqual } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { WebsiteSidebarSelection } from "@smart-church/contracts";
import { isWebsitePageSlug, normalizeWebsitePageId, normalizeWebsiteSidebarSelection, normalizeWebsiteStandardBlocks, websitePageRevision, maxRevision, type WebsitePageBlock, type WebsitePageContent } from "./model.js";
import { normalizeWebsitePageHeader, type WebsitePageHeader } from "./header-slides.js";
import { isWebsiteNativeContentKind, type WebsiteNativeContentKind } from "./native-content-path.js";
import { nativeSlugAvailable, preserveNativeSlugAlias } from "./native-content-slugs.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteNativeDescription = { mode: "append" | "replace"; blocks: WebsitePageBlock[] };
export type WebsiteNativePresentation = { sidebar?: WebsiteSidebarSelection; header?: WebsitePageHeader; description?: WebsiteNativeDescription; slug?: string };
export type NativePresentationRow = { kind: WebsiteNativeContentKind; id: string; revision: number; draft: WebsiteNativePresentation; published: WebsiteNativePresentation | null; publishedAt: Date | null };
type Result = { status: number; body?: unknown };
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: (client: PoolClient, departmentId: string) => Promise<Result>) => Promise<FastifyReply>;
type Validate = (client: PoolClient, departmentId: string, draft: WebsiteNativePresentation, previous?: WebsiteNativePresentation) => Promise<boolean>;
export type NativeContentChoice = { kind: WebsiteNativeContentKind; id: string; title: string };
type List = (client: PoolClient, departmentId: string, family: string, q: string, offset: number) => Promise<{ items: NativeContentChoice[]; nextOffset: number | null }>;
type Selectable = (client: PoolClient, departmentId: string, kind: WebsiteNativeContentKind, id: string) => Promise<boolean>;
const base = "/api/modules/website-pages/native-content";
const fields = 'kind,content_id AS id,revision,draft,published,published_at AS "publishedAt"';
const invalid = { error: "Enter valid native content presentation settings." };
const stale = { error: "This content presentation changed. Reload before saving." };
const slugConflict = { error: "This content URL suffix is already in use. Choose another suffix." };
const missing = { error: "Website content not found." };
const config = { realtimeBroadcast: false } as const;

function normalizeWebsiteNativeDescription(value: unknown): WebsiteNativeDescription | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  if (Object.keys(raw).length !== 2 || (raw.mode !== "append" && raw.mode !== "replace")) return null;
  const blocks = normalizeWebsiteStandardBlocks(raw.blocks);
  return blocks ? { mode: raw.mode, blocks } : null;
}

export function normalizeWebsiteNativePresentation(value: unknown): WebsiteNativePresentation | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some(key => key !== "sidebar" && key !== "header" && key !== "description" && key !== "slug")) return null;
  const raw = value as Record<string, unknown>;
  const sidebar = raw.sidebar == null ? null : normalizeWebsiteSidebarSelection(raw.sidebar);
  const header = raw.header == null ? null : normalizeWebsitePageHeader(raw.header);
  const description = raw.description == null ? null : normalizeWebsiteNativeDescription(raw.description);
  const slug = isWebsitePageSlug(raw.slug) ? raw.slug : null;
  if ((raw.sidebar != null && !sidebar) || (raw.header != null && !header) || (raw.description != null && !description) || (raw.slug != null && !slug)) return null;
  return { ...(sidebar && { sidebar }), ...(header && { header }), ...(description && { description }), ...(slug && { slug }) };
}

export function nativePresentationContent(presentation: WebsiteNativePresentation, title: string, subtitle: string): WebsitePageContent {
  const { sidebar, header, description } = presentation;
  return { title, subtitle, layout: "standard", parentId: null, showInNavigation: false, navigationLabel: "", sortOrder: 0,
    blocks: description?.blocks ?? [], ...(sidebar && { sidebar }), ...(header && { header }) };
}

async function readRow(db: Db, departmentId: string, kind: WebsiteNativeContentKind, id: string) {
  const { rows: [row] } = await db.query<NativePresentationRow>(
    `SELECT ${fields} FROM website_native_content_presentation WHERE department_id=$1 AND kind=$2 AND content_id=$3`, [departmentId, kind, id]);
  return row ?? null;
}

export async function readPublishedNativePresentation(db: Db, departmentId: string, kind: WebsiteNativeContentKind, id: string) {
  const { rows: [row] } = await db.query<{ published: unknown }>(`SELECT published FROM website_native_content_presentation
    WHERE department_id=$1 AND kind=$2 AND content_id=$3 AND published_at<=transaction_timestamp()`, [departmentId, kind, id]);
  return normalizeWebsiteNativePresentation(row?.published ?? {}) ?? {};
}

export function registerWebsiteNativePresentation(app: FastifyInstance, operate: AdminOperation, list: List, selectable: Selectable, validate: Validate) {
  app.get<{ Querystring: { family: string; q?: string; offset?: number } }>(base, { config, schema: { querystring: {
    type: "object", required: ["family"], additionalProperties: false, properties: {
      family: { enum: ["calendar", "groups", "news"] }, q: { type: "string", maxLength: 120 }, offset: { type: "integer", minimum: 0, maximum: 100000 },
    },
  } } }, (request, reply) => operate(request, reply, false, async (client, departmentId) => ({
    status: 200, body: await list(client, departmentId, request.query.family, request.query.q?.trim() ?? "", request.query.offset ?? 0),
  })));
  app.get<{ Querystring: { family: string; offset?: number } }>(base + "/saved", { config, schema: { querystring: {
    type: "object", required: ["family"], additionalProperties: false, properties: {
      family: { enum: ["calendar", "groups", "news"] }, offset: { type: "integer", minimum: 0, maximum: 100000 },
    },
  } } }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const prefix = request.query.family === "groups" ? "group-" : request.query.family + "-";
    const offset = request.query.offset ?? 0;
    const { rows } = await client.query<NativeContentChoice>(`
      SELECT kind,content_id AS id,content_id::text AS title FROM website_native_content_presentation
      WHERE department_id=$1 AND kind LIKE $2 AND (draft<>'{}'::jsonb OR published IS NOT NULL)
      ORDER BY kind,content_id LIMIT 51 OFFSET $3`, [departmentId, prefix + "%", offset]);
    return { status: 200, body: { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null } };
  }));
  type Target = { Params: { kind: string; id: string }; Body: Record<string, unknown> };
  function withTarget(request: FastifyRequest<Target>, reply: FastifyReply, write: boolean,
    run: (client: PoolClient, departmentId: string, kind: WebsiteNativeContentKind, id: string, row: NativePresentationRow | null, available: boolean) => Promise<Result>, allowExisting = false) {
    const { kind } = request.params, id = normalizeWebsitePageId(request.params.id);
    if (!id || !isWebsiteNativeContentKind(kind)) return reply.code(404).send(missing);
    return operate(request, reply, write, async (client, departmentId) => {
      const row = await readRow(client, departmentId, kind, id);
      const available = await selectable(client, departmentId, kind, id);
      if (!available && !(allowExisting && row)) return { status: 404, body: missing };
      return run(client, departmentId, kind, id, row, available);
    });
  }
  const path = base + "/:kind/:id";
  app.get<Target>(path, { config }, (request, reply) => withTarget(request, reply, false, async (_client, _dept, kind, id, row, available) => ({
    status: 200, body: { ...(row ?? { kind, id, revision: 0, draft: {}, published: null, publishedAt: null }), available },
  }), true));
  app.put<Target>(path, { config }, (request, reply) => withTarget(request, reply, true, async (client, departmentId, kind, id, row) => {
    const body = request.body;
    if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length !== 2 || !Object.hasOwn(body, "draft")
      || !Number.isInteger(body.expectedRevision) || Number(body.expectedRevision) < 0) return { status: 400, body: invalid };
    if (body.expectedRevision !== (row?.revision ?? 0) || (row?.revision ?? 0) >= maxRevision) return { status: 409, body: stale };
    const draft = normalizeWebsiteNativePresentation(body.draft);
    if (!draft || !await validate(client, departmentId, draft, row?.draft)) return { status: 400, body: invalid };
    if (!await nativeSlugAvailable(client, departmentId, kind, id, draft.slug)) return { status: 409, body: slugConflict };
    if (row && isDeepStrictEqual(row.draft, draft)) return { status: 200, body: row };
    const { rows: [saved] } = row
      ? await client.query<NativePresentationRow>(`UPDATE website_native_content_presentation SET revision=revision+1,draft=$5::jsonb
          WHERE department_id=$1 AND kind=$2 AND content_id=$3 AND revision=$4 RETURNING ${fields}`,
        [departmentId, kind, id, row.revision, JSON.stringify(draft)])
      : await client.query<NativePresentationRow>(`INSERT INTO website_native_content_presentation(department_id,kind,content_id,revision,draft)
          VALUES($1,$2,$3,1,$4::jsonb) ON CONFLICT DO NOTHING RETURNING ${fields}`, [departmentId, kind, id, JSON.stringify(draft)]);
    return saved ? { status: 200, body: saved } : { status: 409, body: stale };
  }));
  app.delete<Target>(path, { config }, (request, reply) => withTarget(request, reply, true, async (client, departmentId, kind, id, row) => {
    const body = request.body;
    if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !websitePageRevision(body.expectedRevision)) return { status: 400, body: invalid };
    if (!row || row.revision !== body.expectedRevision || row.revision >= maxRevision) return { status: 409, body: stale };
    if (isDeepStrictEqual(row.draft, {}) && row.published === null) return { status: 200, body: row };
    const { rows: [saved] } = await client.query<NativePresentationRow>(`UPDATE website_native_content_presentation
      SET revision=revision+1,draft='{}'::jsonb,published=NULL,published_at=NULL
      WHERE department_id=$1 AND kind=$2 AND content_id=$3 AND revision=$4 RETURNING ${fields}`, [departmentId, kind, id, row.revision]);
    if (saved) await preserveNativeSlugAlias(client, departmentId, kind, id, row.published?.slug);
    return saved ? { status: 200, body: saved } : { status: 409, body: stale };
  }, true));
  for (const action of ["publish", "withdraw"] as const) {
    app.post<Target>(path + "/" + action, { config }, (request, reply) => withTarget(request, reply, true, async (client, departmentId, kind, id, row) => {
      const body = request.body;
      if (!body || typeof body !== "object" || Object.keys(body).length !== 1 || !websitePageRevision(body.expectedRevision)) return { status: 400, body: invalid };
      if (!row || row.revision !== body.expectedRevision || row.revision >= maxRevision) return { status: 409, body: stale };
      if (action === "publish" && !await validate(client, departmentId, row.draft, row.draft)) return { status: 400, body: invalid };
      const published = action === "publish" ? row.draft : null;
      if (!await nativeSlugAvailable(client, departmentId, kind, id, published?.slug)) return { status: 409, body: slugConflict };
      if (isDeepStrictEqual(row.published, published)) return { status: 200, body: row };
      const { rows: [saved] } = await client.query<NativePresentationRow>(`UPDATE website_native_content_presentation
        SET revision=revision+1,published=$5::jsonb,published_at=CASE WHEN $5::jsonb IS NULL THEN NULL ELSE statement_timestamp() END
        WHERE department_id=$1 AND kind=$2 AND content_id=$3 AND revision=$4 RETURNING ${fields}`,
      [departmentId, kind, id, row.revision, published === null ? null : JSON.stringify(published)]);
      if (saved) await preserveNativeSlugAlias(client, departmentId, kind, id, row.published?.slug, published?.slug);
      return saved ? { status: 200, body: saved } : { status: 409, body: stale };
    }));
  }
}
