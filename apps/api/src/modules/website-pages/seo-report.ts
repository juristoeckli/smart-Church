import type { PoolClient } from "pg";
import { readWebsitePageImageMetadata } from "./image-library.js";
import { normalizePageSeo, normalizeWebsitePageId, websitePageSearchDescription, websitePagesModuleId, type WebsitePageMetadata } from "./model.js";
import { projectPublishedWebsitePageGraph } from "./publication-source.js";

type Db = Pick<PoolClient, "query">;
type ReportOptions = { offset?: number; limit?: number; issuesOnly?: boolean };
type PublishedRecord = {
  id: string; slug: string; published: WebsitePageMetadata & { seo?: unknown }; linkedPageIds: (string | null)[];
};

export type WebsiteSeoIssue =
  | "missing-description" | "missing-social-image" | "unavailable-social-image" | "stale-page-link" | "duplicate-search-title";
export type WebsiteSeoReportPage = {
  id: string; path: string; title: string; searchTitle: string; description: string;
  socialImage: boolean; staleLinkCount: number; issues: WebsiteSeoIssue[];
};
export type WebsiteSeoReport = {
  siteId: string; totalPages: number; totalWithIssues: number; issueTotals: Record<WebsiteSeoIssue, number>;
  offset: number; limit: number; nextOffset: number | null; pages: WebsiteSeoReportPage[];
};

const publicBase = "/api/public/website-pages/";
const defaultLimit = 25;
export const maxWebsiteSeoReportLimit = 50;
export const maxWebsiteSeoReportOffset = 100_000;

function effectiveMetadata(page: PublishedRecord["published"]) {
  const raw = page.seo;
  const seo = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const normalized = normalizePageSeo(raw);
  const searchTitle = normalized?.title || page.title;
  const description = websitePageSearchDescription(normalized, page.subtitle);
  const imageId = normalizeWebsitePageId(seo.imageId);
  return { searchTitle, description, descriptionDisabled: normalized?.descriptionMode === "disabled", imageId, imageConfigured: Boolean(seo.imageId) };
}

function titleKey(title: string) {
  return title.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
}

function pagination(options: ReportOptions) {
  const offset = options.offset !== undefined && Number.isSafeInteger(options.offset)
    ? Math.min(maxWebsiteSeoReportOffset, Math.max(0, options.offset)) : 0;
  const limit = options.limit !== undefined && Number.isSafeInteger(options.limit)
    ? Math.min(maxWebsiteSeoReportLimit, Math.max(1, options.limit)) : defaultLimit;
  return { offset, limit };
}

/** Inspect the reachable publication graph and all authored published links, including dormant scheduled links,
 * so editors can fix them before the content becomes visible. */
export async function readWebsiteSeoReport(client: Db, departmentId: string, options: ReportOptions = {}): Promise<WebsiteSeoReport | null> {
  const scope = normalizeWebsitePageId(departmentId);
  if (!scope) return null;
  const { rows: [site] } = await client.query<{ siteId: string }>(`
    SELECT settings.site_id AS "siteId" FROM website_page_settings settings
    JOIN departments department ON department.id=settings.department_id
    WHERE settings.department_id=$1 AND settings.enabled AND $2=ANY(department.enabled_modules)`,
  [scope, websitePagesModuleId]);
  if (!site) return null;

  const { rows } = await client.query<PublishedRecord>(`
    SELECT page.id,page.slug,page.published-'blocks' AS published,
      ARRAY(SELECT target->>'pageId' FROM jsonb_path_query(
        page.published->'blocks', 'strict $.** ? (@.type == "page")', '{}'::jsonb, true
      ) AS target) AS "linkedPageIds"
    FROM website_pages page
    WHERE page.department_id=$1 AND page.published IS NOT NULL AND page.published_at<=transaction_timestamp()`, [scope]);
  const { paths } = projectPublishedWebsitePageGraph(rows);
  const visible = rows.flatMap(row => {
    const location = paths.get(row.id);
    if (!location) return [];
    return [{ ...row, path: publicBase + site.siteId + location.path, seo: effectiveMetadata(row.published) }];
  }).sort((left, right) => left.path.localeCompare(right.path));

  const titleCounts = new Map<string, number>();
  for (const page of visible) {
    const key = titleKey(page.seo.searchTitle);
    titleCounts.set(key, (titleCounts.get(key) ?? 0) + 1);
  }
  const media = await readWebsitePageImageMetadata(client, scope, visible.flatMap(page => page.seo.imageId ?? []));
  const issueTotals: Record<WebsiteSeoIssue, number> = {
    "missing-description": 0, "missing-social-image": 0, "unavailable-social-image": 0, "stale-page-link": 0, "duplicate-search-title": 0,
  };
  const { offset, limit } = pagination(options);
  const pages: WebsiteSeoReportPage[] = [];
  let totalWithIssues = 0;
  let matching = 0;
  for (const page of visible) {
    const { searchTitle, description, descriptionDisabled, imageId, imageConfigured } = page.seo;
    const socialImage = imageId !== null && media.has(imageId);
    const staleLinkCount = page.linkedPageIds.filter(link => !link || !paths.has(link)).length;
    const issues: WebsiteSeoIssue[] = [];
    if (!description && !descriptionDisabled) issues.push("missing-description");
    if (!socialImage) issues.push(imageConfigured ? "unavailable-social-image" : "missing-social-image");
    if (staleLinkCount) issues.push("stale-page-link");
    if ((titleCounts.get(titleKey(searchTitle)) ?? 0) > 1) issues.push("duplicate-search-title");
    for (const issue of issues) issueTotals[issue]++;
    if (issues.length) totalWithIssues++;
    if (options.issuesOnly && !issues.length) continue;
    if (matching >= offset && pages.length < limit) {
      pages.push({ id: page.id, path: page.path, title: page.published.title, searchTitle, description, socialImage, staleLinkCount, issues });
    }
    matching++;
  }
  const following = offset + pages.length;
  return { siteId: site.siteId, totalPages: visible.length, totalWithIssues, issueTotals, offset, limit,
    nextOffset: pages.length && following < matching && following <= maxWebsiteSeoReportOffset ? following : null, pages };
}
