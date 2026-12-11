import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { registerStoredFileUploadParser, storedFileUploadLimit, storedFileUploadMetadata } from "../file-storage/upload.js";
import { isWebsitePageAudio, isWebsitePageVideo, parseWebsiteAssetRange } from "./asset-media.js";
import { maxRevision, normalizeWebsitePageId, websitePageLine } from "./model.js";

const contentTypes = { audio: "audio/mpeg", video: "video/mp4", download: "application/octet-stream" } as const;
export const maxWebsitePageAssetBytes = storedFileUploadLimit;
export type WebsitePageAssetKind = keyof typeof contentTypes;
export type WebsitePageAssetMetadata = {
  title: string; fileName: string; kind: WebsitePageAssetKind; contentType: typeof contentTypes[WebsitePageAssetKind]; byteCount: number;
};
export type WebsitePageAsset = WebsitePageAssetMetadata & { id: string; revision: number; createdAt: Date };

type Db = Pick<PoolClient, "query">;
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type AssetParams = { Params: { id: string } };
type Revision = { expectedRevision: number };
type UploadQuery = { filename: string; title?: string };

const base = "/api/modules/website-pages/assets";
const pageSize = 50;
const missing = { error: "Website asset not found." };
const stale = { error: "This Website asset changed. Reload before saving." };
const invalidTitle = { error: "Enter a valid plain asset title." };
const invalidUpload = { error: "Upload a nonempty file up to 25 MiB. Audio must be MP3 and video must be MP4." };
const config = { realtimeBroadcast: false } as const;
const metadataColumns = `title,file_name AS "fileName",kind,content_type AS "contentType",byte_count AS "byteCount"`;
const columns = `id,revision,created_at AS "createdAt",${metadataColumns}`;
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const revision = { type: "integer", minimum: 1, maximum: maxRevision };
const text = (maxLength: number) => ({ type: "string", maxLength });

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function displayLine(value: unknown, maxLength: number, required = false) {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}]/u.test(value) ? websitePageLine(value, maxLength, required) : null;
}

export function websitePageAssetContentType(kind: unknown) {
  return kind === "audio" || kind === "video" || kind === "download" ? contentTypes[kind] : null;
}

export function normalizeWebsitePageAssetTitle(value: unknown) {
  return displayLine(value, 160, true);
}

export function normalizeWebsitePageAssetFileName(value: unknown) {
  const name = displayLine(value, 255, true);
  if (!name || name === "." || name === ".." || /[/\\]/.test(name)) return null;
  return storedFileUploadMetadata({ filename: name }, undefined).fileName;
}

function uploadMetadata(query: UploadQuery, kind: unknown, contentType: string | string[] | undefined): Omit<WebsitePageAssetMetadata, "byteCount"> | null {
  if (kind !== "audio" && kind !== "video" && kind !== "download") return null;
  const fileName = normalizeWebsitePageAssetFileName(query.filename);
  const title = displayLine(query.title ?? "", 160);
  if (!fileName || title === null) return null;
  const metadata = storedFileUploadMetadata({ filename: fileName, title }, contentType);
  if (kind !== "download" && metadata.contentType.toLowerCase() !== contentTypes[kind]) return null;
  // The shared helper limits titles by UTF-16 length, so avoid splitting non-BMP characters in a default title.
  return { fileName, title: metadata.title.replace(/[\uD800-\uDBFF]$/u, "").trimEnd(), kind, contentType: contentTypes[kind] };
}

export function isWebsitePageAssetContent(kind: WebsitePageAssetKind, bytes: Buffer) {
  if (!bytes.length || bytes.length > maxWebsitePageAssetBytes) return false;
  if (kind === "audio") return isWebsitePageAudio(bytes);
  if (kind === "video") return isWebsitePageVideo(bytes);
  return true;
}

async function readAsset(client: Db, departmentId: string, id: string) {
  const { rows: [asset] } = await client.query<WebsitePageAsset>(
    `SELECT ${columns} FROM website_page_assets WHERE department_id=$1 AND id=$2 AND withdrawn_at IS NULL`,
    [departmentId, id],
  );
  return asset;
}

