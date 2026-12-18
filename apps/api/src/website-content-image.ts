import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import { decodeWebsitePageImage, isWebsitePageImage, maxWebsitePageImageBytes, normalizeWebsitePageImageMetadata, websitePageImageTypes,
  type WebsitePageImageMetadata } from "./modules/website-pages/image-library.js";

type Db = Pick<PoolClient, "query">;
export type WebsiteContentImageKind = "linked" | "manual" | "imported";
export type WebsiteContentImageTable = "community_website_group_images" | "community_website_news_images";
export type WebsiteContentImageRef = { kind: WebsiteContentImageKind; id: string };
export type WebsiteContentImageMetadata = WebsitePageImageMetadata & { aiGenerated: boolean };
type ImageInfo = WebsiteContentImageMetadata & { contentType: string; byteCount: number };
type State = { revision: number; image: ImageInfo | null };
type Response = { status: number; body?: unknown };
type Row = { revision: number; contentType: string | null; byteCount: number | null; metadata: unknown };
export type WebsiteContentImageSnapshotRow = {
  department_id: string; item_kind: WebsiteContentImageKind; item_id: string; revision: number;
  content_type: string | null; metadata: WebsiteContentImageMetadata | null; base64: string | null;
};

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const maxRevision = 2_147_483_647;
const invalid = { error: "Enter valid website image details." };
const invalidImage = { error: "Choose a PNG, JPEG or WebP image without embedded metadata, no larger than 1 MiB." };
const stale = { error: "This website image changed. Reload before saving." };
const snapshotError = "The website content image snapshot is invalid.";
const columns = 'revision,content_type AS "contentType",octet_length(content) AS "byteCount",metadata';
const fields = ["altText", "credit", "focalX", "focalY", "aiGenerated"];

function hasFields(value: unknown, expected: string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === expected.length && expected.every(key => Object.hasOwn(value, key));
}

function metadata(input: Record<string, unknown>): WebsiteContentImageMetadata | null {
  const image = normalizeWebsitePageImageMetadata(input);
  return image && typeof input.aiGenerated === "boolean" && !/[\p{Cs}]/u.test(image.altText + image.credit)
    ? { ...image, aiGenerated: input.aiGenerated } : null;
}

function isContentType(value: unknown): value is typeof websitePageImageTypes[number] {
  return websitePageImageTypes.some(type => type === value);
}

function revision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= maxRevision;
}

function imageInfo(row: Row | undefined): State {
  if (!row) return { revision: 0, image: null };
  const value = hasFields(row.metadata, fields) ? metadata(row.metadata) : null;
  const byteCount = row.byteCount;
  return { revision: row.revision, image: value && isContentType(row.contentType) && typeof byteCount === "number"
    && byteCount > 0 && byteCount <= maxWebsitePageImageBytes ? { ...value, contentType: row.contentType, byteCount } : null };
}

export function websiteContentImageKey(kind: WebsiteContentImageKind, id: string) {
  return kind + ":" + id;
}

/** The caller has authorized the owning content and its current scope. */
export async function readWebsiteContentImageInfo(db: Db, table: WebsiteContentImageTable, departmentId: string, kind: WebsiteContentImageKind, id: string) {
  const { rows: [row] } = await db.query<Row>(
    "SELECT " + columns + " FROM " + table + " WHERE department_id=$1 AND item_kind=$2 AND item_id=$3", [departmentId, kind, id]);
  return imageInfo(row);
}

