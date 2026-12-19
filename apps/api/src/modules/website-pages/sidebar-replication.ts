import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { normalizeWebsitePageId, normalizeWebsiteSidebarEntries, websitePageRevision, type WebsitePageContent } from "./model.js";
import { normalizeWebsiteSidebarElementContent, normalizeWebsiteSidebarGroupContent,
  type WebsiteSidebarElementContent, type WebsiteSidebarGroupContent } from "./sidebar-library.js";
import type { WebsiteSidebarEntry } from "@smart-church/contracts";

type Db = Pick<PoolClient, "query">;
type Entry<Content> = { id: string; revision: number; draft: Content; published: Content | null; published_at: string | null };
export type WebsiteSidebarSnapshot = {
  elements: Entry<WebsiteSidebarElementContent>[];
  groups: Entry<WebsiteSidebarGroupContent>[];
  defaults: { revision: number; entries: WebsiteSidebarEntry[] } | null;
};
export const emptyWebsiteSidebarSnapshot: WebsiteSidebarSnapshot = { elements: [], groups: [], defaults: null };
const invalid = "The Website Pages sidebar snapshot is invalid.";
const limit = 100;

function fields(value: unknown, expected: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}

function validTime(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const parsed = new Date(milliseconds);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === milliseconds;
}

function entries<Content extends { slug: string }>(
  value: unknown, normalize: (input: unknown) => Content | null,
): Entry<Content>[] {
  if (!Array.isArray(value) || value.length > limit) throw new Error(invalid);
  const result: Entry<Content>[] = [];
  const ids = new Set<string>();
  const slugOwners = new Map<string, string>();
  for (const row of value) {
    if (!fields(row, ["id", "revision", "draft", "published", "published_at"]) || typeof row.id !== "string"
      || normalizeWebsitePageId(row.id) !== row.id || !websitePageRevision(row.revision) || ids.has(row.id)) throw new Error(invalid);
    const draft = normalize(row.draft);
    const published = row.published === null ? null : normalize(row.published);
    if (!draft || !isDeepStrictEqual(row.draft, draft) || !isDeepStrictEqual(row.published, published)
      || (published ? !validTime(row.published_at) : row.published_at !== null)
      || slugOwners.has(draft.slug) || (published && slugOwners.has(published.slug))) throw new Error(invalid);
    ids.add(row.id);
    slugOwners.set(draft.slug, row.id);
    if (published) slugOwners.set(published.slug, row.id);
    result.push({ id: row.id, revision: row.revision, draft, published, published_at: row.published_at as string | null });
  }
  return result.sort((left, right) => left.id.localeCompare(right.id));
}

export function readWebsiteSidebarSnapshot(input: unknown, pages: readonly { draft: WebsitePageContent; published: WebsitePageContent | null }[]) {
  if (!fields(input, ["elements", "groups", "defaults"])) throw new Error(invalid);
  const elements = entries(input.elements, normalizeWebsiteSidebarElementContent);
  const groups = entries(input.groups, normalizeWebsiteSidebarGroupContent);
  const elementIds = new Set(elements.map(row => row.id)), groupIds = new Set(groups.map(row => row.id));
  const valid = (entries: WebsiteSidebarEntry[]) => entries.every(item => (item.kind === "element" ? elementIds : groupIds).has(item.id));
  if (groups.some(row => [row.draft, row.published].some(content => content?.entries.some(id => !elementIds.has(id))))
    || pages.some(row => [row.draft, row.published].some(content => content?.sidebar && !valid(content.sidebar.entries)))) throw new Error(invalid);
  let defaults: WebsiteSidebarSnapshot["defaults"] = null;
  if (input.defaults !== null) {
    if (!fields(input.defaults, ["revision", "entries"]) || !websitePageRevision(input.defaults.revision)) throw new Error(invalid);
    const selection = normalizeWebsiteSidebarEntries(input.defaults.entries);
    if (!selection || !isDeepStrictEqual(input.defaults.entries, selection) || !valid(selection)) throw new Error(invalid);
    defaults = { revision: input.defaults.revision, entries: selection };
  }
  return { elements, groups, defaults };
}

