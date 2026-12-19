import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import {
  isValidWebsitePageParent, isWebsitePageSlug, maxRevision, normalizeWebsitePageContent, normalizeWebsitePageId, normalizeWebsiteOverviewSettings,
  websitePageAssetIds, websitePageBlockLinkIds, websitePageBlockNativeTargets, websitePageContentImageIds, websitePageLine, websitePageRevision, websitePagesModuleId, type WebsitePageBlock, type WebsitePageContent, type WebsitePageGraphNode,
  type WebsitePageMetadata,
} from "./model.js";
import { projectPublishedWebsitePageGraph, readWebsitePageGraph, readWebsitePublication } from "./publication-source.js";
import { registerPublicWebsitePages } from "./public-page.js";
import { readWebsitePageImageMetadata, registerWebsitePageImageLibrary } from "./image-library.js";
import { readWebsitePageAssetMetadata, registerWebsitePageAssetLibrary } from "./asset-library.js";
import { websitePageHeaderLinkIds, websitePageHeaderNativeTargets, websitePageHeaderVideoIds } from "./header-slides.js";
import { flattenWebsitePageBlocks } from "./page-containers.js";
import { readWebsiteContactForm, registerWebsiteContactForms } from "./contact-forms.js";
import { startWebsiteContactFormDeliveryWorker } from "./contact-form-deliveries.js";
import { registerWebsiteContactFormInbox } from "./contact-form-inbox.js";
import { registerPublicWebsiteContactSubmissions } from "./contact-submissions.js";
import { registerPublicWebsitePageAssets } from "./public-asset.js";
import { registerPublicWebsitePageImages } from "./public-image.js";
import { readWebsiteSiteIdentity, saveWebsiteSiteIdentity } from "./site-identity.js";
import { readWebsiteSiteAppearance, saveWebsiteSiteAppearance } from "./site-appearance.js";
import { readWebsiteSiteBranding, saveWebsiteSiteBranding } from "./site-branding.js";
import { readWebsiteSiteLayout, saveWebsiteSiteLayout } from "./site-layout.js";
import { readWebsiteSiteSharing, saveWebsiteSiteSharing } from "./site-sharing.js";
import { readWebsiteAnalyticsSettings, saveWebsiteAnalyticsSettings, clearWebsiteAnalytics } from "./website-analytics-storage.js";
import { readWebsiteAnalyticsReport } from "./website-analytics-report.js";
import { registerWebsitePageRedirects } from "./redirects.js";
import { maxWebsiteSeoReportLimit, maxWebsiteSeoReportOffset, readWebsiteSeoReport } from "./seo-report.js";
import { isWebsitePagePeopleSectionSelectable, listWebsitePagePeopleSections, readWebsitePagePeopleContent } from "./people-content.js";
import { registerWebsitePagesReplication } from "./replication.js";
import { beginWebsiteAudit, registerWebsiteAudit } from "./website-audit.js";
import { registerWebsiteLosungen } from "./website-losungen.js";
import { registerWebsiteCustomDomains } from "./website-custom-domain.js";
import { hashWebsitePagePassword, isValidWebsitePagePassword, isWebsitePagePasswordHash, readWebsitePagePasswordState, saveWebsitePagePasswordState } from "./password-storage.js";
import { registerWebsiteSidebarLibrary, websiteSidebarSelectionScoped } from "./sidebar-library.js";
import { nativePresentationContent, registerWebsiteNativePresentation } from "./native-content-presentation.js";
import { listWebsiteNativeContent, isWebsiteNativeContentSelectable } from "./native-content-source.js";
import { listWebsiteNativeLinkTargets, nativeLinkTargetsAreScoped } from "./native-content-links.js";
import { normalizeOverviewVisitorQuery } from "./overview-filters.js";
import { isWebsiteOverviewSelectable, readWebsiteOverview } from "./overview-source.js";
import { isWebsitePageCalendarSelectable, listWebsitePageCalendars, readWebsitePageCalendarContent } from "./calendar-content.js";
import { isWebsitePageGroupsDirectorySelectable, listWebsitePageGroupsDirectories, readWebsitePageGroupsContent } from "./groups-content.js";
import { isWebsitePageNewsSelectable, listWebsitePageNews, readWebsitePageNewsContent } from "./news-content.js";

const base = "/api/modules/website-pages";
const pageLimit = 50;
const defaultTitle = "Church Website";
const config = { realtimeBroadcast: false } as const;
const previewLimit = { type: "integer", minimum: 1, maximum: 12 };
const filterId = { type: "string", minLength: 36, maxLength: 36 };
const unavailable = { error: "Website Pages is temporarily unavailable." };
const denied = { error: "Site administrator access is required to manage Website Pages." };
const disabled = { error: "Website Pages is disabled for this location." };
const missing = { error: "Website page not found." };
const invalid = { error: "Enter valid website page details." };
const invalidSettings = { error: "Enter valid website settings." };
const invalidParent = { error: "Choose a parent on this website without creating a loop or exceeding 16 levels." };
const parentNotPublished = { error: "Publish the parent page before publishing this page." };
const invalidLink = { error: "Choose page links and content sources from this website." };
const invalidHome = { error: "Choose a published page from this website as its homepage." };
const stale = { error: "Website content changed. Reload before saving." };
const duplicateSlug = { error: "That link suffix is already used on this website." };
const inUse = { error: "Move the child pages and clear the homepage selection before deleting this page." };