/** The caller must establish that these IDs belong to a published page before using their visitor metadata. */
export async function readWebsitePageAssetMetadata(client: Db, departmentId: string, ids: readonly string[]): Promise<Map<string, WebsitePageAssetMetadata>> {
  const scope = normalizeWebsitePageId(departmentId);
  const selected = [...new Set(ids.flatMap(id => normalizeWebsitePageId(id) ?? []))];
  if (!scope || !selected.length) return new Map();
  const { rows } = await client.query<WebsitePageAssetMetadata & { id: string }>(`
    SELECT id,${metadataColumns} FROM website_page_assets
     WHERE department_id=$1 AND id=ANY($2::uuid[]) AND withdrawn_at IS NULL`, [scope, selected]);
  return new Map(rows.map(({ id, ...metadata }) => [id, metadata]));
}

/** Read a zero-based slice of a live asset after authorizing its private preview or exact published reference. */
export async function readWebsitePageAssetBytes(client: Db, departmentId: string, assetId: string, offset: number, length: number, expectedSha256?: string): Promise<Buffer | null> {
  const scope = normalizeWebsitePageId(departmentId), id = normalizeWebsitePageId(assetId);
  if (!scope || !id || !Number.isSafeInteger(offset) || !Number.isSafeInteger(length)
    || offset < 0 || length < 1 || offset + length > maxWebsitePageAssetBytes) return null;
  const { rows: [asset] } = await client.query<{ content: Buffer }>(`
    SELECT substring(content FROM ($3::int + 1) FOR $4::int) AS content FROM website_page_assets
     WHERE department_id=$1 AND id=$2 AND withdrawn_at IS NULL AND byte_count >= $3::int + $4::int AND ($5::text IS NULL OR sha256=$5)`,
  [scope, id, offset, length, expectedSha256 ?? null]);
  return asset?.content ?? null;
}

async function listAssets(client: Db, departmentId: string, rawSearch: unknown, offset: number) {
  const search = displayLine(rawSearch ?? "", 160);
  if (search === null) return result({ error: "Enter valid plain search text." }, 400);
  const { rows } = await client.query<WebsitePageAsset>(`
    SELECT ${columns} FROM website_page_assets WHERE department_id=$1 AND withdrawn_at IS NULL
      AND ($2='' OR strpos(lower(title),lower($2))>0 OR strpos(lower(file_name),lower($2))>0)
    ORDER BY created_at DESC,id LIMIT $3 OFFSET $4`, [departmentId, search, pageSize + 1, offset]);
  return result({ assets: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null });
}

async function uploadAsset(client: Db, departmentId: string, request: FastifyRequest<{ Querystring: UploadQuery }>) {
  const metadata = uploadMetadata(request.query, request.headers["x-website-asset-kind"], request.headers["x-resource-content-type"]);
  const bytes = request.body;
  if (!metadata || !Buffer.isBuffer(bytes) || !isWebsitePageAssetContent(metadata.kind, bytes)) return result(invalidUpload, 400);
  const sha256 = createHash("sha256").update(bytes).digest("hex");
  const { rows: [asset] } = await client.query<WebsitePageAsset>(`
    INSERT INTO website_page_assets(department_id,id,revision,title,file_name,kind,content_type,byte_count,sha256,content)
    VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9) RETURNING ${columns}`,
  [departmentId, randomUUID(), metadata.title, metadata.fileName, metadata.kind, metadata.contentType, bytes.length, sha256, bytes]);
  return result(asset, 201);
}

async function renameAsset(client: Db, departmentId: string, id: string, input: Revision & { title: string }) {
  const title = normalizeWebsitePageAssetTitle(input.title);
  if (!title) return result(invalidTitle, 400);
  const asset = await readAsset(client, departmentId, id);
  if (!asset) return result(missing, 404);
  if (asset.revision !== input.expectedRevision) return result(stale, 409);
  if (asset.title === title) return result(asset);
  if (asset.revision >= maxRevision) return result(stale, 409);
  const { rows: [updated] } = await client.query<WebsitePageAsset>(`
    UPDATE website_page_assets SET title=$4,revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND withdrawn_at IS NULL RETURNING ${columns}`,
  [departmentId, id, input.expectedRevision, title]);
  return updated ? result(updated) : result(stale, 409);
}

