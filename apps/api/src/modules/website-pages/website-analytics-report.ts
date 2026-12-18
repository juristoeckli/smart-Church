import type { PoolClient } from "pg";
import type { WebsiteAnalyticsBreakdown, WebsiteAnalyticsChoice, WebsiteAnalyticsDimensions, WebsiteAnalyticsReport, WebsiteAnalyticsSummary } from "@smart-church/contracts";
import { readWebsiteAnalyticsSettings, validWebsiteAnalyticsTimezone } from "./website-analytics-storage.js";

const dayMs = 86_400_000;
const maxDays = 366;
const filters = ["page", "browser", "device", "os", "country", "referrer"] as const;
const fields = ["start", "end", "timezone", ...filters] as const;
type FilterName = typeof filters[number];
type ReportQuery = Partial<Record<typeof fields[number], string>>;
type Counters = Pick<WebsiteAnalyticsSummary, "pageviews" | "visits" | "visitors" | "bounces"> & { duration_seconds: number };
type CounterRow = { pageviews: string; visits: string; visitors: string; bounces: string; duration_seconds: string };
type Dimension = keyof WebsiteAnalyticsDimensions<unknown>;
type ReportRow = CounterRow & { category: "summary" | "day" | Dimension; key: string; label: string };

function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return false;
  const date = new Date(value + "T00:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function advanceDay(value: string, delta: number) {
  return new Date(Date.parse(value + "T00:00:00Z") + delta * dayMs).toISOString().slice(0, 10);
}

function normalizeQuery(value: unknown): ReportQuery | null {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return null;
  const allowed = new Set<string>(fields);
  const result: ReportQuery = {};
  for (const [key, entry] of Object.entries(value)) {
    if (!allowed.has(key) || typeof entry !== "string" || !entry.length || /[\p{Cc}\p{Cs}]/u.test(entry)) return null;
    if ((key === "start" || key === "end") && !validDate(entry)) return null;
    if (key === "timezone" && entry.length > 100) return null;
    if (filters.includes(key as FilterName) && (entry.length > (key === "referrer" ? 253 : 160) || entry.trim() !== entry)) return null;
    if (key === "page" && entry === "site") return null;
    result[key as keyof ReportQuery] = entry;
  }
  return result;
}

function blankDimensions<T>(): WebsiteAnalyticsDimensions<T> {
  return { pages: [], browsers: [], devices: [], os: [], countries: [], referrers: [] };
}

function summary(row?: CounterRow): WebsiteAnalyticsSummary {
  const counters: Counters = {
    pageviews: Number(row?.pageviews ?? 0),
    visits: Number(row?.visits ?? 0),
    visitors: Number(row?.visitors ?? 0),
    bounces: Number(row?.bounces ?? 0),
    duration_seconds: Number(row?.duration_seconds ?? 0),
  };
  const { duration_seconds, ...counts } = counters;
  return { ...counts, bounceRate: counts.visits ? 100 * counts.bounces / counts.visits : 0,
    averageDurationSeconds: counts.visits ? duration_seconds / counts.visits : 0 };
}

const aggregate = `COALESCE(sum(pageviews),0)::text AS pageviews, COALESCE(sum(visits),0)::text AS visits,
  COALESCE(sum(visitors),0)::text AS visitors, COALESCE(sum(bounces),0)::text AS bounces,
  COALESCE(sum(duration_seconds),0)::text AS duration_seconds`;

function choicesFromBreakdowns(rows: { dimension: Dimension; key: string; label: string }[]) {
  const choices = blankDimensions<WebsiteAnalyticsChoice>();
  for (const { dimension, key, label } of rows) choices[dimension].push({ key, label });
  return choices;
}