type SiteSettings = { siteId: string | null; revision: number; title: string; enabled: boolean; homePageId: string | null };
type PageRow<T = WebsitePageContent> = {
  id: string; slug: string; revision: number; draft: T; published: T | null; publishedAt: Date | null;
};
type Target = { Params: { id: string } };
type CalendarQuery = { limit?: number; calendarId?: string; topicKey?: string };
type GroupsQuery = { limit?: number; categoryId?: string; targetGroupId?: string; ageGroupId?: string };
type NewsQuery = { limit?: number; groupId?: string; topicId?: string };
type SeoReportQuery = { limit?: number; offset?: number; issuesOnly?: boolean };
type Result = { status: number; body?: unknown };
type Operation = (client: PoolClient, departmentId: string) => Promise<Result>;
type Graph = Map<string, WebsitePageGraphNode>;
type PageOperation = (client: PoolClient, departmentId: string, previous: PageRow, graph: Graph) => Promise<Result>;
type Action = "publish" | "withdraw" | "delete";

const initialSettings: SiteSettings = { siteId: null, revision: 0, title: defaultTitle, enabled: false, homePageId: null };
const siteColumns = 'site_id AS "siteId",revision,title,enabled,home_page_id AS "homePageId"';
const pageColumns = 'id,slug,revision,draft,published,published_at AS "publishedAt"';
const contentFields = ["title","subtitle","layout","parentId","showInNavigation","navigationLabel","sortOrder","blocks"];

function result(body?: unknown, status = 200): Result {
  return { status, body };
}

function hasFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

async function readSiteSettings(client: PoolClient, departmentId: string) {
  const { rows: [settings] } = await client.query<SiteSettings>(
    `SELECT ${siteColumns} FROM website_page_settings WHERE department_id=$1`, [departmentId],
  );
  return settings ?? initialSettings;
}

async function readProfileCompleteness(client: PoolClient, departmentId: string) {
  const identity = await readWebsiteSiteIdentity(client, departmentId);
  const { line1, postalCode, city, country } = identity.address;
  const { lightLogoId, darkLogoId } = await readWebsiteSiteBranding(client, departmentId);
  const logoIds = [lightLogoId, darkLogoId].filter((id): id is string => id !== null);
  const logos = await readWebsitePageImageMetadata(client, departmentId, logoIds);
  const { enabled, homePageId } = await readSiteSettings(client, departmentId);
  const { home } = await readWebsitePublication(client, departmentId, homePageId);
  const homepage = home ? normalizeWebsitePageContent((await client.query(
    "SELECT published FROM website_pages WHERE department_id=$1 AND id=$2", [departmentId, home],
  )).rows[0]?.published) : null;

  // Count configured details before launch and keep publishing a separate step.
  return {
    organizationName: Boolean(identity.organizationName),
    address: Boolean(line1 && postalCode && city && country),
    email: Boolean(identity.email),
    phone: Boolean(identity.phone),
    socialLinks: identity.socialLinks.length > 0,
    serviceHours: identity.serviceHours.length > 0,
    logo: logos.size > 0,
    homepage: Boolean(homepage && !homepage.passwordProtected),
    enabled,
  };
}

async function siteAuthority(client: PoolClient, departmentId: string, actorId: string, write: boolean) {
  const { rows: [authority] } = await client.query<{ enabled: boolean }>(`
    SELECT $3=ANY(site.enabled_modules) AS enabled FROM departments site
    JOIN department_memberships member ON member.department_id=site.id AND member.user_id=$2
    JOIN app_users account ON account.id=member.user_id
    WHERE site.id=$1 AND member.role='site_admin' AND account.is_enabled AND NOT account.is_service_user
      AND NOT (account.must_change_password AND account.can_change_password)
    ${write ? "FOR SHARE OF site,member,account" : ""}`, [departmentId, actorId, websitePagesModuleId]);
  return authority;
}

