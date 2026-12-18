import type { PoolClient } from "pg";
import type { WebsitePageContent } from "./model.js";
import { isWebsitePagePasswordHash } from "./password-storage.js";

type Db = Pick<PoolClient, "query">;
type Page = { id: string; draft: WebsitePageContent; published: WebsitePageContent | null };
export type WebsitePagePasswordSnapshot = { department_id: string; page_id: string; draft_hash: string | null; published_hash: string | null };
const invalid = "The Website Pages password snapshot is invalid.";

export function normalizeWebsitePagePasswords(input: unknown, departmentId: string, pages: Page[]): WebsitePagePasswordSnapshot[] {
  if (!Array.isArray(input) || input.length > pages.length) throw new Error(invalid);
  const pageById = new Map(pages.map(page => [page.id, page]));
  const seen = new Set<string>();
  const rows: WebsitePagePasswordSnapshot[] = [];
  for (const row of input) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 4
      || row.department_id !== departmentId || typeof row.page_id !== "string" || seen.has(row.page_id)
      || (row.draft_hash !== null && !isWebsitePagePasswordHash(row.draft_hash))
      || (row.published_hash !== null && !isWebsitePagePasswordHash(row.published_hash))
      || (row.draft_hash === null && row.published_hash === null)) throw new Error(invalid);
    const page = pageById.get(row.page_id);
    if (!page || Boolean(page.draft.passwordProtected) !== Boolean(row.draft_hash)
      || Boolean(page.published?.passwordProtected) !== Boolean(row.published_hash)) throw new Error(invalid);
    seen.add(row.page_id);
    rows.push({ department_id: row.department_id, page_id: row.page_id, draft_hash: row.draft_hash, published_hash: row.published_hash });
  }
  if (pages.some(page => (page.draft.passwordProtected || page.published?.passwordProtected) && !seen.has(page.id))) throw new Error(invalid);
  return rows.sort((left, right) => left.page_id.localeCompare(right.page_id));
}

export async function loadWebsitePagePasswords(db: Db, departmentId: string) {
  const { rows } = await db.query<WebsitePagePasswordSnapshot>(
    "SELECT department_id,page_id,draft_hash,published_hash FROM website_page_passwords WHERE department_id=$1 ORDER BY page_id", [departmentId]);
  return rows;
}

export async function inspectWebsitePagePasswords(db: Db, departmentId: string) {
  const { rows: [summary] } = await db.query<{ recordCount: number; metadataBytes: string }>(
    'SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(password)::text)),0)::text AS "metadataBytes" FROM website_page_passwords password WHERE department_id=$1', [departmentId]);
  return { recordCount: summary!.recordCount, metadataBytes: Number(summary!.metadataBytes) };
}

export async function restoreWebsitePagePasswords(db: Db, departmentId: string, rows: WebsitePagePasswordSnapshot[]) {
  if (!rows.length) return;
  await db.query(`INSERT INTO website_page_passwords(department_id,page_id,draft_hash,published_hash)
    SELECT $1,page_id,draft_hash,published_hash FROM jsonb_to_recordset($2::jsonb)
      AS password(page_id uuid,draft_hash text,published_hash text)`, [departmentId, JSON.stringify(rows)]);
}
