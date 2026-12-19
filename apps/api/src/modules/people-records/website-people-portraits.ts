import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { isPortraitPng } from "./portrait-png.js";
import { prepareWebsitePeoplePublication } from "./website-people-publication-source.js";

export const maxWebsitePeoplePortraitBytes = 1_048_576;
export const websitePeoplePortraitTypes = ["image/png", "image/jpeg", "image/webp"] as const;
type PortraitType = typeof websitePeoplePortraitTypes[number];
export type WebsitePeoplePortraitMetadata = { altText: string; credit: string };

type Db = Pick<PoolClient, "query">;
type StoredPortrait = { contentType: string; content: Buffer };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function supportedDimensions(width: number, height: number) {
  return width > 0 && height > 0 && width <= 2048 && height <= 2048 && width * height <= 1_000_000;
}

function isPublicJpeg(bytes: Buffer) {
  if (bytes.length < 16 || bytes.readUInt16BE(0) !== 0xffd8) return false;
  let offset = 2;
  let frame = false;
  let scan = false;
  while (offset + 1 < bytes.length) {
    if (bytes[offset++] !== 0xff) return false;
    while (bytes[offset] === 0xff) offset += 1;
    const marker = bytes[offset++];
    if (marker === 0xd9) return offset === bytes.length && frame && scan;
    if (offset + 2 > bytes.length) return false;
    const length = bytes.readUInt16BE(offset);
    const end = offset + length;
    if (length < 2 || end > bytes.length) return false;
    switch (marker) {
      case 0xe0:
        // A plain JFIF header has no thumbnail or freeform data.
        if (length !== 16 || bytes.toString("latin1", offset + 2, offset + 7) !== "JFIF\0"
          || bytes[end - 2] !== 0 || bytes[end - 1] !== 0) return false;
        break;
      case 0xee:
        if (length !== 14 || bytes.toString("latin1", offset + 2, offset + 7) !== "Adobe") return false;
        break;
      case 0xc0:
      case 0xc1:
      case 0xc2:
        if (frame || length < 11 || bytes[offset + 2] !== 8
          || !supportedDimensions(bytes.readUInt16BE(offset + 5), bytes.readUInt16BE(offset + 3))) return false;
        const components = bytes[offset + 7]!;
        if (![1, 3, 4].includes(components) || length !== 8 + components * 3) return false;
        frame = true;
        break;
      case 0xc4:
      case 0xdb:
        break; // Huffman and quantization tables.
      case 0xdd:
        if (length !== 4) return false;
        break;
      case 0xda: {
        if (!frame || length < 8 || length !== 6 + 2 * bytes[offset + 2]!) return false;
        offset = end;
        while (offset + 1 < bytes.length) {
          const value = bytes[offset]!;
          const follower = bytes[offset + 1]!;
          if (value === 0xff && follower !== 0x00 && (follower < 0xd0 || follower > 0xd7)) break;
          offset += value === 0xff ? 2 : 1;
        }
        if (offset === end) return false;
        scan = true;
        continue;
      }
      default:
        return false; // Exif, comments, ICC and unknown application payloads.
    }
    offset = end;
  }
  return false;
}

function isPublicWebp(bytes: Buffer) {
  if (bytes.length < 26 || bytes.toString("latin1", 0, 4) !== "RIFF" || bytes.readUInt32LE(4) + 8 !== bytes.length
    || bytes.toString("latin1", 8, 12) !== "WEBP") return false;
  let extended: { width: number; height: number; hasAlpha: boolean } | undefined;
  let alpha = false;
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const kind = bytes.toString("latin1", offset, offset + 4);
    const size = bytes.readUInt32LE(offset + 4);
    const start = offset + 8;
    const end = start + size + (size % 2);
    if (end > bytes.length || (size % 2 && bytes[end - 1] !== 0)) return false;
    if (kind === "VP8X") {
      // Only the alpha flag is supported. The public copy carries no custom containers or metadata chunks.
      if (offset !== 12 || size !== 10 || (bytes[start]! & ~0x10) !== 0 || bytes.readUIntLE(start + 1, 3) !== 0) return false;
      extended = { width: bytes.readUIntLE(start + 4, 3) + 1, height: bytes.readUIntLE(start + 7, 3) + 1, hasAlpha: bytes[start] === 0x10 };
    } else if (kind === "ALPH") {
      if (!extended?.hasAlpha || alpha || size < 2) return false;
      alpha = true;
    } else {
      let width: number;
      let height: number;
      if (kind === "VP8 " && size >= 11 && (bytes[start]! & 1) === 0 && bytes.readUIntBE(start + 3, 3) === 0x9d012a) {
        width = bytes.readUInt16LE(start + 6) & 0x3fff;
        height = bytes.readUInt16LE(start + 8) & 0x3fff;
        if (extended && extended.hasAlpha !== alpha) return false;
      } else if (kind === "VP8L" && size >= 6 && !alpha && bytes[start] === 0x2f) {
        const dimensions = bytes.readUInt32LE(start + 1);
        if ((dimensions >>> 29) !== 0 || (extended && extended.hasAlpha !== Boolean(dimensions & 0x10000000))) return false;
        width = (dimensions & 0x3fff) + 1;
        height = ((dimensions >>> 14) & 0x3fff) + 1;
      } else return false;
      return end === bytes.length && supportedDimensions(width, height)
        && (extended === undefined || (width === extended.width && height === extended.height));
    }
    offset = end;
  }
  return false;
}