async function saveSettings(client: PoolClient, departmentId: string, body: unknown) {
  if (!hasFields(body, ["title","enabled","homePageId","expectedRevision"])) return result(invalidSettings, 400);
  const title = websitePageLine(body.title, 120, true);
  const homePageId = normalizeWebsitePageId(body.homePageId);
  const { enabled, expectedRevision } = body;
  if (!title || typeof enabled !== "boolean" || (body.homePageId !== null && !homePageId)
    || (expectedRevision !== 0 && !websitePageRevision(expectedRevision))) return result(invalidSettings, 400);
  const current = await readSiteSettings(client, departmentId);
  if (current.revision !== expectedRevision) return result(stale, 409);
  if (homePageId && homePageId !== current.homePageId) {
    const graph = await readWebsitePageGraph(client, departmentId);
    if (!projectPublishedWebsitePageGraph(graph.values()).paths.has(homePageId)) return result(invalidHome, 400);
  }

  if (current.siteId && title === current.title && enabled === current.enabled && homePageId === current.homePageId) return result(current);
  if (current.revision >= maxRevision) return result(stale, 409);
  const { rows: [settings] } = current.siteId
    ? await client.query<SiteSettings>(`
      UPDATE website_page_settings SET title=$3,enabled=$4,home_page_id=$5,revision=revision+1
      WHERE department_id=$1 AND revision=$2 RETURNING ${siteColumns}`,
    [departmentId, expectedRevision, title, enabled, homePageId])
    : await client.query<SiteSettings>(`
      INSERT INTO website_page_settings(department_id,site_id,revision,title,enabled,home_page_id)
      VALUES($1,$2,1,$3,$4,$5) ON CONFLICT (department_id) DO NOTHING RETURNING ${siteColumns}`,
    [departmentId, randomUUID(), title, enabled, homePageId]);
  return settings ? result(settings) : result(stale, 409);
}

async function readPage(client: PoolClient, departmentId: string, id: string) {
  const { rows: [entry] } = await client.query<PageRow>(
    `SELECT ${pageColumns} FROM website_pages WHERE department_id=$1 AND id=$2`, [departmentId, id],
  );
  return entry;
}

function withPublishedPath<T>(entry: PageRow<T>, paths: ReturnType<typeof projectPublishedWebsitePageGraph>["paths"]) {
  return { ...entry, publishedPath: paths.get(entry.id)?.path ?? null };
}

async function presented(client: PoolClient, departmentId: string, entry: PageRow) {
  const graph = await readWebsitePageGraph(client, departmentId);
  return withPublishedPath(entry, projectPublishedWebsitePageGraph(graph.values()).paths);
}

type LiveBlock = Extract<WebsitePageBlock, { type: "calendar" | "groups" | "news" }>;

function sameLiveSource(left: LiveBlock, right: WebsitePageBlock) {
  if (left.type === "calendar" && right.type === "calendar") {
    return left.calendarPageId === right.calendarPageId && left.calendarId === right.calendarId && left.topicKey === right.topicKey;
  }
  if (left.type === "groups" && right.type === "groups") {
    return left.directoryId === right.directoryId && left.categoryId === right.categoryId
      && left.targetGroupId === right.targetGroupId && left.ageGroupId === right.ageGroupId;
  }
  if (left.type === "news" && right.type === "news") {
    return left.newsPageId === right.newsPageId && left.groupId === right.groupId && left.topicId === right.topicId;
  }
  return false;
}

async function liveSourcesAreScoped(client: PoolClient, departmentId: string, blocks: WebsitePageBlock[], previous: WebsitePageBlock[]) {
  const checked: LiveBlock[] = [];
  for (const block of blocks) {
    if ((block.type !== "calendar" && block.type !== "groups" && block.type !== "news")
      || checked.some(item => sameLiveSource(block, item))) continue;
    const id = block.type === "calendar" ? block.calendarPageId : block.type === "groups" ? block.directoryId : block.newsPageId;
    if (previous.some(item => sameLiveSource(block, item))) {
      const tables = { calendar: "church_calendar_website_settings", groups: "community_website_groups_settings",
        news: "community_website_news_settings" };
      const relation = tables[block.type];
      const { rows: [schema] } = await client.query<{ installed: boolean }>(
        "SELECT to_regclass($1) IS NOT NULL AS installed", ["public." + relation],
      );
      if (schema?.installed && (await client.query(
        `SELECT 1 FROM ${relation} WHERE department_id<>$1 AND page_id=$2 LIMIT 1`, [departmentId, id],
      )).rowCount) return false;
    } else {
      const allowed = block.type === "calendar" ? await isWebsitePageCalendarSelectable(client, departmentId, id, block)
        : block.type === "groups" ? await isWebsitePageGroupsDirectorySelectable(client, departmentId, id, block)
          : await isWebsitePageNewsSelectable(client, departmentId, id, block);
      if (!allowed) return false;
    }
    checked.push(block);
  }
  return true;
}

type PageReferences = Pick<WebsitePageContent, "blocks" | "header" | "seo" | "sidebar" | "overview">;

