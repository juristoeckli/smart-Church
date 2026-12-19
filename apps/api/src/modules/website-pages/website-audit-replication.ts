import type { PoolClient } from "pg";
import { normalizeWebsitePageId } from "./model.js";
import { isWebsiteNativeContentKind } from "./native-content-path.js";
import { websiteAuditCategories, websiteAuditActions, websiteAuditSettingsKinds } from "./website-audit.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteAuditSnapshotRow = {
  id: string; department_id: string; created_at: string; actor_user_id: string; actor_name: string;
  category: typeof websiteAuditCategories[number]; action: typeof websiteAuditActions[number]; object_id: string | null; object_kind: string | null;
  title: string | null; published_at_change: boolean | null;
};
export const maxWebsiteAuditSnapshotRecords = 100_000;
const invalid = "The Website Pages change history snapshot is invalid.";

function canonicalUuid(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function canonicalTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)) return false;
  if (value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

function displayText(value: unknown, maxLength: number): value is string {
  return typeof value === "string" && value.length > 0 && value.replace(/^ +| +$/g, "") === value
    && Array.from(value).length <= maxLength && !/[\x00-\x1f\x7f-\x9f\p{Cs}]/u.test(value);
}

function compareRows(left: WebsiteAuditSnapshotRow, right: WebsiteAuditSnapshotRow) {
  return left.id.localeCompare(right.id);
}

export function normalizeWebsiteAuditSnapshot(input: unknown, departmentId: string): WebsiteAuditSnapshotRow[] {
  if (!Array.isArray(input) || input.length > maxWebsiteAuditSnapshotRecords) throw new Error(invalid);
  const fields = ["id", "department_id", "created_at", "actor_user_id", "actor_name", "category", "action",
    "object_id", "object_kind", "title", "published_at_change"];
  const rows: WebsiteAuditSnapshotRow[] = [];
  const seen = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== fields.length
      || !fields.every(field => Object.hasOwn(row, field)) || row.department_id !== departmentId || !canonicalUuid(row.id)
      || seen.has(row.id) || !canonicalTimestamp(row.created_at) || !canonicalUuid(row.actor_user_id)
      || !displayText(row.actor_name, 100) || !websiteAuditCategories.includes(row.category) || !websiteAuditActions.includes(row.action)
      || (row.title !== null && !displayText(row.title, 160))) throw new Error(invalid);
    const publication = row.category === "page" || row.category === "native" || row.category === "sidebar-element" || row.category === "sidebar-group";
    if (publication ? typeof row.published_at_change !== "boolean" : row.published_at_change !== null) throw new Error(invalid);
    if (row.category === "settings" ? row.object_id !== null || !websiteAuditSettingsKinds.includes(row.object_kind)
      : !canonicalUuid(row.object_id) || (row.category === "native" ? !isWebsiteNativeContentKind(row.object_kind) : row.object_kind !== null)) throw new Error(invalid);
    if (row.action === "cleared" && (row.category !== "settings" || row.object_kind !== "analytics")) throw new Error(invalid);
    if (row.action === "published" && (!publication || row.published_at_change !== true)) throw new Error(invalid);
    if (row.action === "withdrawn" && ((!publication && row.category !== "image" && row.category !== "asset") || row.published_at_change === true)) throw new Error(invalid);
    if (row.action === "deleted" && row.published_at_change === true) throw new Error(invalid);
    if (row.action === "archived" && row.category !== "contact-form") throw new Error(invalid);
    if (row.action === "restored" && !["contact-form", "image", "asset"].includes(row.category)) throw new Error(invalid);
    seen.add(row.id);
    rows.push(row);
  }
  return rows.sort(compareRows);
}

export async function loadWebsiteAuditSnapshot(db: Db, departmentId: string) {
  const { rows } = await db.query<WebsiteAuditSnapshotRow>(`
    SELECT id,department_id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
      actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change
    FROM website_change_audit WHERE department_id=$1`, [departmentId]);
  return rows.sort(compareRows);
}

export async function inspectWebsiteAuditSnapshot(db: Db, departmentId: string) {
  const { rows: [summary] } = await db.query<{ recordCount: number; metadataBytes: string }>(`
    SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(entry)::text)+32),0)::text AS "metadataBytes"
    FROM website_change_audit entry WHERE department_id=$1`, [departmentId]);
  return { recordCount: summary!.recordCount, metadataBytes: Number(summary!.metadataBytes) };
}

export async function hasWebsiteAuditState(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM website_change_audit WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

/** Historical identities intentionally remain valid after their original actors and objects disappear. */
export async function restoreWebsiteAuditSnapshot(db: Db, departmentId: string, rows: readonly WebsiteAuditSnapshotRow[]) {
  await db.query("DELETE FROM website_change_audit WHERE department_id=$1", [departmentId]);
  if (!rows.length) return;
  await db.query(`INSERT INTO website_change_audit(id,department_id,created_at,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change)
    SELECT id,$1,created_at,actor_user_id,actor_name,category,action,object_id,object_kind,title,published_at_change
    FROM jsonb_to_recordset($2::jsonb) AS entry(id uuid,created_at timestamptz,actor_user_id uuid,actor_name text,category text,action text,
      object_id uuid,object_kind text,title text,published_at_change boolean)`, [departmentId, JSON.stringify(rows)]);
}