async function writeImage(
  db: Db, table: WebsiteContentImageTable, departmentId: string, kind: WebsiteContentImageKind, id: string,
  expected: number, contentType: string | null, content: Buffer | null, image: WebsiteContentImageMetadata | null,
): Promise<Response> {
  const current = await readWebsiteContentImageInfo(db, table, departmentId, kind, id);
  if (current.revision !== expected || expected >= maxRevision) return { status: 409, body: stale };
  if (!content && !current.image) return { status: 200, body: current };
  const { rows: [row] } = await db.query<Row>(
    "INSERT INTO " + table + " AS stored(department_id,item_kind,item_id,revision,content_type,content,metadata) VALUES($1,$2,$3,$4+1,$5,$6,$7::jsonb)"
    + " ON CONFLICT(department_id,item_kind,item_id) DO UPDATE SET revision=EXCLUDED.revision,content_type=EXCLUDED.content_type,"
    + "content=EXCLUDED.content,metadata=EXCLUDED.metadata WHERE stored.revision=$4 RETURNING " + columns,
    [departmentId, kind, id, expected, contentType, content, image ? JSON.stringify(image) : null]);
  return row ? { status: 200, body: imageInfo(row) } : { status: 409, body: stale };
}

export async function saveWebsiteContentImage(db: Db, table: WebsiteContentImageTable, departmentId: string, kind: WebsiteContentImageKind, id: string, input: unknown): Promise<Response> {
  if (!hasFields(input, [...fields, "expectedRevision", "contentType", "base64"]) || !revision(input.expectedRevision)
    || typeof input.base64 !== "string" || !isContentType(input.contentType)) return { status: 400, body: invalid };
  const image = metadata(input);
  if (!image) return { status: 400, body: invalid };
  const bytes = decodeWebsitePageImage(input.contentType, input.base64);
  if (!bytes) return { status: 400, body: invalidImage };
  return writeImage(db, table, departmentId, kind, id, input.expectedRevision, input.contentType, bytes, image);
}

export async function removeWebsiteContentImage(db: Db, table: WebsiteContentImageTable, departmentId: string, kind: WebsiteContentImageKind, id: string, input: unknown): Promise<Response> {
  if (!hasFields(input, ["expectedRevision"]) || !revision(input.expectedRevision)) return { status: 400, body: invalid };
  return writeImage(db, table, departmentId, kind, id, input.expectedRevision, null, null, null);
}

/** Only call after proving the exact private editor or live public content placement. */
export async function readWebsiteContentImageBytes(db: Db, table: WebsiteContentImageTable, departmentId: string, kind: WebsiteContentImageKind, id: string) {
  const { rows: [row] } = await db.query<{ contentType: string; content: Buffer }>(
    "SELECT content_type AS \"contentType\",content FROM " + table
    + " WHERE department_id=$1 AND item_kind=$2 AND item_id=$3 AND octet_length(content) BETWEEN 1 AND $4",
    [departmentId, kind, id, maxWebsitePageImageBytes]);
  return row && isWebsitePageImage(row.contentType, row.content) ? row : null;
}

export async function readWebsiteContentImageMetadata(db: Db, table: WebsiteContentImageTable, departmentId: string, refs: readonly WebsiteContentImageRef[]) {
  const result = new Map<string, WebsiteContentImageMetadata>();
  if (!refs.length) return result;
  const { rows } = await db.query<Row & { item_kind: WebsiteContentImageKind; item_id: string }>(
    "SELECT item_kind,item_id," + columns + " FROM " + table
    + " WHERE department_id=$1 AND (item_kind,item_id) IN (SELECT * FROM unnest($2::text[],$3::uuid[])) AND content IS NOT NULL",
    [departmentId, refs.map(ref => ref.kind), refs.map(ref => ref.id)]);
  for (const row of rows) {
    const value = imageInfo(row).image;
    if (!value) continue;
    const { contentType: _type, byteCount: _count, ...publicMetadata } = value;
    result.set(websiteContentImageKey(row.item_kind, row.item_id), publicMetadata);
  }
  return result;
}

