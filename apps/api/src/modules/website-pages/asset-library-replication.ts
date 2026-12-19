import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import {
  isWebsitePageAssetContent, maxWebsitePageAssetBytes, normalizeWebsitePageAssetFileName, normalizeWebsitePageAssetTitle,
  websitePageAssetContentType, type WebsitePageAssetKind, type WebsitePageAssetMetadata,
} from "./asset-library.js";
import { normalizeWebsitePageId, websitePageRevision } from "./model.js";

type Db = Pick<PoolClient, "query">;

export type WebsitePageAssetSnapshot = {
  department_id: string; id: string; revision: number; title: string; file_name: string; kind: WebsitePageAssetKind;
  content_type: WebsitePageAssetMetadata["contentType"]; byte_count: number; sha256: string; content_base64: string | null;
  created_at: string; withdrawn_at: string | null;
};

const fields = [
  "department_id", "id", "revision", "title", "file_name", "kind", "content_type", "byte_count", "sha256",
  "content_base64", "created_at", "withdrawn_at",
] as const;
const invalid = "The Website Pages asset library snapshot is invalid.";
const foreign = "A Website Pages asset belongs to another location.";
const missing = "A Website Pages asset reference is absent from the scoped snapshot.";
const olderOmission = "The incoming standby snapshot omits existing Website Pages asset library data.";
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utcFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
export const maxWebsitePageAssetSnapshotRecords = 100_000;

