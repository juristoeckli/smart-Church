import type { PoolClient } from "pg";
import { hasWebsiteContentImages, inspectWebsiteContentImages, normalizeWebsiteContentImageSnapshot,
  readWebsiteContentImageSnapshot, restoreWebsiteContentImages, type WebsiteContentImageSnapshotRow } from "../../website-content-image.js";

type Db = Pick<PoolClient, "query">;
const table = "community_website_news_images" as const;
export const feedWebsiteNewsImageVersion = 26;
const invalid = "The Community Feed Website News image snapshot is invalid.";
const foreign = "The Website News image snapshot references content at another location.";

export function websiteNewsImagesFromSnapshot(input: unknown): WebsiteContentImageSnapshotRow[] {
  const snapshot = input as { version?: unknown; sourceDepartmentId?: unknown; websiteNewsImages?: unknown; posts?: unknown; websiteNewsManual?: unknown } | null | undefined;
  if (!(Number(snapshot?.version) >= feedWebsiteNewsImageVersion)) {
    if (snapshot?.websiteNewsImages !== undefined) throw new Error(invalid);
    return [];
  }
  const departmentId = snapshot?.sourceDepartmentId;
  if (typeof departmentId !== "string") throw new Error(invalid);
  const rows = normalizeWebsiteContentImageSnapshot(snapshot?.websiteNewsImages, departmentId, ["imported", "manual"]);
  const owners = (value: unknown) => new Set(Array.isArray(value) ? value.filter(row =>
    row && row.department_id === departmentId && typeof row.id === "string").map(row => row.id) : []);
  const imported = owners(snapshot?.posts);
  const manual = owners(snapshot?.websiteNewsManual);
  if (rows.some(row => !(row.item_kind === "imported" ? imported : manual).has(row.item_id))) throw new Error(invalid);
  return rows;
}

export function hasWebsiteNewsImages(db: Db, departmentId: string) {
  return hasWebsiteContentImages(db, table, departmentId);
}

export function inspectWebsiteNewsImages(db: Db, departmentId: string) {
  return inspectWebsiteContentImages(db, table, departmentId);
}

export function loadWebsiteNewsImages(db: Db, departmentId: string) {
  return readWebsiteContentImageSnapshot(db, table, departmentId);
}

export async function protectWebsiteNewsImages(db: Db, departmentId: string, input: unknown, rows = websiteNewsImagesFromSnapshot(input)) {
  if (!(Number((input as {version?: unknown} | null | undefined)?.version) >= feedWebsiteNewsImageVersion)
    && await hasWebsiteNewsImages(db, departmentId)) throw new Error("The incoming Community Feed snapshot omits existing Website News images.");
  const imported = rows.filter(row => row.item_kind === "imported").map(row => row.item_id);
  const manual = rows.filter(row => row.item_kind === "manual").map(row => row.item_id);
  if (!imported.length && !manual.length) return;
  const result = await db.query(`
    SELECT 1 FROM community_posts WHERE department_id<>$1 AND id=ANY($2::uuid[])
    UNION ALL
    SELECT 1 FROM community_website_news_manual_articles WHERE department_id<>$1 AND id=ANY($3::uuid[])
    LIMIT 1`, [departmentId, imported, manual]);
  if (result.rowCount) throw new Error(foreign);
}

export function restoreWebsiteNewsImages(db: Db, departmentId: string, rows: WebsiteContentImageSnapshotRow[]) {
  return restoreWebsiteContentImages(db, table, departmentId, rows);
}
