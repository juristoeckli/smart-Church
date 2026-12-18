import type { PoolClient } from "pg";
import { websitePageRevision } from "./model.js";
import { isWebsiteAnalyticsPageKey, isWebsiteAnalyticsReferrer } from "./website-analytics-collect.js";
import { validWebsiteAnalyticsTimezone, websiteAnalyticsDefaultDays } from "./website-analytics-storage.js";

type Db = Pick<PoolClient, "query">;
type Settings = { department_id: string; revision: number; enabled: boolean; timezone: string; default_days: number };
type Bucket = {
  department_id: string; bucket: string; page_key: string; page_title: string;
  browser: string; os: string; device: string; country: string; referrer: string;
  pageviews: string; visits: string; visitors: string; bounces: string; duration_seconds: string;
};
export type WebsiteAnalyticsSnapshot = { settings: Settings | null; buckets: Bucket[] };
export const emptyWebsiteAnalyticsSnapshot: WebsiteAnalyticsSnapshot = { settings: null, buckets: [] };
export const maxWebsiteAnalyticsSnapshotRecords = 100_000;
const invalid = "The Website Pages analytics snapshot is invalid.";
const browsers = new Set(["Chrome", "Edge", "Firefox", "Safari", "Opera", "Other", "Unknown"]);
const systems = new Set(["Windows", "macOS", "iOS", "Android", "Linux", "ChromeOS", "Other", "Unknown"]);
const devices = new Set(["desktop", "mobile", "tablet", "unknown"]);
const counters = ["pageviews", "visits", "visitors", "bounces", "duration_seconds"] as const;
const maxBigint = 9223372036854775807n;

