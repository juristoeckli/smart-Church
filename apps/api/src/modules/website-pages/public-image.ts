import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { readWebsitePageImageBytes } from "./image-library.js";
import { maxWebsitePageDepth, normalizeWebsitePageId, websitePagesModuleId } from "./model.js";
import { readWebsiteSiteBrandingSnapshot, websiteBrandingImageIds } from "./site-branding.js";

const base = "/api/public/website-pages-media/";
const brandingBase = "/api/public/website-branding-media/";
type Params = { siteId: string; pageId?: string; imageId: string };
type Image = Awaited<ReturnType<typeof readWebsitePageImageBytes>>;
type Context = Pick<ModuleServerContext, "activation" | "isDatabaseReady" | "pool">;

export function websitePageImageHref(siteId: string, pageId: string, imageId: string) {
  return base + siteId + "/" + pageId + "/" + imageId;
}

export function websiteBrandingImageHref(siteId: string, imageId: string) {
  return brandingBase + siteId + "/" + imageId;
}

async function readImageSnapshot(pool: Pool, load: (client: PoolClient) => Promise<Image>) {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const asset = await load(client);
    await client.query("COMMIT");
    return asset;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export async function readPublishedWebsiteMediaDepartment(
  client: PoolClient, siteId: string, pageId: string, mediaId: string, kind: "image" | "asset",
) {
  const { rows: [owner] } = await client.query<{ department_id: string }>(`
    WITH RECURSIVE site AS (
      SELECT settings.department_id FROM website_page_settings settings JOIN departments department ON department.id=settings.department_id
       WHERE settings.site_id=$1 AND settings.enabled AND $5=ANY(department.enabled_modules)
    ), ancestry AS (
      SELECT page.department_id,page.published->>'parentId' AS parent,1 AS depth
        FROM site JOIN website_pages page USING(department_id)
       WHERE page.id=$2 AND page.published_at<=transaction_timestamp()
         AND (($6='asset' AND page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','asset','assetId',$3::text)))
           OR ($6='asset' AND (page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','video','assetId',$3::text))
                OR page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','video','mobileAssetId',$3::text))))
           OR ($6='image' AND (page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','image','imageId',$3::text))
           OR page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','gallery','imageIds',jsonb_build_array($3::text)))
           OR page.published->'seo'->>'imageId'=$3::text
           OR page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','teaser','cards',jsonb_build_array(jsonb_build_object('imageId',$3::text))))
           OR page.published->'blocks' @> jsonb_build_array(jsonb_build_object('type','slider','slides',jsonb_build_array(jsonb_build_object('imageId',$3::text))))
           OR EXISTS (
             SELECT 1 FROM jsonb_array_elements(page.published->'blocks') AS block
             JOIN website_contact_forms form ON form.department_id=page.department_id AND form.id::text=block->>'formId'
             WHERE block->>'type'='contact-form' AND block->>'imageId'=$3::text AND form.archived_at IS NULL
               AND (form.store_inbox OR cardinality(form.email_recipients)>0)
               AND (block->>'opensAt' IS NULL OR (block->>'opensAt')::timestamptz<=transaction_timestamp())
               AND (block->>'closesAt' IS NULL OR (block->>'closesAt')::timestamptz>transaction_timestamp())
           )
           OR page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','image','imageId',$3::text))
           OR page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','image','mobileImageId',$3::text))
           OR page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','video','posterImageId',$3::text))
           OR page.published->'header'->'slides' @> jsonb_build_array(jsonb_build_object('type','video','mobilePosterImageId',$3::text)))))
      UNION ALL
      SELECT parent.department_id,parent.published->>'parentId',ancestry.depth + 1
        FROM ancestry JOIN website_pages parent ON parent.department_id=ancestry.department_id AND parent.id=ancestry.parent::uuid
       WHERE ancestry.depth<$4 AND parent.published_at<=transaction_timestamp()
    )
    SELECT department_id FROM ancestry WHERE parent IS NULL`,
  [siteId, pageId, mediaId, maxWebsitePageDepth, websitePagesModuleId, kind]);
  return owner?.department_id ?? null;
}

async function readBrandingImage(client: PoolClient, siteId: string, imageId: string) {
  const { rows: [owner] } = await client.query<{ department_id: string }>(`
    SELECT settings.department_id FROM website_page_settings settings
    JOIN departments department ON department.id=settings.department_id
    WHERE settings.site_id=$1 AND settings.enabled AND $2=ANY(department.enabled_modules)`,
  [siteId, websitePagesModuleId]);
  if (!owner) return null;
  const setting = await readWebsiteSiteBrandingSnapshot(client, owner.department_id);
  if (!setting || !websiteBrandingImageIds(setting.branding).includes(imageId)) return null;
  return readWebsitePageImageBytes(client, owner.department_id, imageId);
}

export function registerPublicWebsitePageImages(app: FastifyInstance, context: Context) {
  function register(path: string, load: (client: PoolClient, siteId: string, imageId: string, pageId?: string) => Promise<Image>) {
    app.get<{ Params: Params }>(path, async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox");
      const { pool, activation, isDatabaseReady } = context;
      const siteId = normalizeWebsitePageId(request.params.siteId);
      const imageId = normalizeWebsitePageId(request.params.imageId);
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !siteId || !imageId) return reply.code(404).send();
      try {
        const asset = await readImageSnapshot(pool, client => load(client, siteId, imageId, request.params.pageId));
        if (!asset) return reply.code(404).send();
        return reply.type(asset.contentType).header("Content-Disposition", "inline").send(asset.content);
      } catch (error) {
        request.log.error({ err: error }, "Could not read the public website page image.");
        return reply.code(404).send();
      }
    });
  }
  register(base + ":siteId/:pageId/:imageId", async (client, siteId, imageId, rawPageId) => {
    const pageId = normalizeWebsitePageId(rawPageId);
    const department = pageId ? await readPublishedWebsiteMediaDepartment(client, siteId, pageId, imageId, "image") : null;
    return department ? readWebsitePageImageBytes(client, department, imageId) : null;
  });
  register(brandingBase + ":siteId/:imageId", readBrandingImage);
}
