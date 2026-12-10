import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { isWebsitePeoplePortrait, maxWebsitePeoplePortraitBytes, websitePeoplePortraitTypes } from "../people-records/website-people-portraits.js";
import { maxRevision, normalizeWebsitePageId, websitePageLine } from "./model.js";

export const maxWebsitePageImageBytes = maxWebsitePeoplePortraitBytes;
export const websitePageImageTypes = websitePeoplePortraitTypes;
export const isWebsitePageImage = isWebsitePeoplePortrait;

type ImageType = typeof websitePageImageTypes[number];
type Db = Pick<PoolClient, "query">;
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type AdminOperation = (request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) => Promise<FastifyReply>;
type ScopedImage = { Params: { id: string } };
type Revision = { expectedRevision: number };

export type WebsitePageImageMetadata = { altText: string; credit: string; focalX: number; focalY: number };

type MetadataInput = WebsitePageImageMetadata & { label?: string };
type Upload = MetadataInput & { contentType: ImageType; base64: string };
type LibraryImage = WebsitePageImageMetadata & {
  id: string; revision: number; label: string; contentType: ImageType; byteCount: number; createdAt: Date;
};
type StoredImage = { contentType: string; content: Buffer };
type WebsitePageImageBytes = { contentType: ImageType; content: Buffer };

const base = "/api/modules/website-pages/images";
const pageSize = 50;
const base64Limit = 4 * Math.ceil(maxWebsitePageImageBytes / 3);
const uploadBodyLimit = 1_500_000;
const invalidMetadata = { error: "Enter valid plain alternative text, credit and focal coordinates." };
const invalidImage = { error: "Choose a PNG, JPEG or WebP image without embedded metadata, no larger than 1 MiB." };
const missing = { error: "Website image not found." };
const stale = { error: "This Website image changed. Reload before saving." };
const config = { realtimeBroadcast: false } as const;
const columns = `id,revision,label,alt_text AS "altText",credit,focal_x AS "focalX",focal_y AS "focalY",
  content_type AS "contentType",byte_count AS "byteCount",created_at AS "createdAt"`;

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function coordinate(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 100;
}

export function normalizeWebsitePageImageMetadata(value: unknown): WebsitePageImageMetadata | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = value as Record<string, unknown>;
  const altText = websitePageLine(fields.altText, 300), credit = websitePageLine(fields.credit, 120);
  // An explicit empty alternative text describes a decorative image. Whitespace is not an explicit empty value.
  if (altText === null || (altText === "" && fields.altText !== "") || credit === null
    || !coordinate(fields.focalX) || !coordinate(fields.focalY)) return null;
  return { altText, credit, focalX: fields.focalX, focalY: fields.focalY };
}

export function decodeWebsitePageImage(contentType: string, encoded: string) {
  if (encoded.length < 4 || encoded.length > base64Limit || encoded.length % 4 !== 0
    || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) return null;
  const bytes = Buffer.from(encoded, "base64");
  return bytes.toString("base64") === encoded && isWebsitePageImage(contentType, bytes) ? bytes : null;
}

async function readLibraryImage(client: Db, departmentId: string, id: string) {
  const { rows: [image] } = await client.query<LibraryImage>(
    `SELECT ${columns} FROM website_page_images WHERE department_id=$1 AND id=$2 AND withdrawn_at IS NULL`,
    [departmentId, id],
  );
  return image;
}

/** Load public-safe properties only after establishing the page's location and selected image references. */
export async function readWebsitePageImageMetadata(client: Db, departmentId: string, ids: readonly string[]) {
  const scoped = normalizeWebsitePageId(departmentId);
  const selected = [...new Set(ids.flatMap(id => normalizeWebsitePageId(id) ?? []))];
  if (!scoped || !selected.length) return new Map<string, WebsitePageImageMetadata>();
  const { rows } = await client.query<WebsitePageImageMetadata & { id: string }>(`
    SELECT id,alt_text AS "altText",credit,focal_x AS "focalX",focal_y AS "focalY"
      FROM website_page_images WHERE department_id=$1 AND id=ANY($2::uuid[]) AND withdrawn_at IS NULL`,
  [scoped, selected]);
  return new Map(rows.map(({ id, ...metadata }) => [id, metadata]));
}

/** This is a storage read. The caller must authorize a private preview or a live page's exact image reference. */
export async function readWebsitePageImageBytes(client: Db, departmentId: string, imageId: string): Promise<WebsitePageImageBytes | null> {
  const scope = normalizeWebsitePageId(departmentId), id = normalizeWebsitePageId(imageId);
  if (!scope || !id) return null;
  const { rows: [image] } = await client.query<StoredImage>(`
    SELECT content_type AS "contentType",content FROM website_page_images
     WHERE department_id=$1 AND id=$2 AND withdrawn_at IS NULL AND octet_length(content) BETWEEN 1 AND $3`,
  [scope, id, maxWebsitePageImageBytes]);
  return image && isWebsitePageImage(image.contentType, image.content)
    ? { contentType: image.contentType, content: image.content } : null;
}

async function uploadImage(client: Db, departmentId: string, input: Upload) {
  const metadata = normalizeWebsitePageImageMetadata(input);
  const label = websitePageLine(input.label ?? "", 120);
  if (!metadata || label === null) return result(invalidMetadata, 400);
  const bytes = decodeWebsitePageImage(input.contentType, input.base64);
  if (!bytes) return result(invalidImage, 400);
  const { altText, credit, focalX, focalY } = metadata;
  const { rows: [image] } = await client.query<LibraryImage>(`
    INSERT INTO website_page_images(department_id,id,revision,label,alt_text,credit,focal_x,focal_y,content_type,byte_count,content)
    VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING ${columns}`,
  [departmentId, randomUUID(), label, altText, credit, focalX, focalY, input.contentType, bytes.length, bytes]);
  return result(image, 201);
}

