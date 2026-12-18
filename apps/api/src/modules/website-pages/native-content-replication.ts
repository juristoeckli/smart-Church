import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { normalizeWebsitePageId, websitePageRevision } from "./model.js";
import { isWebsiteNativeContentKind, type WebsiteNativeContentKind } from "./native-content-path.js";
import { normalizeWebsiteNativePresentation, type WebsiteNativePresentation } from "./native-content-presentation.js";
import type { WebsiteSidebarSnapshot } from "./sidebar-replication.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteNativePresentationSnapshot = {
  department_id: string; kind: WebsiteNativeContentKind; content_id: string; revision: number;
  draft: WebsiteNativePresentation; published: WebsiteNativePresentation | null; published_at: string | null;
};

const invalid = "The Website Pages native content presentation snapshot is invalid.";
const foreign = "The Website Pages native content presentation references content at another location.";
export const maxNativePresentationSnapshotRecords = 100_000;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)
    || value.startsWith("0000-")) return false;
  const millis = value.slice(0, 23) + "Z";
  const date = new Date(millis);
  return Number.isFinite(date.getTime()) && date.toISOString() === millis;
}

export function normalizeWebsiteNativePresentations(
  input: unknown, departmentId: string, sidebar: WebsiteSidebarSnapshot, allowDescription: boolean,
): WebsiteNativePresentationSnapshot[] {
  if (!Array.isArray(input) || input.length > maxNativePresentationSnapshotRecords) throw new Error(invalid);
  const fields = ["department_id", "kind", "content_id", "revision", "draft", "published", "published_at"];
  const elementIds = new Set(sidebar.elements.map(row => row.id));
  const groupIds = new Set(sidebar.groups.map(row => row.id));
  const ids = new Set<string>();
  const rows: WebsiteNativePresentationSnapshot[] = [];
  for (const row of input) {
    if (!record(row) || Object.keys(row).length !== fields.length || !fields.every(field => Object.hasOwn(row, field))
      || row.department_id !== departmentId || !isWebsiteNativeContentKind(row.kind)
      || typeof row.content_id !== "string" || normalizeWebsitePageId(row.content_id) !== row.content_id
      || !websitePageRevision(row.revision)) throw new Error(invalid);
    const key = row.kind + ":" + row.content_id;
    if (ids.has(key)) throw new Error(invalid);
    ids.add(key);
    const draft = normalizeWebsiteNativePresentation(row.draft);
    const published = row.published === null ? null : normalizeWebsiteNativePresentation(row.published);
    if (!draft || !isDeepStrictEqual(row.draft, draft) || !isDeepStrictEqual(row.published, published)
      || (published ? !validTime(row.published_at) : row.published_at !== null)) throw new Error(invalid);
    for (const presentation of [draft, published]) {
      if (!allowDescription && presentation?.description !== undefined) throw new Error(invalid);
      if (presentation?.sidebar?.entries.some(entry => !(entry.kind === "element" ? elementIds : groupIds).has(entry.id))) throw new Error(invalid);
    }
    rows.push({ department_id: departmentId, kind: row.kind, content_id: row.content_id,
      revision: row.revision, draft, published, published_at: row.published_at as string | null });
  }
  return rows.sort((left, right) => left.kind.localeCompare(right.kind) || left.content_id.localeCompare(right.content_id));
}

const targetTables: Record<WebsiteNativeContentKind, string> = {
  "calendar-imported": "church_calendar_appointments",
  "calendar-manual": "church_calendar_website_manual_appointments",
  "group-linked": "church_groups",
  "group-manual": "community_website_manual_groups",
  "news-imported": "community_posts",
  "news-manual": "community_website_news_manual_articles",
};

export async function checkWebsiteNativePresentationScope(db: Db, departmentId: string, rows: readonly Pick<WebsiteNativePresentationSnapshot, "kind" | "content_id">[]) {
  const checks = Object.entries(targetTables).map(([kind, table]) => ({
    table, ids: rows.filter(row => row.kind === kind).map(row => row.content_id),
  })).filter(check => check.ids.length);
  if (!checks.length) return;
  const { rows: tables } = await db.query<{ name: string }>(`
    SELECT name FROM unnest($1::text[]) AS requested(name) WHERE to_regclass('public.' || name) IS NOT NULL`,
    [checks.map(check => check.table)]);
  const available = new Set(tables.map(row => row.name));
  for (const { table, ids } of checks) {
    if (!available.has(table)) continue;
    const { rowCount } = await db.query(`SELECT 1 FROM ${table} WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1`,
      [departmentId, ids]);
    if (rowCount) throw new Error(foreign);
  }
}