export function normalizeWebsiteContentImageSnapshot(input: unknown, sourceDept: string, allowedKinds: readonly WebsiteContentImageKind[]) {
  if (!Array.isArray(input) || input.length > 100_000) throw new Error(snapshotError);
  const keys = new Set<string>();
  const result: WebsiteContentImageSnapshotRow[] = [];
  for (const row of input) {
    if (!hasFields(row, ["department_id", "item_kind", "item_id", "revision", "content_type", "metadata", "base64"])
      || row.department_id !== sourceDept || typeof row.item_id !== "string" || !uuid.test(row.item_id)
      || !allowedKinds.includes(row.item_kind as WebsiteContentImageKind) || !revision(row.revision) || row.revision === 0) throw new Error(snapshotError);
    const itemKind = row.item_kind as WebsiteContentImageKind;
    const key = websiteContentImageKey(itemKind, row.item_id);
    if (keys.has(key)) throw new Error(snapshotError);
    keys.add(key);
    if (row.content_type === null && row.metadata === null && row.base64 === null) {
      result.push({ department_id: sourceDept, item_kind: itemKind, item_id: row.item_id, revision: row.revision, content_type: null, metadata: null, base64: null });
      continue;
    }
    if (!isContentType(row.content_type) || typeof row.base64 !== "string" || !hasFields(row.metadata, fields)) throw new Error(snapshotError);
    const image = metadata(row.metadata);
    if (!image || !isDeepStrictEqual(image, row.metadata) || !decodeWebsitePageImage(row.content_type, row.base64)) throw new Error(snapshotError);
    result.push({ department_id: sourceDept, item_kind: itemKind, item_id: row.item_id, revision: row.revision,
      content_type: row.content_type, metadata: image, base64: row.base64 });
  }
  return result.sort((left, right) => left.item_kind.localeCompare(right.item_kind) || left.item_id.localeCompare(right.item_id));
}

export async function readWebsiteContentImageSnapshot(db: Db, table: WebsiteContentImageTable, departmentId: string) {
  const { rows } = await db.query<Omit<WebsiteContentImageSnapshotRow, "base64"> & { content: Buffer | null }>(
    "SELECT department_id,item_kind,item_id,revision,content_type,metadata,content FROM " + table + " WHERE department_id=$1 ORDER BY item_kind,item_id", [departmentId]);
  return normalizeWebsiteContentImageSnapshot(rows.map(({ content, ...row }) => ({ ...row, base64: content?.toString("base64") ?? null })),
    departmentId, table === "community_website_group_images" ? ["linked", "manual"] : ["imported", "manual"]);
}

export async function restoreWebsiteContentImages(db: Db, table: WebsiteContentImageTable, departmentId: string, rows: readonly WebsiteContentImageSnapshotRow[]) {
  await db.query("DELETE FROM " + table + " WHERE department_id=$1", [departmentId]);
  if (rows.length) await db.query(
    "INSERT INTO " + table + "(department_id,item_kind,item_id,revision,content_type,metadata,content)"
    + " SELECT $1,item_kind,item_id,revision,content_type,metadata,decode(base64,'base64') FROM jsonb_to_recordset($2::jsonb)"
    + " AS image(item_kind text,item_id uuid,revision integer,content_type text,metadata jsonb,base64 text)", [departmentId, JSON.stringify(rows)]);
}

export async function inspectWebsiteContentImages(db: Db, table: WebsiteContentImageTable, departmentId: string) {
  const { rows: [counts] } = await db.query<{ recordCount: number; base64Bytes: string; metadataBytes: string }>(
    "SELECT count(*)::int AS \"recordCount\",COALESCE(sum(4*ceil(octet_length(content)::numeric/3)),0)::text AS \"base64Bytes\","
    + "COALESCE(sum(octet_length(jsonb_build_object('department_id',department_id,'item_kind',item_kind,'item_id',item_id,"
    + "'revision',revision,'content_type',content_type,'metadata',metadata,'base64',NULL)::text)),0)::text AS \"metadataBytes\""
    + " FROM " + table + " WHERE department_id=$1", [departmentId]);
  return { recordCount: counts!.recordCount, base64Bytes: Number(counts!.base64Bytes), metadataBytes: Number(counts!.metadataBytes) };
}

export async function hasWebsiteContentImages(db: Db, table: WebsiteContentImageTable, departmentId: string) {
  const { rowCount } = await db.query("SELECT 1 FROM " + table + " WHERE department_id=$1 LIMIT 1", [departmentId]);
  return Boolean(rowCount);
}