async function withdrawAsset(client: Db, departmentId: string, id: string, input: Revision) {
  const asset = await readAsset(client, departmentId, id);
  if (!asset) return result(missing, 404);
  if (asset.revision !== input.expectedRevision || asset.revision >= maxRevision) return result(stale, 409);
  const withdrawn = await client.query(`
    UPDATE website_page_assets SET content=NULL,withdrawn_at=statement_timestamp(),revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND withdrawn_at IS NULL`, [departmentId, id, input.expectedRevision]);
  return withdrawn.rowCount ? result(undefined, 204) : result(stale, 409);
}

export function websitePageAssetDisposition(metadata: WebsitePageAssetMetadata) {
  if (metadata.kind !== "download") return "inline";
  const encoded = encodeURIComponent(metadata.fileName).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename*=UTF-8''${encoded}`;
}

async function privateContent(client: Db, departmentId: string, request: FastifyRequest<AssetParams>, reply: FastifyReply) {
  const { id } = request.params;
  const asset = await readAsset(client, departmentId, id);
  if (!asset) return result(missing, 404);
  const head = request.method === "HEAD";
  const range = parseWebsiteAssetRange(head || request.headers["if-range"] !== undefined ? undefined : request.headers.range, asset.byteCount);
  reply.header("Accept-Ranges", "bytes");
  if (range === null) {
    reply.header("Content-Range", `bytes */${asset.byteCount}`);
    return result(undefined, 416);
  }
  const offset = range === "full" ? 0 : range.start;
  const length = range === "full" ? asset.byteCount : range.end - range.start + 1;
  const bytes = head ? undefined : await readWebsitePageAssetBytes(client, departmentId, id, offset, length);
  if (bytes === null) return result(missing, 404);
  reply.type(asset.contentType)
    .header("Content-Length", length)
    .header("Content-Disposition", websitePageAssetDisposition(asset))
    .header("X-Content-Type-Options", "nosniff")
    .header("Referrer-Policy", "no-referrer")
    .header("Content-Security-Policy", "default-src 'none'; sandbox");
  if (range !== "full") reply.header("Content-Range", `bytes ${range.start}-${range.end}/${asset.byteCount}`);
  return result(bytes, range === "full" ? 200 : 206);
}

export function registerWebsitePageAssetLibrary(app: FastifyInstance, operate: AdminOperation) {
  app.register(async routes => {
    registerStoredFileUploadParser(routes);
    routes.get<{ Querystring: { q?: string; offset?: number } }>(base, {
      config, schema: { querystring: { type: "object", properties: { q: text(160), offset: { type: "integer", minimum: 0, maximum: maxRevision - pageSize } } } },
    }, (request, reply) => operate(request, reply, false,
      (client, departmentId) => listAssets(client, departmentId, request.query.q, request.query.offset ?? 0)));

    routes.post<{ Querystring: UploadQuery }>(base, {
      config, bodyLimit: maxWebsitePageAssetBytes, schema: {
        querystring: { type: "object", required: ["filename"], properties: { filename: text(255), title: text(160) } },
      },
    }, (request, reply) => operate(request, reply, true, (client, departmentId) => uploadAsset(client, departmentId, request)));

    routes.get<AssetParams>(`${base}/:id`, { config, schema: { params: idParams } },
      (request, reply) => operate(request, reply, false, async (client, departmentId) => {
        const asset = await readAsset(client, departmentId, request.params.id);
        return asset ? result(asset) : result(missing, 404);
      }));

    routes.put<AssetParams & { Body: Revision & { title: string } }>(`${base}/:id`, { config, schema: {
      params: idParams, body: { type: "object", required: ["title", "expectedRevision"], properties: { title: text(160), expectedRevision: revision } },
    } }, (request, reply) => operate(request, reply, true,
      (client, departmentId) => renameAsset(client, departmentId, request.params.id, request.body)));

    routes.delete<AssetParams & { Body: Revision }>(`${base}/:id`, { config, schema: {
      params: idParams, body: { type: "object", required: ["expectedRevision"], properties: { expectedRevision: revision } },
    } }, (request, reply) => operate(request, reply, true,
      (client, departmentId) => withdrawAsset(client, departmentId, request.params.id, request.body)));

    routes.route<AssetParams>({
      method: ["GET", "HEAD"], url: `${base}/:id/content`, exposeHeadRoute: false, config, schema: { params: idParams },
      handler: (request, reply) => operate(request, reply, false,
        (client, departmentId) => privateContent(client, departmentId, request, reply)),
    });
  });
}