export function isWebsitePeoplePortrait(contentType: string, content: Buffer): contentType is PortraitType {
  if (!content.length || content.length > maxWebsitePeoplePortraitBytes) return false;
  if (contentType === "image/png") return isPortraitPng(content);
  if (contentType === "image/jpeg") return isPublicJpeg(content);
  return contentType === "image/webp" && isPublicWebp(content);
}

/** The caller supplies card IDs already authorized for display in the current location. */
export async function readWebsitePeoplePortraitMetadata(db: Db, departmentId: string, cardIds: readonly string[]) {
  if (!cardIds.length) return new Map<string, WebsitePeoplePortraitMetadata>();
  const { rows } = await db.query<WebsitePeoplePortraitMetadata & { cardId: string }>(
    `SELECT card_id AS "cardId",alt_text AS "altText",credit FROM people_website_portraits
      WHERE department_id=$1 AND card_id=ANY($2::uuid[])`, [departmentId, cardIds],
  );
  return new Map(rows.map(({ cardId, ...metadata }) => [cardId, metadata]));
}

async function readPortrait(pool: Pool, pageId: string, cardId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [scope] } = await client.query<{ departmentId: string }>(
      `SELECT settings.department_id AS "departmentId"
         FROM people_website_public_settings settings JOIN departments site ON site.id=settings.department_id
         JOIN people_website_cards card ON card.department_id=settings.department_id AND card.id=$2 AND card.published_at<=now()
         JOIN people_website_portraits portrait ON portrait.department_id=card.department_id AND portrait.card_id=card.id
        WHERE settings.page_id=$1 AND settings.enabled AND settings.show_portraits AND 'people-records'=ANY(site.enabled_modules)`,
      [pageId, cardId],
    );
    let image: StoredPortrait | undefined;
    if (scope) {
      const { cte, params } = await prepareWebsitePeoplePublication(client, scope.departmentId);
      const result = await client.query<StoredPortrait>(
        `${cte}
          SELECT portrait.content_type AS "contentType",portrait.content
            FROM people_website_cards card
            JOIN people_website_portraits portrait ON portrait.department_id=card.department_id AND portrait.card_id=card.id
            LEFT JOIN website_publication_contacts person ON person.contact_id=card.contact_id
           WHERE card.department_id=$1 AND card.id=$5 AND card.published_at<=now()
             AND (person.contact_id IS NOT NULL OR (card.contact_id IS NULL AND card.manual_consent_at<=now()))
             AND octet_length(portrait.content) BETWEEN 1 AND $6`,
        [...params, cardId, maxWebsitePeoplePortraitBytes],
      );
      image = result.rows[0];
    }
    await client.query("COMMIT");
    return image && isWebsitePeoplePortrait(image.contentType, image.content) ? image : undefined;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsitePeoplePortrait(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { pageId: string; cardId: string } }>(
    "/api/public/people-records/website-people/:pageId/portraits/:cardId", async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer");
      const unavailable = () => reply.code(404).type("text/plain; charset=utf-8").send("This Website People portrait is unavailable.");
      const { pool, isDatabaseReady, activation } = context;
      const { pageId, cardId } = request.params;
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId) || !uuid.test(cardId)) return unavailable();
      try {
        const image = await readPortrait(pool, pageId.toLowerCase(), cardId.toLowerCase());
        return image ? reply.type(image.contentType).header("Content-Disposition", "inline").send(image.content) : unavailable();
      } catch (error) {
        request.log.error({ err: error }, "Could not read the public Website People portrait.");
        return unavailable();
      }
    },
  );
}

