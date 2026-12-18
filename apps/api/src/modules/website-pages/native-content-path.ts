import type { PoolClient } from "pg";
import { isServerModuleEnabled } from "../module-sdk.js";
import { normalizeWebsiteNativeTarget, type WebsiteNativeContentKind, type WebsiteNativeContentTarget } from "@smart-church/contracts";

export { websiteNativeContentKinds, isWebsiteNativeContentKind, normalizeWebsiteNativeTarget, type WebsiteNativeContentKind, type WebsiteNativeContentTarget } from "@smart-church/contracts";

export const websiteNativeContentBase = "/api/public/website-content/";
export const websiteNativeContentPath = /^\/api\/public\/website-content\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\/(?:calendar-imported|calendar-manual|group-linked|group-manual|news-imported|news-manual)\/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export const websiteNativeSlugPath = /^\/api\/public\/website-content\/[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}\/(?=[a-z0-9-]{1,80}$)[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function websiteNativeContentHref(siteId: string, sourceId: string, kind: WebsiteNativeContentKind, id: string, occurrence?: string | null, slug?: string | null) {
  const path = websiteNativeContentBase + siteId + "/" + (slug ?? (sourceId + "/" + kind + "/" + id));
  return occurrence ? path + "?" + new URLSearchParams({ occurrence }).toString() : path;
}

export function websiteNativeMediaQuery(target: WebsiteNativeContentTarget) {
  return "?" + new URLSearchParams({ sourceId: target.sourceId, kind: target.kind, ...(target.occurrence && { occurrence: target.occurrence }) }).toString();
}

export function websiteNativeMediaTarget(id: string, query: Record<string, unknown>): WebsiteNativeContentTarget | null {
  if (Object.keys(query).some(key => key !== "sourceId" && key !== "kind" && key !== "occurrence")) return null;
  return normalizeWebsiteNativeTarget(query.sourceId, query.kind, id, query.occurrence);
}

export async function readWebsiteNativeContentSiteId(client: Pick<PoolClient, "query">, departmentId: string) {
  if (!isServerModuleEnabled("website-pages")) return null;
  const { rows: [table] } = await client.query<{ ready: boolean }>("SELECT to_regclass('public.website_page_settings') IS NOT NULL AS ready");
  if (!table?.ready) return null;
  const { rows: [site] } = await client.query<{ siteId: string }>(`
    SELECT settings.site_id AS "siteId" FROM website_page_settings settings JOIN departments department ON department.id=settings.department_id
    WHERE settings.department_id=$1 AND settings.enabled AND 'website-pages'=ANY(department.enabled_modules)`, [departmentId]);
  return site?.siteId ?? null;
}
