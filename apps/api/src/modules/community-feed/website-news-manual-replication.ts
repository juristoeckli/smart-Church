import type { PoolClient } from "pg";
import { publicHttpsUrl } from "../church-calendar/website-calendar-occurrences.js";
import { websiteNewsFromSnapshot } from "./website-news-replication.js";

type Db = Pick<PoolClient, "query">;
type ManualArticle = {
  department_id: string; id: string; revision: number; title: string; summary: string; body: string;
  url: string | null; tag_ids: string[]; publish_at: string | null; unpublish_at: string | null;
};

export const feedWebsiteNewsManualVersion = 25;
const invalid = "The Community Feed standalone Website News snapshot has invalid or duplicate articles.";
const foreignTags = "The standalone Website News snapshot references topics at another location.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const utcPattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utc = (column: string) => `to_char(${column} AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;

function isId(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function isText(value: unknown, min: number, max: number, multiline = false) {
  return typeof value === "string" && value.trim() === value && [...value].length >= min && [...value].length <= max
    && !/\p{Cc}/u.test(multiline ? value.replace(/[\t\n]/g, "") : value);
}

function isTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !utcPattern.test(value) || value.startsWith("0000-")) return false;
  const millis = value.slice(0, 23) + "Z";
  const parsed = new Date(millis);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === millis;
}

function isArticle(value: unknown, departmentId: string): value is ManualArticle {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 10) return false;
  const article = value as Record<string, unknown>;
  const { department_id, id, revision, title, summary, body, url, tag_ids, publish_at, unpublish_at } = article;
  return department_id === departmentId && isId(id)
    && typeof revision === "number" && Number.isInteger(revision) && revision >= 1 && revision <= 2_147_483_647
    && isText(title, 1, 160) && isText(summary, 0, 1000, true) && isText(body, 0, 8000, true)
    && (url === null || (typeof url === "string" && url.length <= 2000 && publicHttpsUrl(url) === url))
    && Array.isArray(tag_ids) && tag_ids.length <= 100 && tag_ids.every(isId) && new Set(tag_ids).size === tag_ids.length
    && (publish_at === null || isTimestamp(publish_at))
    && (unpublish_at === null || (isTimestamp(unpublish_at) && typeof publish_at === "string" && publish_at < unpublish_at));
}

export function websiteNewsManualFromSnapshot(input: unknown): ManualArticle[] {
  const source = input as { version?: unknown; sourceDepartmentId?: unknown; websiteNewsManual?: unknown } | null | undefined;
  const data = source?.websiteNewsManual;
  if (!(Number(source?.version) >= feedWebsiteNewsManualVersion)) {
    if (data !== undefined) throw new Error(invalid);
    return [];
  }

  const departmentId = source?.sourceDepartmentId;
  if (!isId(departmentId) || !Array.isArray(data) || data.length > 100_000
    || !data.every(row => isArticle(row, departmentId)) || new Set(data.map(row => row.id)).size !== data.length
    || (data.length && !websiteNewsFromSnapshot(input).settings)) throw new Error(invalid);
  return data;
}

async function verifyTagScope(db: Db, departmentId: string, articles: ManualArticle[]) {
  const ids = [...new Set(articles.flatMap(article => article.tag_ids))];
  if (!ids.length) return;
  // Removed local topics are still present in the editor. Only current same-location public topics can resolve on the site.
  const result = await db.query(
    "SELECT 1 FROM community_website_news_tags WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, ids],
  );
  if (result.rowCount) throw new Error(foreignTags);
}

export async function loadWebsiteNewsManual(db: Db, departmentId: string) {
  const { rows } = await db.query<ManualArticle>(`
    SELECT department_id,id,revision,title,summary,body,url,tag_ids,${utc("publish_at")} AS publish_at,${utc("unpublish_at")} AS unpublish_at
      FROM community_website_news_manual_articles WHERE department_id=$1 ORDER BY id`, [departmentId]);
  await verifyTagScope(db, departmentId, rows);
  return rows;
}

export async function protectWebsiteNewsManual(db: Db, departmentId: string, input: unknown, articles = websiteNewsManualFromSnapshot(input)) {
  if (!(Number((input as { version?: unknown } | null | undefined)?.version) >= feedWebsiteNewsManualVersion)) {
    const stored = await db.query("SELECT 1 FROM community_website_news_manual_articles WHERE department_id=$1 LIMIT 1", [departmentId]);
    if (stored.rowCount) throw new Error("The incoming Community Feed snapshot omits existing standalone Website News articles.");
  }
  await verifyTagScope(db, departmentId, articles);
}

export async function restoreWebsiteNewsManual(db: Db, departmentId: string, articles: ManualArticle[]) {
  await db.query("DELETE FROM community_website_news_manual_articles WHERE department_id=$1", [departmentId]);
  if (!articles.length) return;
  await db.query(`
    INSERT INTO community_website_news_manual_articles(department_id,id,revision,title,summary,body,url,tag_ids,publish_at,unpublish_at)
    SELECT $1,id,revision,title,summary,body,url,tag_ids,publish_at,unpublish_at
      FROM jsonb_to_recordset($2::jsonb) AS article(
        id uuid,revision integer,title text,summary text,body text,url text,tag_ids uuid[],publish_at timestamptz,unpublish_at timestamptz)`,
  [departmentId, JSON.stringify(articles)]);
}