/** Deleted targets remain dormant, but reject any matching record supplied for another location. */
export function checkWebsiteNativePresentationDependencies(
  rows: readonly Pick<WebsiteNativePresentationSnapshot, "kind" | "content_id">[], sourceDepartmentId: string, dependencies: ReadonlyMap<string, unknown>,
) {
  if (!rows.length) return;
  const core = dependencies.get("core-site");
  const calendar = dependencies.get("church-calendar");
  const community = dependencies.get("community");
  const feed = dependencies.get("community-feed");
  const coreTables = record(core) && record(core.tables) ? core.tables : {};
  const checks = [
    { kind: "calendar-imported", source: calendar, field: "appointments", key: "id" },
    { kind: "calendar-manual", source: calendar, field: "websiteManualAppointments", key: "id" },
    { kind: "group-linked", source: coreTables, field: "church_groups", key: "id" },
    { kind: "group-manual", source: community, field: "websiteManualGroups", key: "id" },
    { kind: "news-imported", source: feed, field: "posts", key: "id" },
    { kind: "news-imported", source: record(feed) ? feed.websiteNews : null, field: "posts", key: "post_id" },
    { kind: "news-manual", source: feed, field: "websiteNewsManual", key: "id" },
  ];
  for (const { kind, source, field, key } of checks) {
    if (!record(source)) continue;
    const targets = new Set(rows.filter(row => row.kind === kind).map(row => row.content_id));
    if (!targets.size) continue;
    if (Object.hasOwn(source, "sourceDepartmentId") && source.sourceDepartmentId !== sourceDepartmentId) throw new Error(foreign);
    const values = source[field];
    if (Array.isArray(values) && values.some(row => record(row) && typeof row[key] === "string" && targets.has(row[key])
      && Object.hasOwn(row, "department_id") && row.department_id !== sourceDepartmentId)) throw new Error(foreign);
  }
}

export async function loadWebsiteNativePresentations(db: Db, departmentId: string) {
  const { rows } = await db.query<WebsiteNativePresentationSnapshot>(`
    SELECT department_id,kind,content_id,revision,draft,published,
      to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at
      FROM website_native_content_presentation WHERE department_id=$1 ORDER BY kind,content_id`, [departmentId]);
  return rows;
}

export async function inspectWebsiteNativePresentations(db: Db, departmentId: string) {
  const { rows: [counts] } = await db.query<{ recordCount: number; metadataBytes: string }>(`
    SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(presentation)::text)),0)::text AS "metadataBytes"
      FROM website_native_content_presentation presentation WHERE department_id=$1`, [departmentId]);
  return { recordCount: counts!.recordCount, metadataBytes: Number(counts!.metadataBytes) };
}

export async function hasWebsiteNativeDescriptions(db: Db, departmentId: string) {
  const { rowCount } = await db.query(`SELECT 1 FROM website_native_content_presentation
    WHERE department_id=$1 AND (draft ? 'description' OR published ? 'description') LIMIT 1`, [departmentId]);
  return rowCount === 1;
}

export async function hasWebsiteNativePresentations(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM website_native_content_presentation WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

export async function restoreWebsiteNativePresentations(db: Db, departmentId: string, rows: WebsiteNativePresentationSnapshot[]) {
  await db.query("DELETE FROM website_native_content_presentation WHERE department_id=$1", [departmentId]);
  if (!rows.length) return;
  await db.query(`
    INSERT INTO website_native_content_presentation(department_id,kind,content_id,revision,draft,published,published_at)
    SELECT $1,kind,content_id,revision,draft,published,published_at FROM jsonb_to_recordset($2::jsonb)
      AS presentation(kind text,content_id uuid,revision integer,draft jsonb,published jsonb,published_at timestamptz)`,
    [departmentId, JSON.stringify(rows)]);
}
