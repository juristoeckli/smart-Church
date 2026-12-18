import type { PoolClient } from "pg";
import { websitePageRevision } from "./model.js";
import {
  isWebsiteLosungenYear, normalizeWebsiteLosungenEntries, type WebsiteLosungenEntries,
} from "./website-losungen-import.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteLosungenSnapshotRow = {
  department_id: string;
  year: number;
  revision: number;
  entries: WebsiteLosungenEntries | null;
  imported_at: string | null;
};

// One record per supported year, including withdrawal tombstones. The overall
// website snapshot byte limit also applies to the normalized devotional data.
export const maxWebsiteLosungenSnapshotRecords = 8_100;
const invalid = "The Website Pages Losungen snapshot is invalid.";

function canonicalTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

export function normalizeWebsiteLosungenSnapshot(input: unknown, departmentId: string): WebsiteLosungenSnapshotRow[] {
  if (!Array.isArray(input) || input.length > maxWebsiteLosungenSnapshotRecords) throw new Error(invalid);
  const fields = ["department_id","year","revision","entries","imported_at"] as const;
  const seen = new Set<number>();
  const years: WebsiteLosungenSnapshotRow[] = [];
  for (const row of input) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== fields.length
      || !fields.every(field => Object.hasOwn(row, field)) || row.department_id !== departmentId || !isWebsiteLosungenYear(row.year)
      || seen.has(row.year) || !websitePageRevision(row.revision)) throw new Error(invalid);
    const entries = row.entries === null ? null : normalizeWebsiteLosungenEntries(row.entries, row.year);
    if (row.entries === null ? row.imported_at !== null : !entries || !canonicalTimestamp(row.imported_at)) throw new Error(invalid);
    years.push({ department_id: departmentId, year: row.year, revision: row.revision, entries, imported_at: row.imported_at });
    seen.add(row.year);
  }
  // Historical years remain valid private data even outside the public display/import range.
  return years.sort((left, right) => left.year - right.year);
}

export async function loadWebsiteLosungenSnapshot(db: Db, departmentId: string) {
  const { rows } = await db.query<WebsiteLosungenSnapshotRow>(`
    SELECT department_id,year,revision,entries,
      to_char(imported_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS imported_at
    FROM website_losungen_years WHERE department_id=$1 ORDER BY year`, [departmentId]);
  return rows;
}

export async function inspectWebsiteLosungenSnapshot(db: Db, departmentId: string) {
  const { rows: [summary] } = await db.query<{ recordCount: number; metadataBytes: string }>(`
    SELECT count(*)::int AS "recordCount",COALESCE(sum(octet_length(to_jsonb(dataset)::text)+32),0)::text AS "metadataBytes"
      FROM website_losungen_years dataset WHERE department_id=$1`, [departmentId]);
  return { recordCount: summary!.recordCount, metadataBytes: Number(summary!.metadataBytes) };
}

export async function hasWebsiteLosungenState(db: Db, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM website_losungen_years WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

export async function restoreWebsiteLosungenSnapshot(db: Db, departmentId: string, years: readonly WebsiteLosungenSnapshotRow[]) {
  await db.query("DELETE FROM website_losungen_years WHERE department_id=$1", [departmentId]);
  if (!years.length) return;
  await db.query(`
    INSERT INTO website_losungen_years(department_id,year,revision,entries,imported_at)
      SELECT $1,year,revision,entries,imported_at FROM jsonb_to_recordset($2::jsonb)
        AS dataset(year integer,revision integer,entries jsonb,imported_at timestamptz)`, [departmentId, JSON.stringify(years)]);
}