async function pageLinksAreScoped(
  client: PoolClient, departmentId: string, graph: Graph, content: PageReferences, previous?: PageReferences,
) {
  if (content.sidebar?.mode === "custom" && !await websiteSidebarSelectionScoped(client, departmentId, content.sidebar.entries)) return false;
  if (content.overview) {
    const { kind, sourceId, preselection, visitorFilters } = content.overview;
    const existing = previous?.overview;
    const retained = existing?.kind === kind && existing.sourceId === sourceId
      && JSON.stringify(existing.preselection) === JSON.stringify(preselection)
      && JSON.stringify(existing.visitorFilters) === JSON.stringify(visitorFilters);
    if (!retained && !await isWebsiteOverviewSelectable(client, departmentId, content.overview)) return false;
    if (retained) {
      const table = { calendar: "church_calendar_website_settings", groups: "community_website_groups_settings", news: "community_website_news_settings" }[kind];
      const { rows: [schema] } = await client.query<{ installed: boolean }>("SELECT to_regclass($1) IS NOT NULL AS installed", ["public." + table]);
      if (schema?.installed && (await client.query(`SELECT 1 FROM ${table} WHERE department_id<>$1 AND page_id=$2 LIMIT 1`, [departmentId, sourceId])).rowCount) return false;
    }
  }
  const currentBlocks = flattenWebsitePageBlocks(content.blocks);
  const previousBlocks = flattenWebsitePageBlocks(previous?.blocks ?? []);
  if (!await liveSourcesAreScoped(client, departmentId, currentBlocks, previousBlocks)) return false;
  const images = websitePageContentImageIds(content);
  if (images.length) {
    const { rowCount: foreignImage } = await client.query(
      "SELECT 1 FROM website_page_images WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, images],
    );
    if (foreignImage) return false;
    const retained = new Set(previous ? websitePageContentImageIds(previous) : []);
    const added = images.filter(id => !retained.has(id));
    if ((await readWebsitePageImageMetadata(client, departmentId, added)).size !== added.length) return false;
  }
  const videos = websitePageHeaderVideoIds(content.header);
  const assets = [...new Set([...websitePageAssetIds(content.blocks), ...videos])];
  if (assets.length) {
    const { rowCount: foreignAsset } = await client.query(
      "SELECT 1 FROM website_page_assets WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, assets],
    );
    if (foreignAsset) return false;
    const retainedVideos = new Set(websitePageHeaderVideoIds(previous?.header));
    const retained = new Set([...websitePageAssetIds(previous?.blocks ?? []), ...retainedVideos]);
    const added = assets.filter(id => !retained.has(id));
    const metadata = await readWebsitePageAssetMetadata(client, departmentId, [...new Set([...added, ...videos])]);
    if (added.some(id => !metadata.has(id)) || videos.some(id => {
      const asset = metadata.get(id);
      return asset ? asset.kind !== "video" : !retainedVideos.has(id);
    })) return false;
  }
  const forms = [...new Set(currentBlocks.flatMap(item => item.type === "contact-form" ? [item.formId] : []))];
  if (forms.length) {
    const { rowCount: foreignForm } = await client.query(
      "SELECT 1 FROM website_contact_forms WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, forms],
    );
    if (foreignForm) return false;
    const retained = new Set(previousBlocks.flatMap(item => item.type === "contact-form" ? [item.formId] : []));
    for (const id of forms) if (!retained.has(id) && !await readWebsiteContactForm(client, departmentId, id)) return false;
  }
  const people = [...new Set(currentBlocks.flatMap(item => item.type === "people" ? [item.sectionId] : []))];
  if (people.length) {
    const retainedPeople = new Set(previousBlocks.flatMap(item => item.type === "people" ? [item.sectionId] : []));
    const { rows: [schema] } = await client.query<{ installed: boolean }>(
      "SELECT to_regclass('public.people_website_sections') IS NOT NULL AS installed",
    );
    if (schema?.installed) {
      const foreign = await client.query(
        "SELECT 1 FROM people_website_sections WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1",
        [departmentId, people],
      );
      if (foreign.rowCount) return false;
    }
    for (const id of people) {
      if (!retainedPeople.has(id) && !await isWebsitePagePeopleSectionSelectable(client, departmentId, id)) return false;
    }
  }
  const nativeTargets = (entry?: PageReferences) => [
    ...flattenWebsitePageBlocks(entry?.blocks ?? []).flatMap(websitePageBlockNativeTargets),
    ...websitePageHeaderNativeTargets(entry?.header),
  ];
  if (!await nativeLinkTargetsAreScoped(client, departmentId, nativeTargets(content), nativeTargets(previous))) return false;
  const pageTargets = (entry?: PageReferences) => [
    ...(flattenWebsitePageBlocks(entry?.blocks ?? []).flatMap(websitePageBlockLinkIds)),
    ...websitePageHeaderLinkIds(entry?.header),
  ];
  const retained = new Set(pageTargets(previous));
  const missingLinks = [...new Set(pageTargets(content).filter(id => !graph.has(id)))];
  if (missingLinks.some(id => !retained.has(id))) return false;
  if (!missingLinks.length) return true;
  const { rowCount } = await client.query(
    "SELECT 1 FROM website_pages WHERE department_id<>$1 AND id=ANY($2::uuid[]) LIMIT 1", [departmentId, missingLinks],
  );
  return !rowCount;
}