function isCanonicalId(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function isTime(value: unknown): value is string {
  if (typeof value !== "string" || !utc.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

function isRow(value: unknown, sourceDepartmentId: string): value is WebsitePageAssetSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  const type = websitePageAssetContentType(row.kind);
  if (Object.keys(row).length !== fields.length || !fields.every(field => Object.hasOwn(row, field))
      || row.department_id !== sourceDepartmentId || !isCanonicalId(row.id) || !websitePageRevision(row.revision)
      || typeof row.title !== "string" || normalizeWebsitePageAssetTitle(row.title) !== row.title
      || typeof row.file_name !== "string" || normalizeWebsitePageAssetFileName(row.file_name) !== row.file_name
      || !type || type !== row.content_type || typeof row.byte_count !== "number" || !Number.isInteger(row.byte_count)
      || row.byte_count < 1 || row.byte_count > maxWebsitePageAssetBytes || typeof row.sha256 !== "string"
      || !/^[0-9a-f]{64}$/.test(row.sha256) || !isTime(row.created_at)) return false;
  if (row.withdrawn_at !== null) return isTime(row.withdrawn_at) && row.content_base64 === null;
  if (typeof row.content_base64 !== "string" || row.content_base64.length !== 4 * Math.ceil(row.byte_count / 3)) return false;
  const bytes = Buffer.from(row.content_base64, "base64");
  return bytes.length === row.byte_count && bytes.toString("base64") === row.content_base64
    && createHash("sha256").update(bytes).digest("hex") === row.sha256
    && isWebsitePageAssetContent(row.kind as WebsitePageAssetKind, bytes);
}

export function websitePageAssetsFromSnapshot(input: unknown, sourceDepartmentId: unknown): WebsitePageAssetSnapshot[] {
  if (!isCanonicalId(sourceDepartmentId) || !Array.isArray(input) || input.length > maxWebsitePageAssetSnapshotRecords) throw new Error(invalid);
  const ids = new Set<string>();
  const assets: WebsitePageAssetSnapshot[] = [];
  for (const value of input) {
    if (!isRow(value, sourceDepartmentId) || ids.has(value.id)) throw new Error(invalid);
    ids.add(value.id);
    assets.push(value);
  }
  return assets.sort((left, right) => left.id.localeCompare(right.id));
}

export function checkWebsitePageAssetReferences(assets: readonly WebsitePageAssetSnapshot[], requiredIds: readonly string[]) {
  const covered = new Set(assets.map(asset => asset.id));
  if (requiredIds.some(id => !covered.has(id))) throw new Error(missing);
}

export async function hasWebsitePageAssets(client: Db, departmentId: string) {
  const { rowCount } = await client.query("SELECT 1 FROM website_page_assets WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

export async function protectWebsitePageAssets(client: Db, departmentId: string) {
  if (await hasWebsitePageAssets(client, departmentId)) throw new Error(olderOmission);
}

/** Count exact Base64 bytes and bound compact JSON metadata without reading the asset bytes. */
export async function inspectWebsitePageAssets(client: Db, departmentId: string) {
  const { rows: [count] } = await client.query<{ records: string; bytes: string; metadata_bytes: string }>(`
    SELECT count(*)::text AS records,
      COALESCE(sum(CASE WHEN withdrawn_at IS NULL THEN 4 * ((byte_count + 2) / 3) ELSE 0 END),0)::text AS bytes,
      (COALESCE(sum(octet_length(to_jsonb(asset)::text) + 1),0) + 2)::text AS metadata_bytes
      FROM (SELECT department_id,id,revision,title,file_name,kind,content_type,byte_count,sha256,NULL::text AS content_base64,
                   to_char(created_at AT TIME ZONE 'UTC','${utcFormat}') AS created_at,
                   to_char(withdrawn_at AT TIME ZONE 'UTC','${utcFormat}') AS withdrawn_at
              FROM website_page_assets WHERE department_id=$1) asset`, [departmentId]);
  return {
    recordCount: Number(count?.records ?? 0), base64Bytes: Number(count?.bytes ?? 0), metadataBytes: Number(count?.metadata_bytes ?? 2),
  };
}

export async function loadWebsitePageAssets(client: Db, departmentId: string) {
  const { rows } = await client.query<WebsitePageAssetSnapshot>(`
    SELECT department_id,id,revision,title,file_name,kind,content_type,byte_count,sha256,
           replace(encode(content,'base64'),chr(10),'') AS content_base64,
           to_char(created_at AT TIME ZONE 'UTC','${utcFormat}') AS created_at,
           to_char(withdrawn_at AT TIME ZONE 'UTC','${utcFormat}') AS withdrawn_at
      FROM website_page_assets WHERE department_id=$1 ORDER BY id`, [departmentId]);
  return rows;
}

export async function checkWebsitePageAssetScope(
  client: Db, departmentId: string, assets: readonly WebsitePageAssetSnapshot[], requiredIds: readonly string[] = [],
) {
  const ids = [...new Set([...assets.map(asset => asset.id), ...requiredIds])];
  if (ids.length) {
    const { rowCount } = await client.query(
      "SELECT 1 FROM website_page_assets WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, ids],
    );
    if (rowCount) throw new Error(foreign);
  }
  checkWebsitePageAssetReferences(assets, requiredIds);
}

export async function restoreWebsitePageAssets(
  client: Db, departmentId: string, assets: readonly WebsitePageAssetSnapshot[], requiredIds: readonly string[] = [],
) {
  await checkWebsitePageAssetScope(client, departmentId, assets, requiredIds);
  await client.query("DELETE FROM website_page_assets WHERE department_id=$1", [departmentId]);
  if (!assets.length) return;
  await client.query(`
    INSERT INTO website_page_assets(department_id,id,revision,title,file_name,kind,content_type,byte_count,sha256,content,created_at,withdrawn_at)
    SELECT $1,id,revision,title,file_name,kind,content_type,byte_count,sha256,decode(content_base64,'base64'),created_at,withdrawn_at
      FROM jsonb_to_recordset($2::jsonb) AS asset(id uuid,revision int,title text,file_name text,kind text,
        content_type text,byte_count int,sha256 text,content_base64 text,created_at timestamptz,withdrawn_at timestamptz)`,
  [departmentId, JSON.stringify(assets)]);
}

export async function verifyWebsitePageAssets(client: Db, departmentId: string, expected: readonly WebsitePageAssetSnapshot[]) {
  const scoped = expected.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.id.localeCompare(right.id));
  return isDeepStrictEqual(scoped, await loadWebsitePageAssets(client, departmentId));
}
