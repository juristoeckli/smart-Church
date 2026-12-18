import type { PoolClient } from "pg";
import { listWebsiteCalendarNativeLinkTargets, readWebsiteCalendarNativeDetail } from "../church-calendar/website-calendar-public.js";
import { listWebsiteGroupNativeContent, readWebsiteGroupNativeDetail } from "../community/website-groups-public.js";
import { listWebsiteNewsNativeContent, readWebsiteNewsNativeDetail } from "../community-feed/website-news-public.js";
import { isWebsiteNativeContentSelectable } from "./native-content-source.js";
import { normalizeWebsiteNativeTarget, websiteNativeContentHref, type WebsiteNativeContentTarget } from "./native-content-path.js";
import { readEnabledWebsiteDepartment } from "./published-page-reference.js";
import { readPublishedNativeSlug } from "./native-content-slugs.js";

type Db = Pick<PoolClient, "query">;
type Family = "calendar" | "groups" | "news";
type LinkChoice = { target: WebsiteNativeContentTarget; title: string; detail?: string };
type LinkChoices = { items: LinkChoice[]; nextOffset: number | null };

const sourceTables = {
  calendar: "church_calendar_website_settings",
  groups: "community_website_groups_settings",
  news: "community_website_news_settings",
} as const;
const ownerTables = {
  "calendar-imported": "church_calendar_appointments",
  "calendar-manual": "church_calendar_website_manual_appointments",
  "group-linked": "church_groups",
  "group-manual": "community_website_manual_groups",
  "news-imported": "community_posts",
  "news-manual": "community_website_news_manual_articles",
} as const;

function familyFor(target: WebsiteNativeContentTarget): Family {
  if (target.kind.startsWith("calendar-")) return "calendar";
  return target.kind.startsWith("group-") ? "groups" : "news";
}

function targetKey(target: WebsiteNativeContentTarget) {
  return [target.sourceId, target.kind, target.id, target.occurrence].join(":");
}

async function availableTables(client: Db, tables: string[]) {
  const { rows } = await client.query<{ name: string }>(
    "SELECT name FROM unnest($1::text[]) AS requested(name) WHERE to_regclass('public.' || name) IS NOT NULL",
    [tables]);
  return new Set(rows.map(row => row.name));
}

export async function readWebsiteNativeSourceId(client: Db, departmentId: string, family: Family) {
  const table = sourceTables[family];
  if (!(await availableTables(client, [table])).has(table)) return null;
  const { rows: [row] } = await client.query<{ id: string }>(
    `SELECT page_id AS id FROM ${table} WHERE department_id=$1`, [departmentId]);
  return row?.id ?? null;
}

export async function listWebsiteNativeLinkTargets(
  client: PoolClient, departmentId: string, family: Family, q: string, offset: number,
): Promise<LinkChoices> {
  const sourceId = await readWebsiteNativeSourceId(client, departmentId, family);
  if (!sourceId) return { items: [], nextOffset: null };
  if (family === "calendar") return listWebsiteCalendarNativeLinkTargets(client, departmentId, sourceId, q, offset);
  const result = family === "groups" ? await listWebsiteGroupNativeContent(client, departmentId, q, offset)
    : await listWebsiteNewsNativeContent(client, departmentId, q, offset);
  return { items: result.items.map(item => ({
    title: item.title, target: { sourceId, kind: item.kind, id: item.id, occurrence: null },
  })), nextOffset: result.nextOffset };
}

/** Retained unavailable refs remain dormant, but never allow an ID that belongs to a different department. */
export async function nativeLinkTargetsAreForeign(client: Db, departmentId: string, targets: readonly WebsiteNativeContentTarget[]): Promise<boolean> {
  if (!targets.length) return false;
  const ownerChecks = Object.entries(ownerTables).map(([kind, table]) => ({
    table, column: "id", ids: targets.filter(target => target.kind === kind).map(target => target.id),
  }));
  const sourceChecks = Object.entries(sourceTables).map(([family, table]) => ({
    table, column: "page_id", ids: targets.filter(target => familyFor(target) === family).map(target => target.sourceId),
  }));
  const checks = [...ownerChecks, ...sourceChecks].filter(check => check.ids.length);
  const available = await availableTables(client, checks.map(check => check.table));
  for (const { table, column, ids } of checks) {
    if (!available.has(table)) continue;
    const { rowCount } = await client.query(
      `SELECT 1 FROM ${table} WHERE department_id<>$1 AND ${column}=ANY($2::uuid[]) LIMIT 1`, [departmentId, ids]);
    if (rowCount) return true;
  }
  return false;
}

async function readCurrentDetail(client: PoolClient, departmentId: string, target: WebsiteNativeContentTarget) {
  const { sourceId, kind, id, occurrence } = target;
  if (kind === "calendar-imported" || kind === "calendar-manual") {
    return readWebsiteCalendarNativeDetail(client, departmentId, sourceId, kind, id, occurrence);
  }
  if (kind === "group-linked" || kind === "group-manual") return readWebsiteGroupNativeDetail(client, departmentId, sourceId, kind, id);
  return readWebsiteNewsNativeDetail(client, departmentId, sourceId, kind, id);
}

export async function nativeLinkTargetsAreScoped(
  client: PoolClient, departmentId: string, targets: readonly WebsiteNativeContentTarget[], previous: readonly WebsiteNativeContentTarget[] = [],
): Promise<boolean> {
  if (await nativeLinkTargetsAreForeign(client, departmentId, targets)) return false;
  const retained = new Set(previous.map(targetKey));
  const checked = new Set<string>();
  const sources = new Map<Family, string | null>();
  for (const target of targets) {
    const normalized = normalizeWebsiteNativeTarget(target.sourceId, target.kind, target.id, target.occurrence);
    if (!normalized || targetKey(normalized) !== targetKey(target)) return false;
    const key = targetKey(target);
    if (retained.has(key) || checked.has(key)) continue;
    const family = familyFor(target);
    if (!sources.has(family)) sources.set(family, await readWebsiteNativeSourceId(client, departmentId, family));
    if (sources.get(family) !== target.sourceId) return false;
    // Imported appointments refer to one actual cached and currently eligible occurrence, not a whole series.
    const selectable = target.kind === "calendar-imported"
      ? Boolean(await readCurrentDetail(client, departmentId, target))
      : await isWebsiteNativeContentSelectable(client, departmentId, target.kind, target.id);
    if (!selectable) return false;
    checked.add(key);
  }
  return true;
}

/** Resolve against live native eligibility, independent of authoring drafts and list presentation limits. */
export async function resolveWebsiteNativeLink(client: PoolClient, departmentId: string, siteId: string, target: WebsiteNativeContentTarget): Promise<string | null> {
  if (await readEnabledWebsiteDepartment(client, siteId) !== departmentId || await readWebsiteNativeSourceId(client, departmentId, familyFor(target)) !== target.sourceId) return null;
  const detail = await readCurrentDetail(client, departmentId, target);
  if (!detail) return null;
  const slug = await readPublishedNativeSlug(client, departmentId, target.kind, target.id);
  return websiteNativeContentHref(siteId, target.sourceId, target.kind, target.id, target.occurrence, slug);
}