async function createPage(client: PoolClient, departmentId: string, slug: string, draft: WebsitePageContent, id: string, draftHash: string | null = null) {
  await client.query(`INSERT INTO website_page_settings(department_id,site_id,revision,title)
    VALUES ($1,$2,1,$3) ON CONFLICT (department_id) DO NOTHING`, [departmentId, randomUUID(), defaultTitle]);
  const { rows: [entry] } = await client.query<PageRow>(`
    INSERT INTO website_pages(department_id,id,slug,revision,draft)
    VALUES ($1,$2,$3,1,$4::jsonb) ON CONFLICT (department_id,slug) DO NOTHING RETURNING ${pageColumns}`,
  [departmentId, id, slug, JSON.stringify(draft)]);
  if (!entry) return result(duplicateSlug, 409);
  if (draftHash) await saveWebsitePagePasswordState(client, departmentId, id, { draftHash, publishedHash: null });
  return result({ ...entry, publishedPath: null }, 201);
}

function hasPageWriteFields(body: unknown, extra: "expectedRevision" | "slug"): body is Record<string, unknown> {
  if (body === null || typeof body !== "object") return false;
  const optional = ["seo", "tones", "header", "sidebar", "overview", "password", "passwordProtected"].filter(key => Object.hasOwn(body, key));
  return hasFields(body, [...contentFields, extra, ...optional]);
}

async function writePage(client: PoolClient, departmentId: string, body: unknown, previous?: PageRow, loadedGraph?: Graph) {
  const field = previous ? "expectedRevision" : "slug";
  if (!hasPageWriteFields(body, field)) return result(invalid, 400);
  const existingSeo = previous?.draft.seo;
  let input = body;
  if (existingSeo && !Object.hasOwn(body, "seo")) input = { ...body, seo: existingSeo };
  else if (existingSeo?.descriptionMode && hasFields(body.seo, ["title", "description", "imageId"])) {
    const descriptionMode = existingSeo.descriptionMode === "custom" && typeof body.seo.description === "string" && !body.seo.description.trim()
      ? "inherit" : existingSeo.descriptionMode;
    input = { ...body, seo: { ...body.seo, descriptionMode } };
  }
  if (previous?.draft.tones && !Object.hasOwn(body, "tones")) input = { ...input, tones: previous.draft.tones };
  if (previous?.draft.header && !Object.hasOwn(body, "header")) input = { ...input, header: previous.draft.header };
  if (previous?.draft.sidebar && body.layout === "standard" && !Object.hasOwn(body, "sidebar")) input = { ...input, sidebar: previous.draft.sidebar };
  if (previous?.draft.overview && body.layout === "overview" && !Object.hasOwn(body, "overview")) input = { ...input, overview: previous.draft.overview };
  if (Object.hasOwn(body, "passwordProtected") && typeof body.passwordProtected !== "boolean") return result(invalid, 400);
  const password = body.password;
  if (Object.hasOwn(body, "password") && password !== null && (!isValidWebsitePagePassword(password) || body.layout !== "standard")) return result(invalid, 400);
  const id = previous?.id ?? randomUUID();
  const state = previous ? await readWebsitePagePasswordState(client, departmentId, id) : { draftHash: null, publishedHash: null };
  if (body.layout === "standard" && password === undefined && previous
    && Boolean(previous.draft.passwordProtected) !== Boolean(state.draftHash)) return result(invalid, 400);
  let draftHash = body.layout === "standard" ? state.draftHash : null;
  if (password === null) draftHash = null;
  else if (isValidWebsitePagePassword(password)) draftHash = await hashWebsitePagePassword(password);
  if (draftHash && !isWebsitePagePasswordHash(draftHash)) return result(invalid, 400);
  input = { ...input, passwordProtected: draftHash ? true : undefined };
  const draft = normalizeWebsitePageContent(input);
  if (!draft || (!previous && !isWebsitePageSlug(body.slug))) return result(invalid, 400);
  const graph = loadedGraph ?? await readWebsitePageGraph(client, departmentId);
  if (!isValidWebsitePageParent(graph, id, draft.parentId, "draft")) return result(invalidParent, 400);
  if (!await pageLinksAreScoped(client, departmentId, graph, draft, previous?.draft)) return result(invalidLink, 400);
  if (!previous) return createPage(client, departmentId, body.slug as string, draft, id, draftHash);
  const changed = JSON.stringify(normalizeWebsitePageContent(previous.draft)) !== JSON.stringify(draft) || state.draftHash !== draftHash;
  if (!changed) return result(withPublishedPath(previous, projectPublishedWebsitePageGraph(graph.values()).paths));
  if (previous.revision >= maxRevision) return result(stale, 409);
  const { rows: [entry] } = await client.query<PageRow>(`
    UPDATE website_pages SET draft=$4::jsonb,revision=revision+1 WHERE department_id=$1 AND id=$2 AND revision=$3
    RETURNING ${pageColumns}`, [departmentId, id, previous.revision, JSON.stringify(draft)]);
  if (!entry) return result(stale, 409);
  await saveWebsitePagePasswordState(client, departmentId, id, { ...state, draftHash });
  return result(withPublishedPath(entry, projectPublishedWebsitePageGraph(graph.values()).paths));
}