async function editImage(client: Db, departmentId: string, id: string, input: MetadataInput & Revision) {
  const image = await readLibraryImage(client, departmentId, id);
  if (!image) return result(missing, 404);
  if (image.revision !== input.expectedRevision) return result(stale, 409);
  const metadata = normalizeWebsitePageImageMetadata(input);
  const label = input.label === undefined ? image.label : websitePageLine(input.label, 120);
  if (!metadata || label === null) return result(invalidMetadata, 400);
  const { altText, credit, focalX, focalY } = metadata;
  if (label === image.label && altText === image.altText && credit === image.credit && focalX === image.focalX && focalY === image.focalY) {
    return result(image);
  }
  if (image.revision >= maxRevision) return result(stale, 409);
  const { rows: [updated] } = await client.query<LibraryImage>(`
    UPDATE website_page_images SET label=$4,alt_text=$5,credit=$6,focal_x=$7,focal_y=$8,revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND withdrawn_at IS NULL RETURNING ${columns}`,
  [departmentId, id, input.expectedRevision, label, altText, credit, focalX, focalY]);
  return updated ? result(updated) : result(stale, 409);
}

async function withdrawImage(client: Db, departmentId: string, id: string, input: Revision) {
  const image = await readLibraryImage(client, departmentId, id);
  if (!image) return result(missing, 404);
  if (image.revision !== input.expectedRevision || image.revision >= maxRevision) return result(stale, 409);
  const withdrawn = await client.query(`
    UPDATE website_page_images SET content=NULL,withdrawn_at=statement_timestamp(),revision=revision+1
     WHERE department_id=$1 AND id=$2 AND revision=$3 AND withdrawn_at IS NULL`, [departmentId, id, input.expectedRevision]);
  return withdrawn.rowCount ? result(undefined, 204) : result(stale, 409);
}

const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const revision = { type: "integer", minimum: 1, maximum: maxRevision };
const focal = { type: "integer", minimum: 0, maximum: 100 };
const text = (maxLength: number) => ({ type: "string", maxLength });
const metadata = { label: text(120), altText: text(300), credit: text(120), focalX: focal, focalY: focal };
const requiredMetadata = ["altText", "credit", "focalX", "focalY"];
const revisionOnly = { type: "object", additionalProperties: false,
  required: ["expectedRevision"], properties: { expectedRevision: revision } };

async function requireExplicitAlt(request: FastifyRequest<{ Body: MetadataInput }>, reply: FastifyReply) {
  if (typeof request.body?.altText !== "string") return reply.code(400).send(invalidMetadata);
}

export function registerWebsitePageImageLibrary(app: FastifyInstance, operate: AdminOperation) {
  app.get<{ Querystring: { q?: string; offset?: number } }>(base, { schema: { querystring: {
    type: "object", additionalProperties: false,
    properties: { q: text(120), offset: { type: "integer", minimum: 0, maximum: 2_147_483_647 } },
  } } }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "", offset = request.query.offset ?? 0;
    if (q.includes("\0")) return result({ images: [], nextOffset: null });
    const { rows } = await client.query<LibraryImage>(`
      SELECT ${columns} FROM website_page_images WHERE department_id=$1 AND withdrawn_at IS NULL
        AND (strpos(lower(label),lower($2))>0 OR strpos(lower(alt_text),lower($2))>0 OR strpos(lower(credit),lower($2))>0)
      ORDER BY created_at DESC,id LIMIT $3 OFFSET $4`, [departmentId, q, pageSize + 1, offset]);
    return result({ images: rows.slice(0, pageSize), nextOffset: rows.length > pageSize ? offset + pageSize : null });
  }));
  app.post<{ Body: Upload }>(base, { config, bodyLimit: uploadBodyLimit, preValidation: requireExplicitAlt, schema: { body: {
    type: "object", additionalProperties: false,
    required: [...requiredMetadata, "contentType", "base64"], properties: { ...metadata,
      contentType: { type: "string", enum: websitePageImageTypes },
      base64: { type: "string", minLength: 4, maxLength: base64Limit } },
  } } }, (request, reply) => operate(request, reply, true, (client, departmentId) => uploadImage(client, departmentId, request.body)));
  app.get<ScopedImage>(base + "/:id", { schema: { params: idParams } }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId) => {
      const image = await readLibraryImage(client, departmentId, request.params.id);
      return image ? result(image) : result(missing, 404);
    }));
  app.put<ScopedImage & { Body: Revision & MetadataInput }>(base + "/:id", { config, preValidation: requireExplicitAlt, schema: { params: idParams, body: {
    type: "object", additionalProperties: false, required: [...requiredMetadata, "expectedRevision"],
    properties: { ...metadata, expectedRevision: revision },
  } } }, (request, reply) => operate(request, reply, true, (client, departmentId) =>
    editImage(client, departmentId, request.params.id, request.body)));
  app.delete<ScopedImage & { Body: Revision }>(base + "/:id", { config, schema: { params: idParams, body: revisionOnly } },
    (request, reply) => operate(request, reply, true, (client, departmentId) =>
      withdrawImage(client, departmentId, request.params.id, request.body)));
  app.get<ScopedImage>(base + "/:id/content", { schema: { params: idParams } }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId) => {
      const image = await readWebsitePageImageBytes(client, departmentId, request.params.id);
      if (!image) return result(missing, 404);
      reply.type(image.contentType).header("Content-Disposition", "inline").header("X-Content-Type-Options", "nosniff")
        .header("Referrer-Policy", "no-referrer").header("Content-Security-Policy", "default-src 'none'; sandbox");
      return result(image.content);
    }));
}
