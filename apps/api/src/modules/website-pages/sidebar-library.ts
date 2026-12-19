import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { WebsiteSidebarEntry } from "@smart-church/contracts";
import {
  isWebsitePageSlug, maxRevision, normalizeWebsitePageId, normalizeWebsiteSidebarBlock, normalizeWebsiteSidebarEntries,
  visibleWebsitePageBlocks, websitePageLine, websitePageRevision, type WebsitePageBlock, type WebsitePageContent,
} from "./model.js";
import { maxWebsitePageBlocks, walkWebsitePageBlocks } from "./page-containers.js";

type Db = Pick<PoolClient, "query">;
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type ValidateBlocks = (client: PoolClient, departmentId: string, blocks: WebsitePageBlock[], previous?: WebsitePageBlock[]) => Promise<boolean>;
type Kind = WebsiteSidebarEntry["kind"];

export type WebsiteSidebarElementContent = { title: string; slug: string; block: WebsitePageBlock };
export type WebsiteSidebarGroupContent = { title: string; slug: string; entries: string[] };
type SidebarContent = WebsiteSidebarElementContent | WebsiteSidebarGroupContent;
export type WebsiteSidebarRow<Content = SidebarContent> = {
  id: string;
  revision: number;
  draft: Content;
  published: Content | null;
  publishedAt: Date | null;
};
export type WebsiteSidebarDefaults = { revision: number; entries: WebsiteSidebarEntry[] };
export type WebsiteSidebarLibraryData = {
  elements: WebsiteSidebarRow<WebsiteSidebarElementContent>[];
  groups: WebsiteSidebarRow<WebsiteSidebarGroupContent>[];
  defaults: WebsiteSidebarDefaults;
};

const base = "/api/modules/website-pages";
const config = { realtimeBroadcast: false } as const;
const columns = 'id,revision,draft,published,published_at AS "publishedAt"';
const maxRecords = 100;
const maxEntries = 12;
const tables = { element: "website_sidebar_elements", group: "website_sidebar_groups" } as const;
const invalid = { error: "Enter valid website sidebar details." };
const unscoped = { error: "Choose sidebar entries and content from this website." };
const duplicateSlug = { error: "That sidebar link suffix is already used in this location." };
const missing = { error: "Website sidebar entry not found." };
const stale = { error: "This Website sidebar entry changed. Reload before saving." };
const inUse = { error: "Remove this sidebar entry from page, group and default selections before deleting it." };
const overLimit = { error: "This website has reached the maximum number of sidebar entries." };

function fields(value: unknown, expected: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}

function titleLine(value: unknown) {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}]/u.test(value) ? websitePageLine(value, 120, true) : null;
}

export function normalizeWebsiteSidebarElementContent(value: unknown): WebsiteSidebarElementContent | null {
  if (!fields(value, ["title", "slug", "block"])) return null;
  const title = titleLine(value.title), block = normalizeWebsiteSidebarBlock(value.block);
  if (!title || !isWebsitePageSlug(value.slug) || !block) return null;
  return { title, slug: value.slug, block };
}

export function normalizeWebsiteSidebarGroupContent(value: unknown): WebsiteSidebarGroupContent | null {
  if (!fields(value, ["title", "slug", "entries"])) return null;
  const title = titleLine(value.title);
  if (!title || !isWebsitePageSlug(value.slug) || !Array.isArray(value.entries) || value.entries.length > maxEntries) return null;
  const entries: string[] = [];
  const seen = new Set<string>();
  for (const raw of value.entries) {
    const id = normalizeWebsitePageId(raw);
    if (!id || seen.has(id)) return null;
    seen.add(id);
    entries.push(id);
  }
  return { title, slug: value.slug, entries };
}

function normalizeContent(kind: Kind, value: unknown) {
  return kind === "element" ? normalizeWebsiteSidebarElementContent(value) : normalizeWebsiteSidebarGroupContent(value);
}

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

async function readRows<C>(client: Db, departmentId: string, kind: Kind) {
  const { rows } = await client.query<WebsiteSidebarRow<C>>(
    `SELECT ${columns} FROM ${tables[kind]} WHERE department_id=$1 ORDER BY lower(draft->>'title'),id`, [departmentId],
  );
  return rows;
}

