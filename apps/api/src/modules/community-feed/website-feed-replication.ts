import type { PoolClient } from "pg";
import { feedWebsiteEmbedVersion, isWebsiteFeedLabel, websiteFeedLimits } from "./website-feed-settings.js";

type Db = Pick<PoolClient, "query">;
type WebsiteFeed = {
  id: string;
  department_id: string;
  label: string;
  group_ids: string[];
  max_posts: number;
  token_hash: string;
  is_enabled: boolean;
  created_at: string;
  updated_at: string;
};

const maxWebsiteFeeds = 100_000;
export const websiteFeedRequiresSource = "Community Feed website feeds require their source location in the Core site snapshot.";

function uuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function timestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value.slice(0, 23) + "Z";
}

function validFeed(value: unknown): value is WebsiteFeed {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 9) return false;
  const row = value as Partial<WebsiteFeed>;
  return uuid(row.id) && uuid(row.department_id) && isWebsiteFeedLabel(row.label)
    && Array.isArray(row.group_ids) && row.group_ids.length <= websiteFeedLimits.groups && row.group_ids.every(uuid)
    && new Set(row.group_ids).size === row.group_ids.length
    && typeof row.max_posts === "number" && Number.isInteger(row.max_posts) && row.max_posts >= 1 && row.max_posts <= websiteFeedLimits.posts
    && typeof row.token_hash === "string" && /^[0-9a-f]{64}$/.test(row.token_hash)
    && typeof row.is_enabled === "boolean" && timestamp(row.created_at) && timestamp(row.updated_at)
    && row.updated_at >= row.created_at;
}

export function websiteFeedsFromSnapshot(input: unknown): WebsiteFeed[] {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; websiteFeeds?: unknown } | null | undefined;
  const rows = snapshot?.websiteFeeds;
  if (!(Number(snapshot?.version) >= feedWebsiteEmbedVersion)) {
    if (rows !== undefined) throw new Error("The older Community Feed snapshot contains unsupported website feeds.");
    return [];
  }
  if (!uuid(snapshot?.sourceDepartmentId) || !Array.isArray(rows) || rows.length > maxWebsiteFeeds || !rows.every(validFeed)
    || rows.some(row => row.department_id !== snapshot.sourceDepartmentId)
    || new Set(rows.map(row => row.id)).size !== rows.length
    || new Set(rows.map(row => row.token_hash)).size !== rows.length) {
    throw new Error("The Community Feed website feed snapshot is invalid.");
  }
  return rows;
}

export function assertWebsiteFeedSnapshotDependencies(input: unknown, dependencies: ReadonlyMap<string, unknown>) {
  const feeds = websiteFeedsFromSnapshot(input);
  if (!feeds.length) return;
  const source = dependencies.get("core-site") as { sourceDepartmentId?: unknown } | null | undefined;
  if (source?.sourceDepartmentId !== feeds[0].department_id) throw new Error(websiteFeedRequiresSource);
}

export async function loadWebsiteFeeds(db: Db, departmentId: string) {
  return (await db.query<WebsiteFeed>(
    `SELECT id,department_id,label,group_ids,max_posts,token_hash,is_enabled,
            to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
            to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
       FROM community_website_feeds WHERE department_id=$1 ORDER BY id`, [departmentId],
  )).rows;
}

export async function hasWebsiteFeeds(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_website_feeds WHERE department_id=$1 LIMIT 1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectWebsiteFeeds(db: Db, departmentId: string, input: unknown) {
  websiteFeedsFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedWebsiteEmbedVersion) && await hasWebsiteFeeds(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing website feeds.");
  }
}

export async function restoreWebsiteFeeds(db: Db, departmentId: string, feeds: WebsiteFeed[]) {
  await db.query("DELETE FROM community_website_feeds WHERE department_id=$1", [departmentId]);
  for (let first = 0; first < feeds.length; first += 500) {
    await db.query(
      `INSERT INTO community_website_feeds(id,department_id,label,group_ids,max_posts,token_hash,is_enabled,created_at,updated_at)
       SELECT id,$1,label,group_ids,max_posts,token_hash,is_enabled,created_at,updated_at
         FROM jsonb_to_recordset($2::jsonb) AS feed(id uuid,label text,group_ids uuid[],max_posts integer,
           token_hash text,is_enabled boolean,created_at timestamptz,updated_at timestamptz)`,
      [departmentId, JSON.stringify(feeds.slice(first, first + 500))],
    );
  }
}
