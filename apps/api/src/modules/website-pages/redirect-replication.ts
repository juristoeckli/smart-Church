import type { PoolClient } from "pg";
import { normalizeWebsitePageId, websitePageRevision } from "./model.js";
import { normalizeWebsiteRedirectPath } from "./redirect-path.js";

type Db = Pick<PoolClient, "query">;
export type WebsitePageRedirectSnapshot = {
  department_id: string; id: string; revision: number; source_path: string; target_page_id: string;
  http_status: 301 | 302; enabled: boolean;
};

const keys = ["department_id", "id", "revision", "source_path", "target_page_id", "http_status", "enabled"];
const columns = keys.join(",");
const invalid = "The Website Pages redirect snapshot is invalid.";
const foreign = "A Website Pages redirect targets a page at another location.";
const omission = "The incoming standby snapshot omits existing Website Pages redirects.";
export const maxWebsitePageRedirectSnapshotRecords = 100_000;

function isId(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function isRedirect(value: unknown, departmentId: string): value is WebsitePageRedirectSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return Object.keys(row).length === keys.length && keys.every(key => Object.hasOwn(row, key))
    && row.department_id === departmentId && isId(row.id) && websitePageRevision(row.revision)
    && typeof row.source_path === "string" && normalizeWebsiteRedirectPath(row.source_path) === row.source_path
    && isId(row.target_page_id) && (row.http_status === 301 || row.http_status === 302) && typeof row.enabled === "boolean";
}

export function websitePageRedirectsFromSnapshot(input: unknown, departmentId: unknown) {
  if (!Array.isArray(input) || input.length > maxWebsitePageRedirectSnapshotRecords || !isId(departmentId)) {
    throw new Error(invalid);
  }
  const ids = new Set<string>(), paths = new Set<string>();
  const redirects: WebsitePageRedirectSnapshot[] = [];
  for (const item of input) {
    if (!isRedirect(item, departmentId) || ids.has(item.id) || paths.has(item.source_path)) throw new Error(invalid);
    ids.add(item.id);
    paths.add(item.source_path);
    redirects.push(item);
  }
  return redirects.sort((left, right) => left.id.localeCompare(right.id));
}

export async function loadWebsitePageRedirects(client: Db, departmentId: string) {
  const { rows } = await client.query<WebsitePageRedirectSnapshot>(
    `SELECT ${columns} FROM website_page_redirects WHERE department_id=$1 ORDER BY id`, [departmentId],
  );
  return rows;
}

export async function protectWebsitePageRedirects(client: Db, departmentId: string) {
  const { rowCount } = await client.query("SELECT 1 FROM website_page_redirects WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (rowCount) throw new Error(omission);
}

export async function checkWebsitePageRedirectScope(
  client: Db, departmentId: string, redirects: readonly WebsitePageRedirectSnapshot[], incomingPageIds: ReadonlySet<string>,
) {
  const missing = [...new Set(redirects.map(rule => rule.target_page_id).filter(id => !incomingPageIds.has(id)))];
  if (!missing.length) return;
  const { rowCount } = await client.query(
    "SELECT 1 FROM website_pages WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, missing],
  );
  if (rowCount) throw new Error(foreign);
}

/** The restore transaction replaces site settings and their dependent redirect rows before insertion. */
export async function insertWebsitePageRedirects(client: Db, departmentId: string, redirects: readonly WebsitePageRedirectSnapshot[]) {
  if (!redirects.length) return;
  await client.query(`
    INSERT INTO website_page_redirects(${columns})
    SELECT $1,id,revision,source_path,target_page_id,http_status,enabled
      FROM jsonb_to_recordset($2::jsonb) AS rule(id uuid,revision int,source_path text,target_page_id uuid,http_status int,enabled bool)`,
  [departmentId, JSON.stringify(redirects)]);
}
