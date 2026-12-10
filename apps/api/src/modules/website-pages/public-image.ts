import type { FastifyInstance } from "fastify";
import type { Pool } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { readWebsitePageImageBytes } from "./image-library.js";
import { maxWebsitePageDepth, normalizeWebsitePageId, websitePagesModuleId } from "./model.js";

const base = "/api/public/website-pages-media/";
type Params = { siteId: string; pageId: string; imageId: string };
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool">;

export function websitePageImageHref(siteId: string, pageId: string, imageId: string) {
  return base + siteId + "/" + pageId + "/" + imageId;
}

async function readPublishedImage(pool: Pool, siteId: string, pageId: string, imageId: string) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const { rows: [owner] } = await client.query<{ department_id: string }>(`
      WITH RECURSIVE site AS (
        SELECT settings.department_id FROM website_page_settings settings JOIN departments department ON department.id=settings.department_id
         WHERE settings.site_id=$1 AND settings.enabled AND $5=ANY(department.enabled_modules)
      ), ancestry AS (
        SELECT page.department_id,page.published->>'parentId' AS parent,1 AS depth
          FROM site JOIN website_pages page USING(department_id)
         WHERE page.id=$2 AND page.published_at<=transaction_timestamp()
           AND (page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','image','imageId',$3::text))
             OR page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','gallery','imageIds',jsonb_build_array($3::text)))
             OR page.published->'seo'->>'imageId'=$3::text)
        UNION ALL
        SELECT parent.department_id,parent.published->>'parentId',ancestry.depth + 1
          FROM ancestry JOIN website_pages parent ON parent.department_id=ancestry.department_id AND parent.id=ancestry.parent::uuid
         WHERE ancestry.depth<$4 AND parent.published_at<=transaction_timestamp()
      )
      SELECT department_id FROM ancestry WHERE parent IS NULL`,
    [siteId, pageId, imageId, maxWebsitePageDepth, websitePagesModuleId]);
    const asset = owner ? await readWebsitePageImageBytes(client, owner.department_id, imageId) : null;
    await client.query("COMMIT");
    return asset;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsitePageImages(app: FastifyInstance, context: Context) {
  app.get<{ Params: Params }>(base + ":siteId/:pageId/:imageId", async (request, reply) => {
    reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox");
    const { pool, activation, isDatabaseReady } = context;
    const siteId = normalizeWebsitePageId(request.params.siteId);
    const pageId = normalizeWebsitePageId(request.params.pageId);
    const imageId = normalizeWebsitePageId(request.params.imageId);
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !siteId || !pageId || !imageId) return reply.code(404).send();
    try {
      const asset = await readPublishedImage(pool, siteId, pageId, imageId);
      if (!asset) return reply.code(404).send();
      return reply.type(asset.contentType).header("Content-Disposition", "inline").send(asset.content);
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public website page image.");
      return reply.code(404).send();
    }
  });
}