async function changePublication(client: PoolClient, departmentId: string, previous: PageRow, graph: Graph, action: Action) {
  const { id, revision, draft, published, publishedAt } = previous;
  const args = [departmentId, id, revision];
  if (action === "delete") {
    const settings = await readSiteSettings(client, departmentId);
    if (settings.homePageId === id || [...graph.values()].some(node => node.id !== id
      && (node.draft.parentId === id || node.published?.parentId === id))) return result(inUse, 409);
    const deleted = await client.query("DELETE FROM website_pages WHERE department_id=$1 AND id=$2 AND revision=$3", args);
    return deleted.rowCount ? result(undefined, 204) : result(stale, 409);
  }

  if (action === "publish") {
    if (draft.parentId && !projectPublishedWebsitePageGraph(graph.values()).paths.has(draft.parentId)) {
      return result(parentNotPublished, 409);
    }
    if (!isValidWebsitePageParent(graph, id, draft.parentId, "published")) return result(invalidParent, 409);
    if (!normalizeWebsitePageContent(draft) || !await pageLinksAreScoped(client, departmentId, graph, draft, draft)) return result(invalidLink, 400);
  }

  const publishing = action === "publish";
  const state = await readWebsitePagePasswordState(client, departmentId, id);
  if (publishing && (Boolean(draft.passwordProtected) !== Boolean(state.draftHash) || (state.draftHash !== null && !isWebsitePagePasswordHash(state.draftHash)))) return result(invalid, 400);
  const publishedHash = publishing ? state.draftHash : null;
  const same = (publishing ? published && publishedAt && JSON.stringify(published) === JSON.stringify(draft) : !published)
    && state.publishedHash === publishedHash;
  if (same) return result(withPublishedPath(previous, projectPublishedWebsitePageGraph(graph.values()).paths));
  if (revision >= maxRevision) return result(stale, 409);
  const { rows: [entry] } = await client.query<PageRow>(`
    UPDATE website_pages SET revision=revision+1,
      published=CASE WHEN $4 THEN draft ELSE NULL END,published_at=CASE WHEN $4 THEN statement_timestamp() ELSE NULL END
    WHERE department_id=$1 AND id=$2 AND revision=$3 RETURNING ${pageColumns}`, [...args, publishing]);
  if (!entry) return result(stale, 409);
  await saveWebsitePagePasswordState(client, departmentId, id, { ...state, publishedHash });
  return result(await presented(client, departmentId, entry));
}

async function scoped(client: PoolClient, departmentId: string, id: string, expectedRevision: unknown, run: PageOperation) {
  const entry = await readPage(client, departmentId, id);
  if (!entry) return result(missing, 404);
  if (!websitePageRevision(expectedRevision)) return result(invalid, 400);
  if (entry.revision !== expectedRevision) return result(stale, 409);
  return run(client, departmentId, entry, await readWebsitePageGraph(client, departmentId));
}