export async function loadWebsiteSidebarSnapshot(db: Db, departmentId: string): Promise<WebsiteSidebarSnapshot> {
  const { rows: elements } = await db.query<Entry<WebsiteSidebarElementContent>>(`
    SELECT id,revision,draft,published,to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at
      FROM website_sidebar_elements WHERE department_id=$1 ORDER BY id`, [departmentId]);
  const { rows: groups } = await db.query<Entry<WebsiteSidebarGroupContent>>(`
    SELECT id,revision,draft,published,to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at
      FROM website_sidebar_groups WHERE department_id=$1 ORDER BY id`, [departmentId]);
  const { rows: [defaults] } = await db.query<NonNullable<WebsiteSidebarSnapshot["defaults"]>>(
    "SELECT revision,entries FROM website_sidebar_defaults WHERE department_id=$1", [departmentId]);
  return { elements, groups, defaults: defaults ?? null };
}

export async function inspectWebsiteSidebar(db: Db, departmentId: string) {
  const { rows: [counts] } = await db.query<{ elements: number; groups: number; defaults: number; bytes: string }>(`
    SELECT (SELECT count(*)::int FROM website_sidebar_elements WHERE department_id=$1) AS elements,
      (SELECT count(*)::int FROM website_sidebar_groups WHERE department_id=$1) AS groups,
      (SELECT count(*)::int FROM website_sidebar_defaults WHERE department_id=$1) AS defaults,
      (COALESCE((SELECT sum(octet_length(to_jsonb(sidebar_row)::text)) FROM website_sidebar_elements sidebar_row WHERE department_id=$1),0)
        + COALESCE((SELECT sum(octet_length(to_jsonb(sidebar_row)::text)) FROM website_sidebar_groups sidebar_row WHERE department_id=$1),0)
        + COALESCE((SELECT sum(octet_length(to_jsonb(sidebar_row)::text)) FROM website_sidebar_defaults sidebar_row WHERE department_id=$1),0))::text AS bytes`, [departmentId]);
  return { recordCount: counts!.elements + counts!.groups + counts!.defaults, metadataBytes: Number(counts!.bytes),
    overLimit: counts!.elements > limit || counts!.groups > limit };
}

export async function hasWebsiteSidebar(db: Db, departmentId: string) {
  const { rows: [found] } = await db.query<{ present: boolean }>(`
    SELECT EXISTS (SELECT 1 FROM website_sidebar_elements WHERE department_id=$1)
       OR EXISTS (SELECT 1 FROM website_sidebar_groups WHERE department_id=$1)
       OR EXISTS (SELECT 1 FROM website_sidebar_defaults WHERE department_id=$1) AS present`, [departmentId]);
  return Boolean(found?.present);
}

export async function restoreWebsiteSidebar(db: Db, departmentId: string, snapshot: WebsiteSidebarSnapshot) {
  await db.query("DELETE FROM website_sidebar_defaults WHERE department_id=$1", [departmentId]);
  await db.query("DELETE FROM website_sidebar_groups WHERE department_id=$1", [departmentId]);
  await db.query("DELETE FROM website_sidebar_elements WHERE department_id=$1", [departmentId]);
  for (const [table, rows] of [["website_sidebar_elements", snapshot.elements], ["website_sidebar_groups", snapshot.groups]] as const) {
    if (!rows.length) continue;
    await db.query(`
      INSERT INTO ${table}(department_id,id,revision,draft,published,published_at)
      SELECT $1,id,revision,draft,published,published_at FROM jsonb_to_recordset($2::jsonb)
        AS item(id uuid,revision integer,draft jsonb,published jsonb,published_at timestamptz)`, [departmentId, JSON.stringify(rows)]);
  }
  if (snapshot.defaults) await db.query(
    "INSERT INTO website_sidebar_defaults(department_id,revision,entries) VALUES($1,$2,$3::jsonb)",
    [departmentId, snapshot.defaults.revision, JSON.stringify(snapshot.defaults.entries)]);
  return snapshot.elements.length + snapshot.groups.length + Number(Boolean(snapshot.defaults));
}
