import type { PoolClient } from "pg";
import { websiteNewsFromSnapshot } from "./website-news-replication.js";

type Db = Pick<PoolClient, "query">;

type WebsiteNewsTagRow = {
  department_id: string;
  id: string;
  revision: number;
  name: string;
  label: string | null;
  slug: string;
  sort_order: number;
  visible: boolean;
};

type WebsiteNewsTagAssignmentRow = {
  department_id: string;
  publication_id: string;
  post_id: string;
  tag_id: string;
};

type WebsiteNewsTagsSnapshot = { tags: WebsiteNewsTagRow[]; assignments: WebsiteNewsTagAssignmentRow[] };

export const feedWebsiteNewsTagVersion = 24;
const invalid = "The Community Feed Website News tag snapshot is invalid.";
const emptyTags: WebsiteNewsTagsSnapshot = { tags: [], assignments: [] };
const maxInt = 2_147_483_647;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/.test(value);
}

function isTagText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0") && value.trim() === value && value.length > 0 && [...value].length <= 120;
}

function isInteger(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isRecord(value: unknown, fields: number): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === fields;
}

export function websiteNewsTagsFromSnapshot(input: unknown): WebsiteNewsTagsSnapshot {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; websiteNewsTags?: unknown } | null | undefined;
  const data = snapshot?.websiteNewsTags;
  if (!(Number(snapshot?.version) >= feedWebsiteNewsTagVersion)) {
    if (data !== undefined) throw new Error(invalid);
    return emptyTags;
  }

  const department = snapshot?.sourceDepartmentId;
  if (!isUuid(department) || !isRecord(data, 2) || !Array.isArray(data.tags) || !Array.isArray(data.assignments)) throw new Error(invalid);
  if (data.tags.length && !websiteNewsFromSnapshot(input).settings) throw new Error(invalid);

  const ids = new Set<string>();
  const slugs = new Set<string>();
  const tags = data.tags.map((row: unknown): WebsiteNewsTagRow => {
    if (!isRecord(row, 8) || row.department_id !== department || !isUuid(row.id) || ids.has(row.id)
      || !isInteger(row.revision, 1, maxInt) || !isTagText(row.name) || (row.label !== null && !isTagText(row.label))
      || typeof row.slug !== "string" || row.slug.length > 60 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(row.slug) || slugs.has(row.slug)
      || !isInteger(row.sort_order, 0, 10_000) || typeof row.visible !== "boolean") throw new Error(invalid);
    ids.add(row.id);
    slugs.add(row.slug);
    return {
      department_id: department, id: row.id, revision: row.revision, name: row.name, label: row.label,
      slug: row.slug, sort_order: row.sort_order, visible: row.visible,
    };
  });

  const seen = new Set<string>();
  const assignments = data.assignments.map((row: unknown): WebsiteNewsTagAssignmentRow => {
    if (!isRecord(row, 4) || row.department_id !== department || !isUuid(row.publication_id) || !isUuid(row.post_id)
      || !isUuid(row.tag_id) || !ids.has(row.tag_id)) throw new Error(invalid);
    const key = row.publication_id + ":" + row.post_id + ":" + row.tag_id;
    if (seen.has(key)) throw new Error(invalid);
    seen.add(key);
    return { department_id: department, publication_id: row.publication_id, post_id: row.post_id, tag_id: row.tag_id };
  });
  return { tags, assignments };
}

export async function loadWebsiteNewsTags(db: Db, departmentId: string): Promise<WebsiteNewsTagsSnapshot> {
  const { rows: tags } = await db.query<WebsiteNewsTagRow>(
    "SELECT department_id,id,revision,name,label,slug,sort_order,visible FROM community_website_news_tags WHERE department_id=$1 ORDER BY id",
    [departmentId],
  );
  const { rows: assignments } = await db.query<WebsiteNewsTagAssignmentRow>(
    "SELECT department_id,publication_id,post_id,tag_id FROM community_website_news_post_tags WHERE department_id=$1 ORDER BY publication_id,post_id,tag_id",
    [departmentId],
  );
  return { tags, assignments };
}

export async function hasWebsiteNewsTags(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM community_website_news_tags WHERE department_id=$1 LIMIT 1", [departmentId]);
  return Boolean(rowCount);
}

export async function protectWebsiteNewsTags(db: Db, departmentId: string, input: unknown) {
  websiteNewsTagsFromSnapshot(input);
  const version = Number((input as { version?: unknown } | null | undefined)?.version);
  if (!(version >= feedWebsiteNewsTagVersion) && await hasWebsiteNewsTags(db, departmentId)) {
    throw new Error("The incoming Community Feed snapshot omits existing Website News tags.");
  }
}

export async function restoreWebsiteNewsTags(db: Db, departmentId: string, { tags, assignments }: WebsiteNewsTagsSnapshot) {
  await db.query("DELETE FROM community_website_news_tags WHERE department_id=$1", [departmentId]);
  if (!tags.length) return;
  await db.query(
    "INSERT INTO community_website_news_tags(department_id,id,revision,name,label,slug,sort_order,visible) " +
    "SELECT $1,id,revision,name,label,slug,sort_order,visible FROM jsonb_to_recordset($2::jsonb) AS tag(" +
    "id uuid,revision integer,name text,label text,slug text,sort_order integer,visible boolean)",
    [departmentId, JSON.stringify(tags)],
  );
  if (!assignments.length) return;
  await db.query(
    "INSERT INTO community_website_news_post_tags(department_id,publication_id,post_id,tag_id) " +
    "SELECT $1,publication_id,post_id,tag_id FROM jsonb_to_recordset($2::jsonb) AS assignment(" +
    "publication_id uuid,post_id uuid,tag_id uuid)",
    [departmentId, JSON.stringify(assignments)],
  );
}