export function registerModuleRoutes(app: FastifyInstance, context: ModuleServerContext) {
  registerPublicWebsitePages(app, context);
  registerPublicWebsitePageImages(app, context);
  registerPublicWebsitePageAssets(app, context);
  registerPublicWebsiteContactSubmissions(app, context);
  registerWebsitePagesReplication(context);
  async function operate(request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) {
    reply.header("Cache-Control", "private, no-store");
    const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
    if (!pool || !activation.isEnabled() || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    if (write && !validateMutation(request, reply)) return reply;

    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      let answer: Result;
      if (write && !await context.lockDepartmentForWrite(client, departmentId)) {
        answer = result({ error: "This location is read-only." }, 423);
      } else {
        if (write) await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-pages:' || $1::text,0))", [departmentId]);
        const authority = await siteAuthority(client, departmentId, user.id, write);
        if (!authority) answer = result(denied, 403);
        else if (!authority.enabled) answer = result(disabled, 404);
        else {
          if (write) await beginWebsiteAudit(client, departmentId, user.id,
            request.routeOptions.url === base + "/analytics/clear" ? "cleared" : undefined);
          answer = await run(client, departmentId);
        }
      }
      await client.query(answer.status >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.code(answer.status).send(answer.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  registerWebsiteAudit(app, operate);
  registerWebsiteLosungen(app, operate);
  registerWebsiteCustomDomains(app, operate);
  registerWebsitePageImageLibrary(app, operate);
  registerWebsitePageAssetLibrary(app, operate);
  registerWebsiteContactForms(app, operate);
  registerWebsiteContactFormInbox(app, operate);
  startWebsiteContactFormDeliveryWorker(app, context);
  registerWebsitePageRedirects(app, operate);
  registerWebsiteSidebarLibrary(app, operate, async (client, departmentId, blocks, previous) =>
    pageLinksAreScoped(client, departmentId, await readWebsitePageGraph(client, departmentId), { blocks }, previous ? { blocks: previous } : undefined));
  registerWebsiteNativePresentation(app, operate, listWebsiteNativeContent, isWebsiteNativeContentSelectable,
    async (client, departmentId, draft, previous) => pageLinksAreScoped(client, departmentId, await readWebsitePageGraph(client, departmentId),
      nativePresentationContent(draft, "", ""), previous && nativePresentationContent(previous, "", "")));

  function target(request: FastifyRequest<Target>, reply: FastifyReply, write: boolean, run: (id: string) => Operation) {
    const id = normalizeWebsitePageId(request.params.id);
    return id ? operate(request, reply, write, run(id)) : reply.code(404).send(missing);
  }

  app.get<{ Querystring: { family: "calendar" | "groups" | "news"; q?: string; offset?: number } }>(base + "/native-link-targets", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["family"], properties: {
      family: { type: "string", enum: ["calendar", "groups", "news"] }, q: { type: "string", maxLength: 120 },
      offset: { type: "integer", minimum: 0, maximum: 100000 },
    } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) => result(await listWebsiteNativeLinkTargets(
    client, departmentId, request.query.family, request.query.q?.trim() ?? "", request.query.offset ?? 0))));

  app.get<{ Querystring: { q?: string } }>(base + "/people-sections", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: { q: { type: "string", maxLength: 120 } } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result({ sections: await listWebsitePagePeopleSections(client, departmentId, { q: request.query.q }) })));

  app.get<Target>(base + "/people-sections/:id", (request, reply) => target(request, reply, false, id => async (client, departmentId) =>
    result(await readWebsitePagePeopleContent(client, departmentId, id))));

  app.get(base + "/content-sources", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result({ calendars: await listWebsitePageCalendars(client, departmentId),
      groups: await listWebsitePageGroupsDirectories(client, departmentId), news: await listWebsitePageNews(client, departmentId) })));

  app.post(base + "/overview-preview", { config }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const body = request.body;
    if (!hasFields(body, ["overview"]) && !hasFields(body, ["overview", "requested"])) return result(invalid, 400);
    const overview = normalizeWebsiteOverviewSettings(body.overview);
    const requested = normalizeOverviewVisitorQuery(body.requested ?? {});
    if (!overview || !requested || !await isWebsiteOverviewSelectable(client, departmentId, overview)) return result(invalidLink, 400);
    return result(await readWebsiteOverview(client, departmentId, overview, requested));
  }));

  app.get<Target & { Querystring: CalendarQuery }>(base + "/calendar-content/:id", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      limit: previewLimit, calendarId: filterId, topicKey: { type: "string", minLength: 1, maxLength: 40 },
    } } },
  }, (request, reply) => target(request, reply, false, id => async (client, departmentId) =>
    result(await readWebsitePageCalendarContent(client, departmentId, id, request.query))));

  app.get<Target & { Querystring: GroupsQuery }>(base + "/groups-content/:id", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      limit: previewLimit, categoryId: filterId, targetGroupId: filterId, ageGroupId: filterId,
    } } },
  }, (request, reply) => target(request, reply, false, id => async (client, departmentId) =>
    result(await readWebsitePageGroupsContent(client, departmentId, id, request.query))));

  app.get<Target & { Querystring: NewsQuery }>(base + "/news-content/:id", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      limit: previewLimit, groupId: filterId, topicId: filterId,
    } } },
  }, (request, reply) => target(request, reply, false, id => async (client, departmentId) =>
    result(await readWebsitePageNewsContent(client, departmentId, id, request.query))));

  app.get(base + "/analytics-settings", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteAnalyticsSettings(client, departmentId))));
  app.put(base + "/analytics-settings", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteAnalyticsSettings(client, departmentId, request.body)));
  app.post(base + "/analytics/clear", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => clearWebsiteAnalytics(client, departmentId, request.body)));
  app.get(base + "/analytics", (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const report = await readWebsiteAnalyticsReport(client, departmentId, request.query);
    return report ? result(report) : result({ error: "Choose a valid analytics date range, time zone and filters." }, 400);
  }));
  app.get(base + "/site-sharing", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteSiteSharing(client, departmentId))));
  app.put(base + "/site-sharing", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteSiteSharing(client, departmentId, request.body)));
  app.get(base + "/site-layout", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteSiteLayout(client, departmentId))));
  app.put(base + "/site-layout", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteSiteLayout(client, departmentId, request.body)));

  app.get(base + "/site-branding", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteSiteBranding(client, departmentId))));
  app.put(base + "/site-branding", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteSiteBranding(client, departmentId, request.body)));

  app.get(base + "/site-appearance", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteSiteAppearance(client, departmentId))));
  app.put(base + "/site-appearance", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteSiteAppearance(client, departmentId, request.body)));

  app.get(base + "/profile-completeness", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readProfileCompleteness(client, departmentId))));

  app.get(base + "/site-identity", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readWebsiteSiteIdentity(client, departmentId))));
  app.put(base + "/site-identity", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveWebsiteSiteIdentity(client, departmentId, request.body)));

  app.get<{ Querystring: SeoReportQuery }>(base + "/seo-report", {
    schema: { querystring: { type: "object", additionalProperties: false, properties: {
      limit: { type: "integer", minimum: 1, maximum: maxWebsiteSeoReportLimit },
      offset: { type: "integer", minimum: 0, maximum: maxWebsiteSeoReportOffset },
      issuesOnly: { type: "boolean" },
    } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const report = await readWebsiteSeoReport(client, departmentId, request.query);
    return report ? result(report) : result(disabled, 404);
  }));

  app.get(base + "/settings", (request, reply) => operate(request, reply, false, async (client, departmentId) =>
    result(await readSiteSettings(client, departmentId))));
  app.put(base + "/settings", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => saveSettings(client, departmentId, request.body)));

  app.get<{ Querystring: { q?: string; offset?: number } }>(base + "/pages", {
    schema: { querystring: { type: "object", properties: { q: { type: "string", maxLength: 120 },
      offset: { type: "integer", minimum: 0, maximum: 2_147_483_647 } } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const offset = request.query.offset ?? 0, q = request.query.q?.trim() ?? "";
    const { rows } = await client.query<PageRow<WebsitePageMetadata>>(`
      SELECT id,slug,revision,draft-'blocks' AS draft,published-'blocks' AS published,published_at AS "publishedAt"
      FROM website_pages WHERE department_id=$1 AND (strpos(lower(draft->>'title'),lower($2))>0 OR strpos(slug,lower($2))>0)
      ORDER BY (draft->>'sortOrder')::int,slug,id LIMIT $3 OFFSET $4`, [departmentId, q, pageLimit + 1, offset]);
    const graph = await readWebsitePageGraph(client, departmentId);
    const paths = projectPublishedWebsitePageGraph(graph.values()).paths;
    return result({ pages: rows.slice(0, pageLimit).map(entry => withPublishedPath(entry, paths)),
      nextOffset: rows.length > pageLimit ? offset + pageLimit : null });
  }));

  app.post(base + "/pages", { config }, (request, reply) =>
    operate(request, reply, true, (client, departmentId) => writePage(client, departmentId, request.body)));
  app.get<Target>(base + "/pages/:id", (request, reply) => target(request, reply, false, id => async (client, departmentId) => {
    const entry = await readPage(client, departmentId, id);
    return entry ? result(await presented(client, departmentId, entry)) : result(missing, 404);
  }));
  app.put<Target>(base + "/pages/:id", { config }, (request, reply) =>
    target(request, reply, true, id => async (client, departmentId) => {
      const body = request.body;
      if (!hasPageWriteFields(body, "expectedRevision")) return result(invalid, 400);
      return scoped(client, departmentId, id, body.expectedRevision, (db, site, entry, graph) => writePage(db, site, body, entry, graph));
    }));
  app.delete<Target>(base + "/pages/:id", { config }, (request, reply) => target(request, reply, true,
    id => async (client, departmentId) => {
      const body = request.body;
      if (!hasFields(body, ["expectedRevision"])) return result(invalid, 400);
      return scoped(client, departmentId, id, body.expectedRevision, (db, site, entry, graph) => changePublication(db, site, entry, graph, "delete"));
    }));
  for (const action of ["publish", "withdraw"] as const) {
    app.post<Target>(base + "/pages/:id/" + action, { config }, (request, reply) => target(request, reply, true,
      id => async (client, departmentId) => {
        const body = request.body;
        if (!hasFields(body, ["expectedRevision"])) return result(invalid, 400);
        return scoped(client, departmentId, id, body.expectedRevision, (db, site, entry, graph) => changePublication(db, site, entry, graph, action));
      }));
  }
  app.post<Target>(base + "/pages/:id/duplicate", { config }, (request, reply) => target(request, reply, true,
    id => async (client, departmentId) => {
      const body = request.body;
      if (!hasFields(body, ["expectedRevision","slug"]) || !isWebsitePageSlug(body.slug)) return result(invalid, 400);
      const slug = body.slug;
      return scoped(client, departmentId, id, body.expectedRevision, async (db, site, entry, graph) => {
        const newId = randomUUID();
        if (!isValidWebsitePageParent(graph, newId, entry.draft.parentId, "draft")) return result(invalidParent, 400);
        if (!await pageLinksAreScoped(db, site, graph, entry.draft, entry.draft)) return result(invalidLink, 400);
        const { draftHash } = await readWebsitePagePasswordState(db, site, id);
        if (Boolean(entry.draft.passwordProtected) !== Boolean(draftHash) || (draftHash !== null && !isWebsitePagePasswordHash(draftHash))) return result(invalid, 400);
        return createPage(db, site, slug, entry.draft, newId, draftHash);
      });
    }));
}
