import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { readWebsitePageImageBytes } from "./image-library.js";
import { normalizeWebsitePageId, visibleWebsitePageContent, websitePageAssetIds, websitePageContentImageIds } from "./model.js";
import { websitePageHeaderVideoIds } from "./header-slides.js";
import { flattenWebsitePageBlocks } from "./page-containers.js";
import { isWebsiteContactFormBlockOpen } from "./contact-form-block.js";
import { isWebsiteContactFormAccepting, readWebsiteContactForm } from "./contact-forms.js";
import { readEnabledWebsiteDepartment, readPublishedWebsitePageReference } from "./published-page-reference.js";
import { readWebsiteSidebarBlocks } from "./sidebar-library.js";
import { readWebsiteOverview } from "./overview-source.js";
import { isWebsitePageAccessGranted } from "./public-page-password.js";
import { readPublishedNativeContentReference } from "./native-content-source.js";
import { websiteNativeMediaTarget } from "./native-content-path.js";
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
  client: PoolClient, siteId: string, pageId: string, mediaId: string, kind: "image" | "asset", cookieHeader?: string,
  query: Record<string, unknown> = {},
) {
  const native = ["sourceId", "kind", "occurrence"].some(key => Object.hasOwn(query, key));
  const target = native ? websiteNativeMediaTarget(pageId, query) : null;
  if (native && !target) return null;
  const page = target ? await readPublishedNativeContentReference(client, siteId, target) : await readPublishedWebsitePageReference(client, siteId, pageId);
  if (!page) return null;
  const { departmentId, now } = page;
  if (!target && !await isWebsitePageAccessGranted(client, departmentId, siteId, pageId, page.content, cookieHeader, now)) return null;
  const content = visibleWebsitePageContent(page.content, now);
  const blocks = [...content.blocks, ...await readWebsiteSidebarBlocks(client, departmentId, content, now)];
  if (kind === "asset") {
    const referenced = websitePageAssetIds(blocks).includes(mediaId) || websitePageHeaderVideoIds(content.header).includes(mediaId);
    return referenced ? departmentId : null;
  }
  if (websitePageContentImageIds({ ...content, overview: undefined, blocks }, false).includes(mediaId)) return departmentId;
  if (content.overview?.showImages && content.overview.placeholderImageId === mediaId) {
    const overview = await readWebsiteOverview(client, departmentId, content.overview);
    if (overview?.placeholder?.id === mediaId) return departmentId;
  }
  const forms = new Set(flattenWebsitePageBlocks(blocks).flatMap(block =>
    block.type === "contact-form" && block.imageId === mediaId && isWebsiteContactFormBlockOpen(block, now) ? [block.formId] : []));
  for (const id of forms) if (isWebsiteContactFormAccepting(await readWebsiteContactForm(client, departmentId, id))) return departmentId;
  return null;
}

async function readBrandingImage(client: PoolClient, siteId: string, imageId: string) {
  const department = await readEnabledWebsiteDepartment(client, siteId);
  if (!department) return null;
  const setting = await readWebsiteSiteBrandingSnapshot(client, department);
  if (!setting || !websiteBrandingImageIds(setting.branding).includes(imageId)) return null;
  return readWebsitePageImageBytes(client, department, imageId);
}

export function registerPublicWebsitePageImages(app: FastifyInstance, context: Context) {
  function register(path: string, load: (client: PoolClient, siteId: string, imageId: string, pageId?: string, cookieHeader?: string, query?: Record<string, unknown>) => Promise<Image>) {
    app.get<{ Params: Params; Querystring: Record<string, unknown> }>(path, async (request, reply) => {
      reply.header("Cache-Control", "no-store").header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff").header("Content-Security-Policy", "default-src 'none'; sandbox");
      const { pool, activation, isDatabaseReady } = context;
      const siteId = normalizeWebsitePageId(request.params.siteId);
      const imageId = normalizeWebsitePageId(request.params.imageId);
      if (!pool || !isDatabaseReady() || !activation.isEnabled() || !siteId || !imageId) return reply.code(404).send();
      try {
        const asset = await readImageSnapshot(pool, client => load(client, siteId, imageId, request.params.pageId, request.headers.cookie, request.query));
        if (!asset) return reply.code(404).send();
        return reply.type(asset.contentType).header("Content-Disposition", "inline").send(asset.content);
      } catch (error) {
        request.log.error({ err: error }, "Could not read the public website page image.");
        return reply.code(404).send();
      }
    });
  }
  register(base + ":siteId/:pageId/:imageId", async (client, siteId, imageId, rawPageId, cookieHeader, query) => {
    const pageId = normalizeWebsitePageId(rawPageId);
    const department = pageId ? await readPublishedWebsiteMediaDepartment(client, siteId, pageId, imageId, "image", cookieHeader, query) : null;
    return department ? readWebsitePageImageBytes(client, department, imageId) : null;
  });
  register(brandingBase + ":siteId/:imageId", readBrandingImage);
}