const adminPortraitPath = "/api/modules/people-records/website-people/cards/:id/portrait";
const maxRevision = 2_147_483_647;
const portraitBodyLimit = 1_500_000;
const maxBase64Length = 4 * Math.ceil(maxWebsitePeoplePortraitBytes / 3);
const portraitParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const revisionBody = {
  type: "object", additionalProperties: false, required: ["expectedRevision"],
  properties: { expectedRevision: { type: "integer", minimum: 1, maximum: maxRevision } },
} as const;

type PortraitRevision = { expectedRevision: number };
type PortraitUpload = PortraitRevision & WebsitePeoplePortraitMetadata & { contentType: string; base64: string };
type AdminPortrait = WebsitePeoplePortraitMetadata & { contentType: PortraitType };
type PortraitState = { cardRevision: number; publishedAt: Date | null; portrait: AdminPortrait | null };
type PortraitAction = { mode: "get" } | { mode: "image" } | { mode: "remove"; input: PortraitRevision } | { mode: "upload"; input: PortraitUpload };
type AdminResult = { status: number; body: unknown; imageType?: PortraitType };

const stale = { error: "This Website People card changed. Reload before saving." };
const denied = { error: "Site administrator access is required to manage Website People portraits." };
const unavailable = { error: "Website People portraits are temporarily unavailable." };
const invalidPortrait = { error: "Choose a safe PNG, JPEG or WebP portrait up to 1 MiB with plain alt text and credit." };

async function readPortraitAuthority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
  const { rows: [site] } = await client.query<{ enabled: boolean }>(
    `SELECT 'people-records'=ANY(site.enabled_modules) AS enabled
         FROM departments site JOIN department_memberships membership ON membership.department_id=site.id
         JOIN app_users account ON account.id=membership.user_id
        WHERE site.id=$1 AND membership.user_id=$2 AND membership.role='site_admin'
          AND account.is_enabled AND NOT account.is_service_user
          AND NOT (account.must_change_password AND account.can_change_password)
        ${write ? "FOR SHARE OF site,membership,account" : ""}`,
    [departmentId, userId],
  );
  if (!site) return { status: 403, body: denied };
  return site.enabled ? null : { status: 404, body: { error: "People Records is disabled for this location." } };
}

async function readPortraitState(client: PoolClient, departmentId: string, cardId: string, write: boolean) {
  const { rows: [state] } = await client.query<PortraitState>(
    `SELECT card.revision AS "cardRevision",card.published_at AS "publishedAt",
              CASE WHEN portrait.card_id IS NOT NULL THEN jsonb_build_object(
                'contentType',portrait.content_type,'altText',portrait.alt_text,'credit',portrait.credit) END AS portrait
         FROM people_website_cards card LEFT JOIN people_website_portraits portrait
           ON portrait.department_id=card.department_id AND portrait.card_id=card.id
        WHERE card.department_id=$1 AND card.id=$2 ${write ? "FOR UPDATE OF card" : ""}`,
    [departmentId, cardId],
  );
  return state;
}