function exactFields(value: unknown, fields: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function validBucketTime(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:(?:00|15|30|45):00\.000Z$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString() === value;
}

function validCounter(value: unknown): value is string {
  return typeof value === "string" && /^(0|[1-9]\d{0,18})$/.test(value) && BigInt(value) <= maxBigint;
}

function bucketKey(row: Bucket) {
  return JSON.stringify([row.bucket, row.page_key, row.browser, row.os, row.device, row.country, row.referrer]);
}
function compareBuckets(left: Bucket, right: Bucket) {
  return bucketKey(left).localeCompare(bucketKey(right));
}

export function normalizeWebsiteAnalyticsSnapshot(input: unknown, departmentId: string): WebsiteAnalyticsSnapshot {
  if (!exactFields(input, ["settings", "buckets"]) || !Array.isArray(input.buckets)
    || input.buckets.length > maxWebsiteAnalyticsSnapshotRecords) throw new Error(invalid);
  let settings: Settings | null = null;
  if (input.settings !== null) {
    const row = input.settings;
    if (!exactFields(row, ["department_id", "revision", "enabled", "timezone", "default_days"]) || row.department_id !== departmentId
      || !websitePageRevision(row.revision) || typeof row.enabled !== "boolean" || !validWebsiteAnalyticsTimezone(row.timezone)
      || typeof row.default_days !== "number" || !websiteAnalyticsDefaultDays.some(days => days === row.default_days)) throw new Error(invalid);
    settings = { department_id: departmentId, revision: row.revision, enabled: row.enabled, timezone: row.timezone, default_days: row.default_days };
  }
  const fields = ["department_id", "bucket", "page_key", "page_title", "browser", "os", "device", "country", "referrer", ...counters];
  const seen = new Set<string>();
  const buckets: Bucket[] = [];
  for (const row of input.buckets) {
    if (!exactFields(row, fields) || row.department_id !== departmentId || !validBucketTime(row.bucket) || !isWebsiteAnalyticsPageKey(row.page_key)
      || typeof row.page_title !== "string" || Array.from(row.page_title).length > 200 || /[\p{Cc}\p{Cs}]/u.test(row.page_title)
      || (row.page_key === "site" && row.page_title !== "")
      || typeof row.browser !== "string" || !browsers.has(row.browser) || typeof row.os !== "string" || !systems.has(row.os)
      || typeof row.device !== "string" || !devices.has(row.device) || typeof row.country !== "string" || !/^(?:unknown|[A-Z]{2})$/.test(row.country)
      || !isWebsiteAnalyticsReferrer(row.referrer) || !counters.every(key => validCounter(row[key]))) throw new Error(invalid);
    const bucket = row as Bucket;
    if (BigInt(bucket.bounces) > BigInt(bucket.visits)) throw new Error(invalid);
    const key = bucketKey(bucket);
    if (seen.has(key)) throw new Error(invalid);
    seen.add(key);
    buckets.push(bucket);
  }
  return { settings, buckets: buckets.sort(compareBuckets) };
}

export async function loadWebsiteAnalyticsSnapshot(db: Db, departmentId: string): Promise<WebsiteAnalyticsSnapshot> {
  const { rows: [settings] } = await db.query<Settings>(
    "SELECT department_id,revision,enabled,timezone,default_days FROM website_analytics_settings WHERE department_id=$1", [departmentId]);
  const { rows: buckets } = await db.query<Bucket>(`
    SELECT department_id,to_char(bucket AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS bucket,
      page_key,page_title,browser,os,device,country,referrer,
      pageviews::text,visits::text,visitors::text,bounces::text,duration_seconds::text
    FROM website_analytics_buckets WHERE department_id=$1`, [departmentId]);
  return { settings: settings ?? null, buckets: buckets.sort(compareBuckets) };
}

export async function inspectWebsiteAnalyticsSnapshot(db: Db, departmentId: string) {
  const { rows: [summary] } = await db.query<{ buckets: number; settings: number; bytes: string }>(`
    SELECT count(*)::int AS buckets,
      (SELECT count(*)::int FROM website_analytics_settings WHERE department_id=$1) AS settings,
      (COALESCE(SUM(octet_length(to_jsonb(bucket)::text)+32),0) +
        COALESCE((SELECT octet_length(to_jsonb(s)::text) FROM website_analytics_settings s WHERE department_id=$1),0))::text AS bytes
    FROM website_analytics_buckets bucket WHERE department_id=$1`, [departmentId]);
  return { recordCount: summary!.buckets + summary!.settings, bucketCount: summary!.buckets, metadataBytes: Number(summary!.bytes) };
}

export async function hasWebsiteAnalyticsState(db: Db, departmentId: string) {
  const { rowCount } = await db.query(`SELECT 1 FROM website_analytics_settings WHERE department_id=$1
    UNION ALL SELECT 1 FROM website_analytics_buckets WHERE department_id=$1 LIMIT 1`, [departmentId]);
  return rowCount === 1;
}

export async function restoreWebsiteAnalyticsSnapshot(db: Db, departmentId: string, snapshot: WebsiteAnalyticsSnapshot) {
  await db.query("DELETE FROM website_analytics_buckets WHERE department_id=$1", [departmentId]);
  await db.query("DELETE FROM website_analytics_settings WHERE department_id=$1", [departmentId]);
  if (snapshot.settings) {
    const settings = snapshot.settings;
    await db.query(`INSERT INTO website_analytics_settings(department_id,revision,enabled,timezone,default_days)
      VALUES($1,$2,$3,$4,$5)`, [departmentId, settings.revision, settings.enabled, settings.timezone, settings.default_days]);
  }
  if (!snapshot.buckets.length) return;
  await db.query(`INSERT INTO website_analytics_buckets(department_id,bucket,page_key,page_title,browser,os,device,country,referrer,pageviews,visits,visitors,bounces,duration_seconds)
    SELECT $1,bucket,page_key,page_title,browser,os,device,country,referrer,pageviews,visits,visitors,bounces,duration_seconds
    FROM jsonb_to_recordset($2::jsonb) AS entry(bucket timestamptz,page_key text,page_title text,browser text,os text,device text,
      country text,referrer text,pageviews bigint,visits bigint,visitors bigint,bounces bigint,duration_seconds bigint)`,
  [departmentId, JSON.stringify(snapshot.buckets)]);
}
