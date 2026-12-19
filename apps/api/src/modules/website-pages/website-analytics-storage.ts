import type { PoolClient } from "pg";
import { maxRevision, websitePageRevision } from "./model.js";

type Db = Pick<PoolClient, "query">;

export type WebsiteAnalyticsSettings = { revision: number; enabled: boolean; timezone: string; defaultDays: number };
export const defaultWebsiteAnalyticsSettings: Readonly<WebsiteAnalyticsSettings> = { revision: 0, enabled: true, timezone: "UTC", defaultDays: 30 };
export const websiteAnalyticsDefaultDays = [7, 30, 90, 365] as const;
type SaveResult = { status: 200; body: WebsiteAnalyticsSettings } | { status: 400 | 409; body: { error: string } };

const invalid = { error: "Enter valid website analytics settings." };
const stale = { error: "Website analytics settings changed. Reload before saving." };

function exactFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

export function validWebsiteAnalyticsTimezone(value: unknown): value is string {
  if (typeof value !== "string" || value.length > 80 || !/^[A-Za-z0-9_+/-]+$/.test(value)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

export async function readWebsiteAnalyticsSettings(db: Db, departmentId: string): Promise<WebsiteAnalyticsSettings> {
  const { rows: [settings] } = await db.query<WebsiteAnalyticsSettings>(
    'SELECT revision,enabled,timezone,default_days AS "defaultDays" FROM website_analytics_settings WHERE department_id=$1', [departmentId]);
  return settings ?? { ...defaultWebsiteAnalyticsSettings };
}

async function writeSettings(db: Db, departmentId: string, previous: WebsiteAnalyticsSettings, next: Omit<WebsiteAnalyticsSettings, "revision">) {
  const { rows: [saved] } = previous.revision
    ? await db.query<WebsiteAnalyticsSettings>(`UPDATE website_analytics_settings SET revision=revision+1,enabled=$3,timezone=$4,default_days=$5
      WHERE department_id=$1 AND revision=$2 RETURNING revision,enabled,timezone,default_days AS "defaultDays"`,
      [departmentId, previous.revision, next.enabled, next.timezone, next.defaultDays])
    : await db.query<WebsiteAnalyticsSettings>(`INSERT INTO website_analytics_settings(department_id,revision,enabled,timezone,default_days)
      VALUES($1,1,$2,$3,$4) ON CONFLICT DO NOTHING RETURNING revision,enabled,timezone,default_days AS "defaultDays"`,
      [departmentId, next.enabled, next.timezone, next.defaultDays]);
  return saved ?? null;
}

function validExpectedRevision(value: unknown): value is number {
  return value === 0 || websitePageRevision(value);
}

export async function saveWebsiteAnalyticsSettings(db: Db, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, ["expectedRevision", "enabled", "timezone", "defaultDays"])
    || !validExpectedRevision(body.expectedRevision) || typeof body.enabled !== "boolean"
    || !validWebsiteAnalyticsTimezone(body.timezone) || typeof body.defaultDays !== "number"
    || !websiteAnalyticsDefaultDays.some(value => value === body.defaultDays)) return { status: 400, body: invalid };
  const previous = await readWebsiteAnalyticsSettings(db, departmentId);
  if (previous.revision !== body.expectedRevision) return { status: 409, body: stale };
  const { rows: [zone] } = await db.query<{ valid: boolean }>("SELECT EXISTS(SELECT 1 FROM pg_timezone_names WHERE name=$1) AS valid", [body.timezone]);
  if (!zone?.valid) return { status: 400, body: invalid };
  const next = { enabled: body.enabled, timezone: body.timezone, defaultDays: body.defaultDays };
  if (previous.enabled === next.enabled && previous.timezone === next.timezone && previous.defaultDays === next.defaultDays) return { status: 200, body: previous };
  if (previous.revision >= maxRevision) return { status: 409, body: stale };
  const saved = await writeSettings(db, departmentId, previous, next);
  return saved ? { status: 200, body: saved } : { status: 409, body: stale };
}

/** Clear only the authorized location's aggregate rows and advance revision to invalidate in-memory sessions. */
export async function clearWebsiteAnalytics(db: Db, departmentId: string, body: unknown): Promise<SaveResult> {
  if (!exactFields(body, ["expectedRevision", "confirm"]) || !validExpectedRevision(body.expectedRevision) || body.confirm !== true) return { status: 400, body: invalid };
  const previous = await readWebsiteAnalyticsSettings(db, departmentId);
  if (previous.revision !== body.expectedRevision || previous.revision >= maxRevision) return { status: 409, body: stale };
  const saved = await writeSettings(db, departmentId, previous, previous);
  if (!saved) return { status: 409, body: stale };
  await db.query("DELETE FROM website_analytics_buckets WHERE department_id=$1", [departmentId]);
  return { status: 200, body: saved };
}

export type WebsiteAnalyticsDimensions = { browser: string; os: string; device: string; country: string; referrer: string };
export type WebsiteAnalyticsDelta = WebsiteAnalyticsDimensions & {
  bucket: string; page_key: string; page_title: string; pageviews: number; visits: number; visitors: number; bounces: number; duration_seconds: number;
};

export async function applyWebsiteAnalyticsDeltas(db: Db, departmentId: string, deltas: readonly WebsiteAnalyticsDelta[]) {
  // Positive event counters are upserted. Historical bounce corrections and duration updates
  // only adjust existing buckets, so a reset on another server cannot recreate old visits.
  const entries = deltas.filter(delta => delta.pageviews || delta.visits || delta.visitors);
  const corrections = deltas.filter(delta => delta.bounces < 0 || delta.duration_seconds > 0);
  const fields = "bucket timestamptz,page_key text,page_title text,browser text,os text,device text,country text,referrer text,pageviews bigint,visits bigint,visitors bigint,bounces bigint,duration_seconds bigint";
  if (entries.length) await db.query(`
    INSERT INTO website_analytics_buckets(department_id,bucket,page_key,page_title,browser,os,device,country,referrer,pageviews,visits,visitors,bounces,duration_seconds)
    SELECT $1,bucket,page_key,page_title,browser,os,device,country,referrer,pageviews,visits,visitors,GREATEST(bounces,0),0
    FROM jsonb_to_recordset($2::jsonb) AS delta(${fields})
    ON CONFLICT(department_id,bucket,page_key,browser,os,device,country,referrer) DO UPDATE SET
      page_title=EXCLUDED.page_title,pageviews=website_analytics_buckets.pageviews+EXCLUDED.pageviews,
      visits=website_analytics_buckets.visits+EXCLUDED.visits,visitors=website_analytics_buckets.visitors+EXCLUDED.visitors,
      bounces=website_analytics_buckets.bounces+EXCLUDED.bounces`, [departmentId, JSON.stringify(entries)]);
  if (corrections.length) await db.query(`
    UPDATE website_analytics_buckets bucket SET bounces=GREATEST(0,bucket.bounces+LEAST(delta.bounces,0)),
      duration_seconds=bucket.duration_seconds+delta.duration_seconds
    FROM jsonb_to_recordset($2::jsonb) AS delta(${fields})
    WHERE bucket.department_id=$1 AND bucket.bucket=delta.bucket AND bucket.page_key=delta.page_key
      AND bucket.browser=delta.browser AND bucket.os=delta.os AND bucket.device=delta.device
      AND bucket.country=delta.country AND bucket.referrer=delta.referrer AND bucket.visits>0`,
    [departmentId, JSON.stringify(corrections)]);
}