async function lookup(client: Db, departmentId: string, kind: Kind, id: string) {
  const { rows: [row] } = await client.query<WebsiteSidebarRow>(
    `SELECT ${columns} FROM ${tables[kind]} WHERE department_id=$1 AND id=$2`, [departmentId, id],
  );
  return row;
}

async function readDefaults(client: Db, departmentId: string): Promise<WebsiteSidebarDefaults> {
  const { rows: [defaults] } = await client.query<WebsiteSidebarDefaults>(
    "SELECT revision,entries FROM website_sidebar_defaults WHERE department_id=$1", [departmentId],
  );
  return defaults ?? { revision: 0, entries: [] };
}

export async function readWebsiteSidebarLibrary(client: Db, departmentId: string): Promise<WebsiteSidebarLibraryData> {
  return {
    elements: await readRows<WebsiteSidebarElementContent>(client, departmentId, "element"),
    groups: await readRows<WebsiteSidebarGroupContent>(client, departmentId, "group"),
    defaults: await readDefaults(client, departmentId),
  };
}

export async function websiteSidebarSelectionScoped(client: Db, departmentId: string, entries: WebsiteSidebarEntry[]) {
  for (const kind of ["element", "group"] as const) {
    const ids = [...new Set(entries.filter(entry => entry.kind === kind).map(entry => entry.id))];
    if (!ids.length) continue;
    const { rowCount } = await client.query(
      `SELECT id FROM ${tables[kind]} WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, ids],
    );
    if (rowCount !== ids.length) return false;
  }
  return true;
}

async function contentScoped(
  client: PoolClient, departmentId: string, content: SidebarContent, validateBlocks: ValidateBlocks, previous?: SidebarContent,
) {
  return "block" in content
    ? validateBlocks(client, departmentId, [content.block], previous && "block" in previous ? [previous.block] : undefined)
    : websiteSidebarSelectionScoped(client, departmentId, content.entries.map(id => ({ kind: "element", id })));
}

async function slugAvailable(client: Db, departmentId: string, kind: Kind, slug: string, currentId: string) {
  const { rowCount } = await client.query(
    `SELECT 1 FROM ${tables[kind]} WHERE department_id=$1 AND id<>$2 AND (draft->>'slug'=$3 OR published->>'slug'=$3) LIMIT 1`,
    [departmentId, currentId, slug],
  );
  return !rowCount;
}

async function isReferenced(client: Db, departmentId: string, kind: Kind, id: string) {
  const entry = JSON.stringify([{ kind, id }]);
  const { rowCount } = await client.query(`
    SELECT 1 FROM website_sidebar_defaults WHERE department_id=$1 AND entries @> $2::jsonb
    UNION ALL
    SELECT 1 FROM website_pages WHERE department_id=$1
      AND (draft->'sidebar'->'entries' @> $2::jsonb OR published->'sidebar'->'entries' @> $2::jsonb)
    UNION ALL
    SELECT 1 FROM website_native_content_presentation WHERE department_id=$1
      AND (draft->'sidebar'->'entries' @> $2::jsonb OR published->'sidebar'->'entries' @> $2::jsonb)
    LIMIT 1`, [departmentId, entry]);
  if (rowCount) return true;
  if (kind === "group") return false;
  const { rowCount: groupReference } = await client.query(`
    SELECT 1 FROM website_sidebar_groups WHERE department_id=$1
      AND (draft->'entries' @> $2::jsonb OR published->'entries' @> $2::jsonb) LIMIT 1`, [departmentId, JSON.stringify([id])]);
  return Boolean(groupReference);
}

async function createEntry(client: PoolClient, departmentId: string, kind: Kind, body: unknown, validateBlocks: ValidateBlocks) {
  if (!fields(body, ["draft"])) return result(invalid, 400);
  const content = normalizeContent(kind, body.draft);
  if (!content) return result(invalid, 400);
  if (!await contentScoped(client, departmentId, content, validateBlocks)) return result(unscoped, 400);
  const id = randomUUID();
  if (!await slugAvailable(client, departmentId, kind, content.slug, id)) return result(duplicateSlug, 409);
  const { rows: [row] } = await client.query<WebsiteSidebarRow>(`
    INSERT INTO ${tables[kind]}(department_id,id,revision,draft)
    SELECT $1,$2,1,$3::jsonb WHERE (SELECT count(*) FROM ${tables[kind]} WHERE department_id=$1)<$4
    RETURNING ${columns}`, [departmentId, id, JSON.stringify(content), maxRecords]);
  return row ? result(row, 201) : result(overLimit, 409);
}

async function changeEntry(
  client: PoolClient, departmentId: string, kind: Kind, id: string, body: unknown,
  action: "update" | "publish" | "withdraw" | "delete", validateBlocks: ValidateBlocks,
) {
  if (!fields(body, action === "update" ? ["expectedRevision", "draft"] : ["expectedRevision"])
    || !websitePageRevision(body.expectedRevision)) return result(invalid, 400);
  const current = await lookup(client, departmentId, kind, id);
  if (!current) return result(missing, 404);
  if (current.revision !== body.expectedRevision) return result(stale, 409);
  const args = [departmentId, id, current.revision];
  if (action === "delete") {
    if (await isReferenced(client, departmentId, kind, id)) return result(inUse, 409);
    const deleted = await client.query(`DELETE FROM ${tables[kind]} WHERE department_id=$1 AND id=$2 AND revision=$3`, args);
    return deleted.rowCount ? result(undefined, 204) : result(stale, 409);
  }

  if (action === "update") {
    const draft = normalizeContent(kind, body.draft);
    if (!draft) return result(invalid, 400);
    if (!await contentScoped(client, departmentId, draft, validateBlocks, current.draft)) return result(unscoped, 400);
    if (isDeepStrictEqual(draft, current.draft)) return result(current);
    if (!await slugAvailable(client, departmentId, kind, draft.slug, id)) return result(duplicateSlug, 409);
    if (current.revision >= maxRevision) return result(stale, 409);
    const { rows: [row] } = await client.query<WebsiteSidebarRow>(`
      UPDATE ${tables[kind]} SET draft=$4::jsonb,revision=revision+1
      WHERE department_id=$1 AND id=$2 AND revision=$3 RETURNING ${columns}`, [...args, JSON.stringify(draft)]);
    return row ? result(row) : result(stale, 409);
  }

  const publishing = action === "publish";
  if (publishing) {
    const draft = normalizeContent(kind, current.draft);
    if (!draft || !await contentScoped(client, departmentId, draft, validateBlocks, current.draft)) return result(unscoped, 400);
    if (!await slugAvailable(client, departmentId, kind, draft.slug, id)) return result(duplicateSlug, 409);
    if (isDeepStrictEqual(draft, current.published)) return result(current);
  } else if (!current.published) return result(current);
  if (current.revision >= maxRevision) return result(stale, 409);
  const { rows: [row] } = await client.query<WebsiteSidebarRow>(`
    UPDATE ${tables[kind]} SET revision=revision+1,
      published=CASE WHEN $4 THEN draft ELSE NULL END,published_at=CASE WHEN $4 THEN statement_timestamp() ELSE NULL END
    WHERE department_id=$1 AND id=$2 AND revision=$3 RETURNING ${columns}`, [...args, publishing]);
  return row ? result(row) : result(stale, 409);
}

async function writeDefaults(client: Db, departmentId: string, body: unknown) {
  if (!fields(body, ["expectedRevision", "entries"]) || (body.expectedRevision !== 0 && !websitePageRevision(body.expectedRevision)))
    return result(invalid, 400);
  const entries = normalizeWebsiteSidebarEntries(body.entries);
  if (!entries) return result(invalid, 400);
  if (!await websiteSidebarSelectionScoped(client, departmentId, entries)) return result(unscoped, 400);
  const current = await readDefaults(client, departmentId);
  if (current.revision !== body.expectedRevision) return result(stale, 409);
  if (isDeepStrictEqual(current.entries, entries)) return result(current);
  if (current.revision >= maxRevision) return result(stale, 409);
  const { rows: [defaults] } = await client.query<WebsiteSidebarDefaults>(`
    INSERT INTO website_sidebar_defaults(department_id,revision,entries) VALUES($1,1,$3::jsonb)
    ON CONFLICT(department_id) DO UPDATE SET revision=website_sidebar_defaults.revision+1,entries=EXCLUDED.entries
      WHERE website_sidebar_defaults.revision=$2
    RETURNING revision,entries`, [departmentId, current.revision, JSON.stringify(entries)]);
  return defaults ? result(defaults) : result(stale, 409);
}

/** Resolves only currently published library content in the same scoped read as the surrounding page. */
export async function readWebsiteSidebarBlocks(
  client: Db, departmentId: string, content: WebsitePageContent, now: Date,
): Promise<WebsitePageBlock[]> {
  if (content.layout !== "standard" || content.sidebar?.mode === "hidden") return [];
  const entries = normalizeWebsiteSidebarEntries(content.sidebar?.entries ?? (await readDefaults(client, departmentId)).entries);
  if (!entries?.length) return [];
  const groupIds = entries.filter(entry => entry.kind === "group").map(entry => entry.id);
  const groups = new Map<string, WebsiteSidebarGroupContent>();
  if (groupIds.length) {
    const { rows } = await client.query<{ id: string; published: unknown }>(`
      SELECT id,published FROM website_sidebar_groups WHERE department_id=$1 AND id=ANY($2::uuid[])
        AND published IS NOT NULL AND published_at<=$3::timestamptz`,
    [departmentId, groupIds, now]);
    for (const row of rows) {
      const value = normalizeWebsiteSidebarGroupContent(row.published);
      if (value) groups.set(row.id, value);
    }
  }
  const elementIds = entries.flatMap(entry => entry.kind === "element" ? [entry.id] : groups.get(entry.id)?.entries ?? []);
  if (!elementIds.length) return [];
  const { rows } = await client.query<{ id: string; published: unknown }>(`
    SELECT id,published FROM website_sidebar_elements WHERE department_id=$1 AND id=ANY($2::uuid[])
      AND published IS NOT NULL AND published_at<=$3::timestamptz`,
  [departmentId, [...new Set(elementIds)], now]);
  const elements = new Map<string, WebsitePageBlock>();
  for (const row of rows) {
    const value = normalizeWebsiteSidebarElementContent(row.published);
    if (value) {
      const [visible] = visibleWebsitePageBlocks([value.block], now);
      if (visible) elements.set(row.id, visible);
    }
  }
  const blocks: WebsitePageBlock[] = [];
  let total = 0;
  for (const id of elementIds) {
    const block = elements.get(id);
    if (!block) continue;
    const size = [...walkWebsitePageBlocks([block])].length;
    if (total + size > maxWebsitePageBlocks) break;
    total += size;
    blocks.push(block);
  }
  return blocks;
}

export function registerWebsiteSidebarLibrary(app: FastifyInstance, operate: AdminOperation, validateBlocks: ValidateBlocks) {
  app.get(base + "/sidebar-library", { config }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId) => result(await readWebsiteSidebarLibrary(client, departmentId))));
  app.put(base + "/sidebar-defaults", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => writeDefaults(client, departmentId, request.body)));

  type Target = { Params: { id: string } };
  for (const kind of ["element", "group"] as const) {
    const path = base + (kind === "element" ? "/sidebar-elements" : "/sidebar-groups");
    app.post(path, { config }, (request, reply) =>
      operate(request, reply, true, (client, departmentId) => createEntry(client, departmentId, kind, request.body, validateBlocks)));
    function mutate(request: FastifyRequest<Target>, reply: FastifyReply, action: "update" | "publish" | "withdraw" | "delete") {
      const id = normalizeWebsitePageId(request.params.id);
      return id ? operate(request, reply, true, (client, departmentId) =>
        changeEntry(client, departmentId, kind, id, request.body, action, validateBlocks)) : reply.code(404).send(missing);
    }
    app.put<Target>(path + "/:id", { config }, (request, reply) => mutate(request, reply, "update"));
    app.delete<Target>(path + "/:id", { config }, (request, reply) => mutate(request, reply, "delete"));
    app.post<Target>(path + "/:id/publish", { config }, (request, reply) => mutate(request, reply, "publish"));
    app.post<Target>(path + "/:id/withdraw", { config }, (request, reply) => mutate(request, reply, "withdraw"));
  }
}
