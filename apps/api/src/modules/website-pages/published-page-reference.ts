import type { PoolClient } from "pg";
import {
  isWebsitePageSlug, maxWebsitePageDepth, normalizeWebsitePageContent, normalizeWebsitePageId, websitePagesModuleId,
  type WebsitePageContent,
} from "./model.js";

type Db = Pick<PoolClient, "query">;
type PublishedPageClock = "transaction" | "statement";

export type PublishedWebsitePageReference = {
  departmentId: string;
  path: string;
  content: WebsitePageContent;
  now: Date;
};

const enabledSite = `FROM website_page_settings settings JOIN departments location ON location.id=settings.department_id
  WHERE settings.site_id=$1 AND settings.enabled AND $2=ANY(location.enabled_modules)`;
const parentIdPattern = "^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$";

export async function readEnabledWebsiteDepartment(client: Db, requestedSiteId: string): Promise<string | null> {
  const siteId = normalizeWebsitePageId(requestedSiteId);
  if (!siteId) return null;
  const { rows: [site] } = await client.query<{ department_id: string }>(
    `SELECT settings.department_id ${enabledSite}`, [siteId, websitePagesModuleId],
  );
  return site?.department_id ?? null;
}

/** Resolve only a page reachable in the site's current published ancestry. Call inside the media read or form write transaction. */
export async function readPublishedWebsitePageReference(
  client: Db, requestedSiteId: string, requestedPageId: string, clock: PublishedPageClock = "transaction",
): Promise<PublishedWebsitePageReference | null> {
  const siteId = normalizeWebsitePageId(requestedSiteId), pageId = normalizeWebsitePageId(requestedPageId);
  if (!siteId || !pageId) return null;
  // A form checks the statement clock after waiting for the site lock. Media uses its read snapshot's clock.
  const timestamp = clock === "statement" ? "statement_timestamp()" : "transaction_timestamp()";
  const { rows: [page] } = await client.query<{ departmentId: string; slugs: string[]; published: unknown; now: Date }>(`
    WITH RECURSIVE site AS (
      SELECT settings.department_id,${timestamp} AS now ${enabledSite}
    ), candidate AS (
      SELECT page.department_id,page.slug,page.published,site.now
        FROM site JOIN website_pages page USING(department_id)
       WHERE page.id=$3 AND page.published IS NOT NULL AND page.published_at<=site.now
    ), ancestry AS (
      SELECT candidate.department_id,ARRAY[candidate.slug] AS slugs,
             candidate.published->'parentId' AS parent_id,1 AS depth,candidate.now
        FROM candidate
      UNION ALL
      SELECT parent.department_id,ARRAY[parent.slug] || ancestry.slugs,parent.published->'parentId',
             ancestry.depth+1,ancestry.now
        FROM ancestry JOIN website_pages parent ON parent.department_id=ancestry.department_id
         AND parent.id=CASE WHEN ancestry.parent_id #>> '{}' ~* $5 THEN (ancestry.parent_id #>> '{}')::uuid END
       WHERE ancestry.depth<$4 AND parent.published IS NOT NULL AND parent.published_at<=ancestry.now
    )
    SELECT candidate.department_id AS "departmentId",ancestry.slugs,candidate.published,candidate.now
      FROM ancestry JOIN candidate USING(department_id) WHERE ancestry.parent_id='null'::jsonb`,
  [siteId, websitePagesModuleId, pageId, maxWebsitePageDepth, parentIdPattern]);
  if (!page || !page.slugs.every(isWebsitePageSlug)) return null;
  const content = normalizeWebsitePageContent(page.published);
  return content ? { departmentId: page.departmentId, path: "/" + page.slugs.join("/"), content, now: page.now } : null;
}
