import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import {
  decodeWebsitePageImage, maxWebsitePageImageBytes, normalizeWebsitePageImageMetadata, websitePageImageTypes,
} from "./image-library.js";
import { normalizeWebsitePageId, websitePageLine, websitePageRevision } from "./model.js";

type Db = Pick<PoolClient, "query">;
type ImageContentType = typeof websitePageImageTypes[number];

export type WebsitePageImageSnapshot = {
  department_id: string; id: string; revision: number; label: string; alt_text: string; credit: string;
  focal_x: number; focal_y: number; content_type: ImageContentType; byte_count: number; content_base64: string | null;
  created_at: string; withdrawn_at: string | null;
};

const fields = [
  "department_id", "id", "revision", "label", "alt_text", "credit", "focal_x", "focal_y",
  "content_type", "byte_count", "content_base64", "created_at", "withdrawn_at",
] as const;
const invalid = "The Website Pages image library snapshot is invalid.";
const foreign = "A Website Pages image belongs to another location.";
const olderOmission = "The incoming standby snapshot omits existing Website Pages image library data.";
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const utcFormat = 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"';
export const maxWebsitePageImageSnapshotRecords = 100_000;

function isCanonicalId(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function isTime(value: unknown): value is string {
  if (typeof value !== "string" || !utc.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

function isType(value: unknown): value is ImageContentType {
  return websitePageImageTypes.some(type => value === type);
}

function cleanRaster(value: unknown, contentType: ImageContentType, byteCount: number) {
  return typeof value === "string" && value.length === 4 * Math.ceil(byteCount / 3)
    && decodeWebsitePageImage(contentType, value)?.length === byteCount;
}

function isRow(value: unknown, sourceDepartmentId: string): value is WebsitePageImageSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  if (Object.keys(row).length !== fields.length || !fields.every(field => Object.hasOwn(row, field))
      || row.department_id !== sourceDepartmentId || !isCanonicalId(row.id) || !websitePageRevision(row.revision)
      || typeof row.label !== "string" || websitePageLine(row.label, 120) !== row.label || !isType(row.content_type)
      || typeof row.byte_count !== "number" || !Number.isInteger(row.byte_count)
      || row.byte_count < 1 || row.byte_count > maxWebsitePageImageBytes || !isTime(row.created_at)) return false;
  const meta = normalizeWebsitePageImageMetadata({ altText: row.alt_text, credit: row.credit, focalX: row.focal_x, focalY: row.focal_y });
  if (!meta || meta.altText !== row.alt_text || meta.credit !== row.credit) return false;
  return row.withdrawn_at === null
    ? cleanRaster(row.content_base64, row.content_type, row.byte_count)
    : isTime(row.withdrawn_at) && row.content_base64 === null;
}

export function websitePageImagesFromSnapshot(input: unknown, sourceDepartmentId: unknown): WebsitePageImageSnapshot[] {
  if (!isCanonicalId(sourceDepartmentId) || !Array.isArray(input) || input.length > maxWebsitePageImageSnapshotRecords) {
    throw new Error(invalid);
  }
  const ids = new Set<string>();
  const imageRows: WebsitePageImageSnapshot[] = [];
  for (const value of input) {
    if (!isRow(value, sourceDepartmentId) || ids.has(value.id)) throw new Error(invalid);
    ids.add(value.id);
    imageRows.push(value);
  }
  return imageRows.sort((left, right) => left.id.localeCompare(right.id));
}

export async function hasWebsitePageImages(client: Db, departmentId: string) {
  const { rowCount } = await client.query("SELECT 1 FROM website_page_images WHERE department_id=$1 LIMIT 1", [departmentId]);
  return rowCount === 1;
}

export async function protectWebsitePageImages(client: Db, departmentId: string) {
  if (await hasWebsitePageImages(client, departmentId)) throw new Error(olderOmission);
}

/** This is a lower bound on envelope size. It deliberately avoids reading or decoding binary data during inspection. */
export async function inspectWebsitePageImages(client: Db, departmentId: string) {
  const { rows: [count] } = await client.query<{ records: string; bytes: string }>(`
    SELECT count(*)::text AS records,
      COALESCE(sum(CASE WHEN withdrawn_at IS NULL THEN 4 * ((byte_count + 2) / 3) ELSE 0 END),0)::text AS bytes
      FROM website_page_images WHERE department_id=$1`, [departmentId]);
  return { recordCount: Number(count?.records ?? 0), base64Bytes: Number(count?.bytes ?? 0) };
}

export async function loadWebsitePageImages(client: Db, departmentId: string) {
  const { rows } = await client.query<WebsitePageImageSnapshot>(`
    SELECT department_id,id,revision,label,alt_text,credit,focal_x,focal_y,content_type,byte_count,
           replace(encode(content,'base64'),chr(10),'') AS content_base64,
           to_char(created_at AT TIME ZONE 'UTC','${utcFormat}') AS created_at,
           to_char(withdrawn_at AT TIME ZONE 'UTC','${utcFormat}') AS withdrawn_at
      FROM website_page_images WHERE department_id=$1 ORDER BY id`, [departmentId]);
  return rows;
}

export async function checkWebsitePageImageScope(
  client: Db, departmentId: string, images: readonly WebsitePageImageSnapshot[], referencedIds: readonly string[] = [],
) {
  const ids = [...new Set([...images.map(image => image.id), ...referencedIds])];
  if (!ids.length) return;
  const { rowCount } = await client.query(
    "SELECT 1 FROM website_page_images WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, ids],
  );
  if (rowCount) throw new Error(foreign);
}

export async function restoreWebsitePageImages(
  client: Db, departmentId: string, images: readonly WebsitePageImageSnapshot[], referencedIds: readonly string[] = [],
) {
  await checkWebsitePageImageScope(client, departmentId, images, referencedIds);
  await client.query("DELETE FROM website_page_images WHERE department_id=$1", [departmentId]);
  if (!images.length) return;
  await client.query(`
    INSERT INTO website_page_images(department_id,id,revision,label,alt_text,credit,focal_x,focal_y,content_type,byte_count,content,created_at,withdrawn_at)
    SELECT $1,id,revision,label,alt_text,credit,focal_x,focal_y,content_type,byte_count,decode(content_base64,'base64'),created_at,withdrawn_at
      FROM jsonb_to_recordset($2::jsonb) AS image(id uuid,revision int,label text,alt_text text,credit text,focal_x int,focal_y int,
        content_type text,byte_count int,content_base64 text,created_at timestamptz,withdrawn_at timestamptz)`,
  [departmentId, JSON.stringify(images)]);
}

export async function verifyWebsitePageImages(client: Db, departmentId: string, expected: readonly WebsitePageImageSnapshot[]) {
  const scoped = expected.map(row => ({ ...row, department_id: departmentId })).sort((left, right) => left.id.localeCompare(right.id));
  return isDeepStrictEqual(scoped, await loadWebsitePageImages(client, departmentId));
}