/** Date ranges are inclusive local calendar days. Aggregate buckets remain UTC in storage. */
export async function readWebsiteAnalyticsReport(db: PoolClient, departmentId: string, rawQuery: unknown): Promise<WebsiteAnalyticsReport | null> {
  const query = normalizeQuery(rawQuery);
  if (!query) return null;
  const settings = await readWebsiteAnalyticsSettings(db, departmentId);
  const timezone = query.timezone ?? settings.timezone;
  if (!validWebsiteAnalyticsTimezone(timezone)) return null;
  const { rows: [zone] } = await db.query<{ today: string }>(
    "SELECT (transaction_timestamp() AT TIME ZONE name)::date::text AS today FROM pg_timezone_names WHERE name=$1", [timezone],
  );
  if (!zone) return null;
  const end = query.end ?? zone.today;
  const start = query.start ?? advanceDay(end, -(settings.defaultDays - 1));
  if (!validDate(start) || !validDate(end)) return null;
  const daysCount = (Date.parse(end + "T00:00:00Z") - Date.parse(start + "T00:00:00Z")) / dayMs + 1;
  if (daysCount < 1 || daysCount > maxDays) return null;
  const parameters = [departmentId, start, end, timezone, ...filters.map(key => query[key] ?? null)];
  const { rows } = await db.query<ReportRow>(`
    WITH ranged AS MATERIALIZED (
      SELECT * FROM website_analytics_buckets
      WHERE department_id=$1 AND bucket>=($2::date::timestamp AT TIME ZONE $4::text)
        AND bucket<(($3::date+1)::timestamp AT TIME ZONE $4::text)
    ), filtered AS MATERIALIZED (
      SELECT * FROM ranged WHERE ($6::text IS NULL OR browser=$6)
        AND ($7::text IS NULL OR device=$7) AND ($8::text IS NULL OR os=$8)
        AND ($9::text IS NULL OR country=$9) AND ($10::text IS NULL OR referrer=$10)
    ), scoped AS MATERIALIZED (
      SELECT * FROM filtered WHERE page_key=COALESCE($5::text,'site')
    ), page_rows AS MATERIALIZED (
      SELECT * FROM filtered WHERE page_key<>'site' AND ($5::text IS NULL OR page_key=$5)
    ), page_titles AS (
      SELECT DISTINCT ON (page_key) page_key,page_title FROM ranged WHERE page_key<>'site'
      ORDER BY page_key,bucket DESC,page_title
    ), page_totals AS (
      SELECT page_key, ${aggregate} FROM page_rows GROUP BY page_key
    ), dimension_totals AS (
      SELECT dimension.category,dimension.key, ${aggregate} FROM scoped
      CROSS JOIN LATERAL (VALUES ('browsers',browser),('devices',device),('os',os),('countries',country),('referrers',referrer))
        AS dimension(category,key)
      GROUP BY dimension.category,dimension.key
    )
    SELECT 'summary' AS category,'' AS key,'' AS label, ${aggregate} FROM scoped
    UNION ALL
    SELECT 'day', (bucket AT TIME ZONE $4::text)::date::text, '', ${aggregate}
      FROM scoped GROUP BY (bucket AT TIME ZONE $4::text)::date
    UNION ALL
    SELECT 'pages', totals.page_key, COALESCE(NULLIF(titles.page_title,''),totals.page_key),
      totals.pageviews,totals.visits,totals.visitors,totals.bounces,totals.duration_seconds
      FROM page_totals totals LEFT JOIN page_titles titles USING(page_key)
    UNION ALL
    SELECT category,key,key,pageviews,visits,visitors,bounces,duration_seconds FROM dimension_totals
  `, parameters);
  const { rows: choices } = await db.query<{ dimension: Dimension; key: string; label: string }>(`
    WITH ranged AS MATERIALIZED (
      SELECT * FROM website_analytics_buckets
      WHERE department_id=$1 AND bucket>=($2::date::timestamp AT TIME ZONE $4::text)
        AND bucket<(($3::date+1)::timestamp AT TIME ZONE $4::text)
    ), page_titles AS (
      SELECT DISTINCT ON (page_key) page_key,page_title FROM ranged WHERE page_key<>'site'
      ORDER BY page_key,bucket DESC,page_title
    )
    SELECT 'pages' AS dimension,page_key AS key,COALESCE(NULLIF(page_title,''),page_key) AS label FROM page_titles
    UNION ALL
    SELECT DISTINCT dimensions.dimension,dimensions.key,dimensions.key AS label FROM ranged
      CROSS JOIN LATERAL (VALUES ('browsers',browser),('devices',device),('os',os),('countries',country),('referrers',referrer))
        AS dimensions(dimension,key)
    ORDER BY dimension,label,key
  `, parameters.slice(0, 4));
  const breakdowns = blankDimensions<WebsiteAnalyticsBreakdown>();
  const days = new Map<string, WebsiteAnalyticsSummary>();
  let totals = summary();
  for (const row of rows) {
    if (row.category === "summary") totals = summary(row);
    else if (row.category === "day") days.set(row.key, summary(row));
    else breakdowns[row.category].push({ key: row.key, label: row.label, ...summary(row) });
  }
  for (const entries of Object.values(breakdowns)) entries.sort((a, b) => b.pageviews - a.pageviews || b.visits - a.visits || a.label.localeCompare(b.label) || a.key.localeCompare(b.key));
  const series = Array.from({ length: daysCount }, (_, index) => {
    const date = advanceDay(start, index);
    return { date, ...(days.get(date) ?? summary()) };
  });
  return { start, end, timezone, summary: totals, days: series, breakdowns, choices: choicesFromBreakdowns(choices) };
}