async function changePortrait(client: PoolClient, departmentId: string, cardId: string, action: PortraitAction): Promise<AdminResult> {
  if (action.mode === "image") {
    const { rows: [image] } = await client.query<StoredPortrait>(
      `SELECT content_type AS "contentType",content FROM people_website_portraits
        WHERE department_id=$1 AND card_id=$2 AND octet_length(content) BETWEEN 1 AND $3`,
      [departmentId, cardId, maxWebsitePeoplePortraitBytes],
    );
    return image && isWebsitePeoplePortrait(image.contentType, image.content)
      ? { status: 200, body: image.content, imageType: image.contentType }
      : { status: 404, body: { error: "This Website People portrait is unavailable." } };
  }
  const current = await readPortraitState(client, departmentId, cardId, action.mode !== "get");
  if (!current) return { status: 404, body: { error: "Website People card was not found." } };
  if (action.mode === "get") return { status: 200, body: current };
  if (current.cardRevision !== action.input.expectedRevision) return { status: 409, body: stale };
  if (action.mode === "remove" && !current.portrait) return { status: 200, body: current };
  if (current.cardRevision >= maxRevision) return { status: 409, body: stale };

  let portrait: AdminPortrait | null = null;
  if (action.mode === "upload") {
    const { contentType, base64 } = action.input;
    const altText = action.input.altText.trim();
    const credit = action.input.credit.trim();
    if (base64.length > maxBase64Length || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)
      || /\p{Cc}/u.test(altText + credit)) return { status: 400, body: invalidPortrait };
    const content = Buffer.from(base64, "base64");
    if (content.toString("base64") !== base64 || !isWebsitePeoplePortrait(contentType, content)) return { status: 400, body: invalidPortrait };
    await client.query(
      `INSERT INTO people_website_portraits(department_id,card_id,content_type,content,alt_text,credit)
        VALUES($1,$2,$3,$4,$5,$6)
        ON CONFLICT(department_id,card_id) DO UPDATE SET content_type=EXCLUDED.content_type,content=EXCLUDED.content,
          alt_text=EXCLUDED.alt_text,credit=EXCLUDED.credit`, [departmentId, cardId, contentType, content, altText, credit],
    );
    portrait = { contentType, altText, credit };
  } else {
    await client.query("DELETE FROM people_website_portraits WHERE department_id=$1 AND card_id=$2", [departmentId, cardId]);
  }
  const { rows: [next] } = await client.query<Omit<PortraitState, "portrait">>(
    `UPDATE people_website_cards SET revision=revision+1,
              published_at=CASE WHEN $3 THEN NULL ELSE published_at END,
              manual_consent_at=CASE WHEN $3 THEN NULL ELSE manual_consent_at END
        WHERE department_id=$1 AND id=$2 RETURNING revision AS "cardRevision",published_at AS "publishedAt"`,
    [departmentId, cardId, action.mode === "upload"],
  );
  return next ? { status: 200, body: { ...next, portrait } } : { status: 409, body: stale };
}

export function registerWebsitePeoplePortraitAdmin(app: FastifyInstance, context: ModuleServerContext) {
  async function noStore(_request: FastifyRequest, reply: FastifyReply, payload: unknown) {
    reply.header("Cache-Control", "private, no-store");
    return payload;
  }

  async function run(request: FastifyRequest, reply: FastifyReply, id: string, action: PortraitAction) {
    const { pool, isDatabaseReady, activation } = context;
    if (!pool || !isDatabaseReady() || !activation.isEnabled()) return reply.code(503).send(unavailable);
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    const write = action.mode === "upload" || action.mode === "remove";
    if (write && !context.validateMutation(request, reply)) return reply;
    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      if (write) {
        if (!await context.lockDepartmentForWrite(client, departmentId)) {
          await client.query("ROLLBACK");
          return reply.code(423).send({ error: "This location is read-only." });
        }
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-people:' || $1::text,0))", [departmentId]);
      }
      const rejected = await readPortraitAuthority(client, departmentId, user.id, write);
      const result = rejected ?? await changePortrait(client, departmentId, id.toLowerCase(), action);
      await client.query(result.status < 400 ? "COMMIT" : "ROLLBACK");
      if ("imageType" in result && result.imageType) {
        reply.type(result.imageType).header("Content-Disposition", "inline").header("X-Content-Type-Options", "nosniff");
      }
      return reply.code(result.status).send(result.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  const options = { onSend: noStore, config: { realtimeBroadcast: false as const } };
  app.get<{ Params: { id: string } }>(adminPortraitPath, {
    ...options, schema: { params: portraitParams },
  }, (request, reply) => run(request, reply, request.params.id, { mode: "get" }));
  app.get<{ Params: { id: string } }>(adminPortraitPath + "/image", {
    ...options, schema: { params: portraitParams },
  }, (request, reply) => run(request, reply, request.params.id, { mode: "image" }));
  app.put<{ Params: { id: string }; Body: PortraitUpload }>(adminPortraitPath, {
    ...options, bodyLimit: portraitBodyLimit,
    schema: { params: portraitParams, body: {
      ...revisionBody,
      required: [...revisionBody.required, "contentType", "base64", "altText", "credit"],
      properties: { ...revisionBody.properties,
        contentType: { type: "string", enum: websitePeoplePortraitTypes },
        base64: { type: "string", minLength: 4, maxLength: maxBase64Length },
        altText: { type: "string", maxLength: 300 }, credit: { type: "string", maxLength: 120 },
      },
    } },
  }, (request, reply) => run(request, reply, request.params.id, { mode: "upload", input: request.body }));
  app.delete<{ Params: { id: string }; Body: PortraitRevision }>(adminPortraitPath, {
    ...options, schema: { params: portraitParams, body: revisionBody },
  }, (request, reply) => run(request, reply, request.params.id, { mode: "remove", input: request.body }));
}
