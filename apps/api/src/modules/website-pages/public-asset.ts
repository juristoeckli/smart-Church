import { Readable } from "node:stream";
import type { FastifyInstance } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { readWebsitePageAssetBytes, readWebsitePageAssetMetadata, websitePageAssetDisposition } from "./asset-library.js";
import { parseWebsiteAssetRange } from "./asset-media.js";
import { normalizeWebsitePageId } from "./model.js";
import { readPublishedWebsiteMediaDepartment } from "./public-image.js";

const base = "/api/public/website-page-assets/";
const chunkBytes = 512 * 1024;
type Params = { siteId: string; pageId: string; assetId: string };
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool">;

export function websitePageAssetHref(siteId: string, pageId: string, assetId: string) {
  return base + siteId + "/" + pageId + "/" + assetId;
}

export function registerPublicWebsitePageAssets(app: FastifyInstance, context: Context) {
  app.route<{ Params: Params; Querystring: Record<string, unknown> }>({
    method: ["GET", "HEAD"], url: base + ":siteId/:pageId/:assetId", exposeHeadRoute: false,
    async handler(request, reply) {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox");
      const { pool, activation, isDatabaseReady } = context;
      const siteId = normalizeWebsitePageId(request.params.siteId);
      const pageId = normalizeWebsitePageId(request.params.pageId);
      const assetId = normalizeWebsitePageId(request.params.assetId);
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !siteId || !pageId || !assetId) return reply.code(404).send();

      const client = await pool.connect().catch(error => {
        request.log.error({ err: error }, "Could not connect to the website asset database.");
        return null;
      });
      if (!client) return reply.code(503).send();
      const database = pool;
      let released = false;
      const close = async () => {
        if (released) return;
        released = true;
        try {
          await client.query("ROLLBACK");
          client.release();
        } catch (error) {
          client.release(error instanceof Error ? error : true);
        }
      };

      try {
        await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
        const department = await readPublishedWebsiteMediaDepartment(client, siteId, pageId, assetId, "asset", request.headers.cookie, request.query);
        if (!department) return reply.code(404).send();
        const asset = (await readWebsitePageAssetMetadata(client, department, [assetId])).get(assetId);
        if (!asset) return reply.code(404).send();
        const head = request.method === "HEAD";
        const range = parseWebsiteAssetRange(head || request.headers["if-range"] ? undefined : request.headers.range, asset.byteCount);
        reply.header("Accept-Ranges", "bytes");
        if (!range) return reply.header("Content-Range", "bytes */" + asset.byteCount).code(416).send();

        const start = range === "full" ? 0 : range.start;
        const end = range === "full" ? asset.byteCount - 1 : range.end;
        // Open the response against one published representation. Later chunks do not keep a database
        // slot occupied while a client is waiting to read, and cannot cross into a replaced asset.
        const firstLength = Math.min(chunkBytes, end - start + 1);
        const first = head ? null : await readWebsitePageAssetBytes(client, department, assetId, start, firstLength);
        let hash: string | undefined;
        if (!head && first?.length !== firstLength) return reply.code(404).send();
        if (!head && start + firstLength <= end) {
          const { rows: [identity] } = await client.query<{ sha256: string }>(
            "SELECT sha256 FROM website_page_assets WHERE department_id=$1 AND id=$2", [department, assetId],
          );
          if (!identity) return reply.code(404).send();
          hash = identity.sha256;
        }
        await close();
        reply.type(asset.contentType).header("Content-Disposition", websitePageAssetDisposition(asset))
          .header("Content-Length", end - start + 1);
        if (range !== "full") reply.code(206).header("Content-Range", `bytes ${start}-${end}/${asset.byteCount}`);
        if (!first || !hash) return reply.send(first ?? undefined);

        async function* readChunks(owner: string, id: string, firstChunk: Buffer, expectedHash: string) {
          yield firstChunk;
          for (let offset = start + firstChunk.length; offset <= end; offset += chunkBytes) {
            if (reply.raw.destroyed) return;
            const length = Math.min(chunkBytes, end - offset + 1);
            const data = await readWebsitePageAssetBytes(database, owner, id, offset, length, expectedHash);
            if (data?.length !== length) throw new Error("Website asset bytes are unavailable.");
            yield data;
          }
        }
        const stream = Readable.from(readChunks(department, assetId, first, hash), { objectMode: false });
        const abort = () => { stream.destroy(); };
        stream.once("close", () => { reply.raw.off("close", abort); });
        reply.raw.once("close", abort);
        if (reply.raw.destroyed) abort();
        return reply.send(stream);
      } catch (error) {
        request.log.error({ err: error }, "Could not read the public website page asset.");
        return reply.code(503).send();
      } finally {
        await close();
      }
    },
  });
}
