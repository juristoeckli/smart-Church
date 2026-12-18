import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { websiteFormattedTextDestinations } from "@smart-church/contracts";
import { isDeepStrictEqual } from "node:util";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import {
  isWebsitePageSlug, maxWebsitePageDepth, normalizeWebsitePageContent, normalizeWebsitePageId,
  websitePageAssetIds, websitePageBlockLinkIds, websitePageBlockNativeTargets, websitePageContentImageIds, websitePageLine, websitePageRevision, type WebsitePageContent,
} from "./model.js";
import { emptyWebsiteSidebarSnapshot, hasWebsiteSidebar, inspectWebsiteSidebar, loadWebsiteSidebarSnapshot, readWebsiteSidebarSnapshot, restoreWebsiteSidebar, type WebsiteSidebarSnapshot } from "./sidebar-replication.js";
import { inspectWebsitePagePasswords, loadWebsitePagePasswords, normalizeWebsitePagePasswords, restoreWebsitePagePasswords, type WebsitePagePasswordSnapshot } from "./password-replication.js";
import { checkWebsiteNativePresentationDependencies, checkWebsiteNativePresentationScope, hasWebsiteNativeDescriptions, hasWebsiteNativePresentations,
  inspectWebsiteNativePresentations, loadWebsiteNativePresentations, maxNativePresentationSnapshotRecords, normalizeWebsiteNativePresentations,
  restoreWebsiteNativePresentations, type WebsiteNativePresentationSnapshot } from "./native-content-replication.js";
import { flattenWebsitePageBlocks, isWebsitePageContainerType } from "./page-containers.js";
import { websitePageHeaderLinkIds, websitePageHeaderNativeTargets, websitePageHeaderVideoIds } from "./header-slides.js";
import {
  checkWebsiteContactFormScope, hasWebsiteContactForms, inspectWebsiteContactForms, loadWebsiteContactForms,
  maxWebsiteContactFormSnapshotRecords, protectWebsiteContactForms, restoreWebsiteContactForms,
  scopeWebsiteContactFormsForRestore, websiteContactFormsFromSnapshot, type WebsiteContactFormSnapshot,
} from "./contact-form-replication.js";
import {
  checkWebsitePageImageScope, hasWebsitePageImages, inspectWebsitePageImages, loadWebsitePageImages, maxWebsitePageImageSnapshotRecords,
  protectWebsitePageImages, restoreWebsitePageImages, websitePageImagesFromSnapshot, type WebsitePageImageSnapshot,
} from "./image-library-replication.js";
import {
  checkWebsitePageAssetReferences, checkWebsitePageAssetScope, hasWebsitePageAssets, inspectWebsitePageAssets,
  loadWebsitePageAssets, maxWebsitePageAssetSnapshotRecords, protectWebsitePageAssets,
  restoreWebsitePageAssets, websitePageAssetsFromSnapshot,
  type WebsitePageAssetSnapshot,
} from "./asset-library-replication.js";
import {
  normalizeWebsiteSiteIdentitySnapshot, readWebsiteSiteIdentitySnapshot, type WebsiteSiteIdentitySnapshot,
} from "./site-identity.js";
import {
  normalizeWebsiteSiteAppearanceSnapshot, readWebsiteSiteAppearanceSnapshot, type WebsiteSiteAppearanceSnapshot,
} from "./site-appearance.js";
import {
  normalizeWebsiteSiteBrandingSnapshot, readWebsiteSiteBrandingSnapshot, websiteBrandingImageIds, type WebsiteSiteBrandingSnapshot,
} from "./site-branding.js";
import {
  normalizeWebsiteSiteLayoutSnapshot, readWebsiteSiteLayoutSnapshot, websiteLayoutPageIds, websiteLayoutNativeTargets, type WebsiteSiteLayoutSnapshot,
} from "./site-layout.js";
import {
  normalizeWebsiteSiteSharingSnapshot, readWebsiteSiteSharingSnapshot, type WebsiteSiteSharingSnapshot,
} from "./site-sharing.js";
import {
  checkWebsitePageRedirectScope, insertWebsitePageRedirects, loadWebsitePageRedirects, maxWebsitePageRedirectSnapshotRecords,
  protectWebsitePageRedirects, websitePageRedirectsFromSnapshot, type WebsitePageRedirectSnapshot,
} from "./redirect-replication.js";
import { nativeLinkTargetsAreForeign } from "./native-content-links.js";
import type { WebsiteNativeContentTarget } from "./native-content-path.js";
import { hasNativeSlugState, inspectNativeSlugAliases, loadNativeSlugAliases, maxNativeSlugAliases, normalizeNativeSlugAliases, restoreNativeSlugAliases, type NativeSlugAliasSnapshot } from "./native-slug-replication.js";
import { emptyWebsiteAnalyticsSnapshot, hasWebsiteAnalyticsState, inspectWebsiteAnalyticsSnapshot, loadWebsiteAnalyticsSnapshot, maxWebsiteAnalyticsSnapshotRecords, normalizeWebsiteAnalyticsSnapshot, restoreWebsiteAnalyticsSnapshot, type WebsiteAnalyticsSnapshot } from "./website-analytics-replication.js";
import { resetWebsiteAnalyticsSessions } from "./website-analytics-collect.js";
import { hasWebsiteLosungenState, inspectWebsiteLosungenSnapshot, loadWebsiteLosungenSnapshot, maxWebsiteLosungenSnapshotRecords, normalizeWebsiteLosungenSnapshot, restoreWebsiteLosungenSnapshot, type WebsiteLosungenSnapshotRow } from "./website-losungen-replication.js";
import { checkWebsiteCustomDomainSnapshotScope, hasWebsiteCustomDomainState, inspectWebsiteCustomDomainSnapshot, loadWebsiteCustomDomainSnapshot, normalizeWebsiteCustomDomainSnapshot, restoreWebsiteCustomDomainSnapshot, type WebsiteCustomDomainSnapshot } from "./website-custom-domain-replication.js";
import { hasWebsiteAuditState, inspectWebsiteAuditSnapshot, loadWebsiteAuditSnapshot, maxWebsiteAuditSnapshotRecords, normalizeWebsiteAuditSnapshot, restoreWebsiteAuditSnapshot, type WebsiteAuditSnapshotRow } from "./website-audit-replication.js";

type Db = Pick<PoolClient, "query">;
type Settings = {
  site_id: string; revision: number; title: string; enabled: boolean; home_page_id: string | null;
};
type Page = {
  id: string; slug: string; revision: number; draft: WebsitePageContent;
  published: WebsitePageContent | null; published_at: string | null;
};
const imageVersion = 5 as const;
const identityVersion = 6 as const;
const redirectVersion = 7 as const;
const seoVersion = 8 as const;
const mediaVersion = 9 as const;
const expandableVersion = 10 as const;
const appearanceVersion = 11 as const;
const brandingVersion = 12 as const;
const layoutVersion = 13 as const;
const tonesVersion = 14 as const;
const libraryVersion = 15 as const;
const headerVersion = 16 as const;
const contactVersion = 17 as const;
const editorialVersion = 18 as const;
const containerVersion = 19 as const;
const privateContactVersion = 20 as const;
const externalVersion = 21 as const;
const sidebarVersion = 22 as const;
const visibilityVersion = 23 as const;
const overviewVersion = 24 as const;
const passwordVersion = 25 as const;
const nativePresentationVersion = 26 as const;
const nativeDescriptionVersion = 27 as const;
const formattedTextVersion = 28 as const;
const sharingVersion = 29 as const;
const nativeLinkVersion = 30 as const;
const nativeSlugVersion = 31 as const;
const analyticsVersion = 32 as const;
const inlineLinkVersion = 33 as const;
const auditVersion = 34 as const;
const losungenVersion = 35 as const;
const currentVersion = 36 as const;
const emptyContactForms: WebsiteContactFormSnapshot = { definitions: [], submissions: [], deliveries: [] };
type Snapshot = {
  version: 1 | 2 | 3 | 4 | typeof imageVersion | typeof identityVersion | typeof redirectVersion | typeof seoVersion | typeof mediaVersion
    | typeof expandableVersion | typeof appearanceVersion | typeof brandingVersion | typeof layoutVersion | typeof tonesVersion | typeof libraryVersion | typeof headerVersion | typeof contactVersion | typeof editorialVersion | typeof containerVersion | typeof privateContactVersion | typeof externalVersion | typeof sidebarVersion | typeof visibilityVersion | typeof overviewVersion | typeof passwordVersion | typeof nativePresentationVersion | typeof nativeDescriptionVersion | typeof formattedTextVersion | typeof sharingVersion | typeof nativeLinkVersion | typeof nativeSlugVersion | typeof analyticsVersion | typeof inlineLinkVersion | typeof auditVersion | typeof losungenVersion | typeof currentVersion;
  sourceDepartmentId: string;
  settings: Settings | null; pages: Page[]; images?: WebsitePageImageSnapshot[]; identity?: WebsiteSiteIdentitySnapshot | null;
  redirects?: WebsitePageRedirectSnapshot[]; appearance?: WebsiteSiteAppearanceSnapshot | null;
  branding?: WebsiteSiteBrandingSnapshot | null; layout?: WebsiteSiteLayoutSnapshot | null; assets?: WebsitePageAssetSnapshot[];
  contactForms?: WebsiteContactFormSnapshot;
  sidebar?: WebsiteSidebarSnapshot;
  passwords?: WebsitePagePasswordSnapshot[];
  nativePresentations?: WebsiteNativePresentationSnapshot[];
  sharing?: WebsiteSiteSharingSnapshot | null;
  nativeSlugAliases?: NativeSlugAliasSnapshot[];
  analytics?: WebsiteAnalyticsSnapshot;
  auditLog?: WebsiteAuditSnapshotRow[];
  losungenYears?: WebsiteLosungenSnapshotRow[];
  customDomain?: WebsiteCustomDomainSnapshot | null;
};

const invalid = "The Website Pages snapshot is invalid.";
const foreign = "The Website Pages snapshot references a website page at another location.";
const foreignPeople = "The Website Pages snapshot references a People section at another location.";
const foreignCalendar = "The Website Pages snapshot references a Calendar source at another location.";
const foreignGroups = "The Website Pages snapshot references a Groups source at another location.";
const foreignNews = "The Website Pages snapshot references a News source at another location.";
const olderCustomDomainOmission = "The incoming standby snapshot omits existing Website Pages custom domain settings.";
const olderLosungenOmission = "The incoming standby snapshot omits existing Website Pages Losungen datasets.";
const olderAuditOmission = "The incoming standby snapshot omits existing Website Pages change history.";
const olderInlineLinkOmission = "The incoming standby snapshot omits existing Website Pages inline managed links.";
const olderAnalyticsOmission = "The incoming standby snapshot omits existing Website Pages visitor statistics.";
const olderNativeSlugOmission = "The incoming standby snapshot omits existing Website Pages native content URLs.";
const olderNativeLinkOmission = "The incoming standby snapshot omits existing Website Pages native content links.";
const foreignNativeLink = "The Website Pages snapshot references native website content at another location.";
const olderSharingOmission = "The incoming standby snapshot omits existing Website Pages sharing settings.";
const olderFormattedTextOmission = "The incoming standby snapshot omits existing Website Pages formatted text.";
const olderNativeDescriptionOmission = "The incoming standby snapshot omits existing Website Pages native content descriptions.";
const olderNativePresentationOmission = "The incoming standby snapshot omits existing Website Pages native content presentation.";
const olderPasswordOmission = "The incoming standby snapshot omits existing Website Pages password protection.";
const olderOverviewOmission = "The incoming standby snapshot omits existing Website Pages overview settings.";
const olderVisibilityOmission = "The incoming standby snapshot omits existing Website Pages element visibility settings.";
const olderSidebarOmission = "The incoming standby snapshot omits existing Website Pages sidebar data.";
const olderExternalOmission = "The incoming standby snapshot omits existing Website Pages external services.";
const olderPrivateContactOmission = "The incoming standby snapshot omits existing Website Pages contact button visibility settings.";
const olderContainerOmission = "The incoming standby snapshot omits existing Website Pages sections, disclosures, or tabs.";
const olderEditorialOmission = "The incoming standby snapshot omits existing Website Pages buttons, teasers, or sliders.";
const olderHeaderOmission = "The incoming standby snapshot omits existing Website Pages header slides.";
const olderTonesOmission = "The incoming standby snapshot omits existing Website Pages page color styles.";
const olderLayoutOmission = "The incoming standby snapshot omits existing Website Pages header and footer settings.";
const olderBrandingOmission = "The incoming standby snapshot omits existing Website Pages site branding.";
const olderDescriptionModeOmission = "The incoming standby snapshot omits existing Website Pages SEO description modes.";
const olderAppearanceOmission = "The incoming standby snapshot omits existing Website Pages site appearance.";
const olderExpandableOmission = "The incoming standby snapshot omits existing Website Pages expandable blocks.";
const olderMediaOmission = "The incoming standby snapshot omits existing Website Pages audio or video blocks.";
const olderSeoOmission = "The incoming standby snapshot omits existing Website Pages SEO settings.";
const olderIdentityOmission = "The incoming standby snapshot omits existing Website Pages site identity.";
const olderImageOmission = "The incoming standby snapshot omits existing Website Pages image blocks.";
const olderNewsOmission = "The incoming standby snapshot omits existing Website Pages News blocks.";
const olderPeopleOmission = "The incoming standby snapshot omits existing Website Pages People blocks.";
const olderNativeOmission = "The incoming standby snapshot omits existing Website Pages Calendar or Groups blocks.";
const missing = "The incoming standby snapshot omits existing Website Pages data.";
const overLimit = "Website Pages data exceeds the supported standby snapshot limit.";
const protectedSnapshot = "The Website Pages snapshot must be protected for this standby.";
const maxPages = 100_000;
const maxSnapshotBytes = 50 * 1024 * 1024;
const envelopeContext = Buffer.from("smart-church/website-pages/standby/v1", "utf8");
const canonicalTime = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasFields(value: unknown, keys: readonly string[]): value is Record<string, unknown> {
  return record(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function isPageId(value: unknown): value is string {
  return typeof value === "string" && normalizeWebsitePageId(value) === value;
}

function isPublishedTime(value: unknown): value is string {
  if (typeof value !== "string" || !canonicalTime.test(value) || value.startsWith("0000-")) return false;
  const milliseconds = value.slice(0, 23) + "Z";
  const date = new Date(milliseconds);
  return Number.isFinite(date.getTime()) && date.toISOString() === milliseconds;
}

function isNormalizedContent(input: unknown): input is WebsitePageContent {
  const normalized = normalizeWebsitePageContent(input);
  return normalized !== null && isDeepStrictEqual(input, normalized);
}

function isSettings(value: unknown): value is Settings {
  return hasFields(value, ["site_id", "revision", "title", "enabled", "home_page_id"])
    && isPageId(value.site_id) && websitePageRevision(value.revision)
    && typeof value.title === "string" && websitePageLine(value.title, 120, true) === value.title
    && typeof value.enabled === "boolean" && (value.home_page_id === null || isPageId(value.home_page_id));
}

function isPage(value: unknown): value is Page {
  return hasFields(value, ["id", "slug", "revision", "draft", "published", "published_at"])
    && isPageId(value.id) && isWebsitePageSlug(value.slug) && websitePageRevision(value.revision)
    && isNormalizedContent(value.draft) && (value.published === null
      ? value.published_at === null : isNormalizedContent(value.published) && isPublishedTime(value.published_at));
}

function validateParentGraphs(pages: Map<string, Page>) {
  for (const page of pages.values()) {
    for (const variant of ["draft", "published"] as const) {
      let parentId = page[variant]?.parentId;
      const seen = new Set([page.id]);
      while (parentId) {
        const parent = pages.get(parentId);
        if (!parent || seen.has(parentId) || seen.size >= maxWebsitePageDepth) throw new Error(invalid);
        seen.add(parentId);
        // A withdrawn parent can still own a published child. This branch remains hidden until the parent is republished.
        parentId = parent[variant]?.parentId;
      }
    }
  }
}

/** Canonical normalized page and sidebar content includes this key only for authored visibility restrictions. */
function hasElementVisibility(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasElementVisibility);
  return record(value) && (Object.hasOwn(value, "visibility") || Object.values(value).some(hasElementVisibility));
}

function readSnapshot(input: unknown): Snapshot {
  if (!record(input)) throw new Error(invalid);
  const version = input.version;
  if (version !== 1 && version !== 2 && version !== 3 && version !== 4 && version !== imageVersion
      && version !== identityVersion && version !== redirectVersion && version !== seoVersion && version !== mediaVersion
      && version !== expandableVersion && version !== appearanceVersion && version !== brandingVersion
      && version !== layoutVersion && version !== tonesVersion && version !== libraryVersion && version !== headerVersion && version !== contactVersion && version !== editorialVersion && version !== containerVersion && version !== privateContactVersion && version !== externalVersion && version !== sidebarVersion && version !== visibilityVersion && version !== overviewVersion && version !== passwordVersion && version !== nativePresentationVersion && version !== nativeDescriptionVersion && version !== formattedTextVersion && version !== sharingVersion && version !== nativeLinkVersion && version !== nativeSlugVersion && version !== analyticsVersion && version !== inlineLinkVersion && version !== auditVersion && version !== losungenVersion && version !== currentVersion) throw new Error(invalid);
  const fields = ["version", "sourceDepartmentId", "settings", "pages"];
  if (version >= imageVersion) fields.push("images");
  if (version >= identityVersion) fields.push("identity");
  if (version >= redirectVersion) fields.push("redirects");
  if (version >= appearanceVersion) fields.push("appearance");
  if (version >= brandingVersion) fields.push("branding");
  if (version >= layoutVersion) fields.push("layout");
  if (version >= libraryVersion) fields.push("assets");
  if (version >= contactVersion) fields.push("contactForms");
  if (version >= sidebarVersion) fields.push("sidebar");
  if (version >= passwordVersion) fields.push("passwords");
  if (version >= nativePresentationVersion) fields.push("nativePresentations");
  if (version >= sharingVersion) fields.push("sharing");
  if (version >= nativeSlugVersion) fields.push("nativeSlugAliases");
  if (version >= analyticsVersion) fields.push("analytics");
  if (version >= auditVersion) fields.push("auditLog");
  if (version >= losungenVersion) fields.push("losungenYears");
  if (version >= currentVersion) fields.push("customDomain");
  if (!hasFields(input, fields)
      || !isPageId(input.sourceDepartmentId)
      || (input.settings !== null && !isSettings(input.settings))
      || !Array.isArray(input.pages) || input.pages.length > maxPages || !input.pages.every(isPage)) throw new Error(invalid);
  const { settings, sourceDepartmentId, pages } = input;
  if (version < sidebarVersion && pages.some(page => page.draft.sidebar || page.published?.sidebar)) throw new Error(invalid);
  const sidebar = version >= sidebarVersion ? readWebsiteSidebarSnapshot(input.sidebar, pages) : undefined;
  if (version < passwordVersion && pages.some(page => page.draft.passwordProtected || page.published?.passwordProtected)) throw new Error(invalid);
  const passwords = version >= passwordVersion ? normalizeWebsitePagePasswords(input.passwords, sourceDepartmentId, pages) : undefined;
  const nativePresentations = version >= nativePresentationVersion
    ? normalizeWebsiteNativePresentations(input.nativePresentations, sourceDepartmentId, sidebar ?? emptyWebsiteSidebarSnapshot, version >= nativeDescriptionVersion) : undefined;
  if (version < nativeSlugVersion && nativePresentations?.some(row => row.draft.slug || row.published?.slug)) throw new Error(invalid);
  const nativeSlugAliases = version >= nativeSlugVersion ? normalizeNativeSlugAliases(input.nativeSlugAliases, sourceDepartmentId, nativePresentations ?? []) : undefined;
  const analytics = version >= analyticsVersion ? normalizeWebsiteAnalyticsSnapshot(input.analytics, sourceDepartmentId) : undefined;
  const auditLog = version >= auditVersion ? normalizeWebsiteAuditSnapshot(input.auditLog, sourceDepartmentId) : undefined;
  const losungenYears = version >= losungenVersion ? normalizeWebsiteLosungenSnapshot(input.losungenYears, sourceDepartmentId) : undefined;
  const customDomain = version >= currentVersion ? normalizeWebsiteCustomDomainSnapshot(input.customDomain, sourceDepartmentId) : undefined;
  if (version < overviewVersion && pages.some(page => page.draft.overview || page.published?.overview)) throw new Error(invalid);
  if (version < visibilityVersion && (pages.some(page => hasElementVisibility(page.draft) || hasElementVisibility(page.published))
    || sidebar?.elements.some(element => hasElementVisibility(element.draft) || hasElementVisibility(element.published)))) throw new Error(invalid);
  if (version < externalVersion && pages.some(page => [page.draft, page.published].some(content =>
    content && flattenWebsitePageBlocks(content.blocks).some(block => block.type === "external-service")))) throw new Error(invalid);
  if (version < privateContactVersion && pages.some(page => [page.draft, page.published].some(content =>
    content && flattenWebsitePageBlocks(content.blocks).some(block => block.type === "people" && block.hideContact)))) throw new Error(invalid);
  if (version < containerVersion && pages.some(page => [page.draft, page.published].some(content =>
    content?.blocks.some(block => isWebsitePageContainerType(block.type))))) throw new Error(invalid);
  if (version < editorialVersion && pages.some(page => [page.draft, page.published].some(content =>
    content?.blocks.some(block => block.type === "button" || block.type === "teaser" || block.type === "slider")))) throw new Error(invalid);
  if (version < headerVersion && pages.some(page => page.draft.header !== undefined || page.published?.header !== undefined)) throw new Error(invalid);
  if (version < tonesVersion && pages.some(page => page.draft.tones !== undefined || page.published?.tones !== undefined)) throw new Error(invalid);
  if (version < seoVersion && pages.some(page => page.draft.seo !== undefined || page.published?.seo !== undefined)) throw new Error(invalid);
  if (version < brandingVersion && pages.some(page => [page.draft, page.published]
    .some(content => content?.seo && Object.hasOwn(content.seo, "descriptionMode")))) throw new Error(invalid);
  if (version < expandableVersion && pages.some(page => [page.draft, page.published]
    .some(content => content?.blocks.some(block => block.type === "expandable"
      || (version < mediaVersion && (block.type === "audio" || block.type === "video")))))) throw new Error(invalid);
  const graph = new Map(pages.map(page => [page.id, page]));
  const targets = blockTargets(pages, sidebar, nativePresentations);
  if (version < inlineLinkVersion && targets.inlineLinks) throw new Error(invalid);
  if (version < formattedTextVersion && targets.formattedText) throw new Error(invalid);
  if (version < nativeLinkVersion && targets.nativeLinks.length) throw new Error(invalid);
  const previous = version < imageVersion ? targets : null;
  if (version < libraryVersion && targets.assets.size || version < contactVersion && targets.forms.size) throw new Error(invalid);
  const contactForms = version >= contactVersion ? websiteContactFormsFromSnapshot(input.contactForms, sourceDepartmentId, [...targets.forms]) : undefined;
  const assets = version >= libraryVersion ? websitePageAssetsFromSnapshot(input.assets, sourceDepartmentId) : undefined;
  if (assets) {
    checkWebsitePageAssetReferences(assets, [...targets.assets]);
    if (assets.some(asset => targets.headerVideos.has(asset.id) && asset.kind !== "video")) throw new Error(invalid);
  }
  const images = version >= imageVersion ? websitePageImagesFromSnapshot(input.images, sourceDepartmentId) : undefined;
  const identity = version >= identityVersion && input.identity !== null
    ? normalizeWebsiteSiteIdentitySnapshot(input.identity, sourceDepartmentId) : null;
  const redirects = version >= redirectVersion ? websitePageRedirectsFromSnapshot(input.redirects, sourceDepartmentId) : undefined;
  if (version >= identityVersion && !isDeepStrictEqual(input.identity, identity)) throw new Error(invalid);
  const appearance = version >= appearanceVersion && input.appearance !== null
    ? normalizeWebsiteSiteAppearanceSnapshot(input.appearance, sourceDepartmentId) : null;
  if (version >= appearanceVersion && !isDeepStrictEqual(input.appearance, appearance)) throw new Error(invalid);
  const branding = version >= brandingVersion && input.branding !== null
    ? normalizeWebsiteSiteBrandingSnapshot(input.branding, sourceDepartmentId) : null;
  if (version >= brandingVersion && !isDeepStrictEqual(input.branding, branding)) throw new Error(invalid);
  const layout = version >= layoutVersion && input.layout !== null
    ? normalizeWebsiteSiteLayoutSnapshot(input.layout, sourceDepartmentId) : null;
  if (version >= layoutVersion && !isDeepStrictEqual(input.layout, layout)) throw new Error(invalid);
  if (version < nativeLinkVersion && layout && websiteLayoutNativeTargets(layout.layout).length) throw new Error(invalid);
  const sharing = version >= sharingVersion && input.sharing !== null
    ? normalizeWebsiteSiteSharingSnapshot(input.sharing, sourceDepartmentId) : null;
  if (version >= sharingVersion && !isDeepStrictEqual(input.sharing, sharing)) throw new Error(invalid);
  if ((!settings && (pages.length > 0 || redirects?.length)) || graph.size !== pages.length
      || new Set(pages.map(page => page.slug)).size !== pages.length
      || (settings?.home_page_id && !graph.has(settings.home_page_id))
      || (version === 1 && previous?.people.size)
      || (version < 3 && (previous?.calendarPages.size || previous?.directories.size))
      || (version < 4 && previous?.newsPages.size) || previous?.images.size) throw new Error(invalid);
  validateParentGraphs(graph);
  return { version, sourceDepartmentId, settings, pages: [...pages].sort((left, right) => left.id.localeCompare(right.id)),
    ...(images && { images }), ...(version >= identityVersion && { identity }), ...(redirects && { redirects }),
    ...(version >= appearanceVersion && { appearance }), ...(version >= brandingVersion && { branding }),
    ...(version >= layoutVersion && { layout }), ...(assets && { assets }), ...(contactForms && { contactForms }), ...(sidebar && { sidebar }), ...(passwords && { passwords }), ...(nativePresentations && { nativePresentations }), ...(version >= sharingVersion && { sharing }), ...(nativeSlugAliases && { nativeSlugAliases }), ...(analytics && { analytics }), ...(auditLog && { auditLog }), ...(losungenYears && { losungenYears }), ...(version >= currentVersion && { customDomain }) };
}

function snapshotBytes(snapshot: Snapshot) {
  const bytes = Buffer.from(JSON.stringify(snapshot), "utf8");
  if (bytes.length > maxSnapshotBytes) throw new Error(overLimit);
  return bytes;
}

function blockTargets(pages: Page[], sidebar?: WebsiteSidebarSnapshot, nativePresentations?: WebsiteNativePresentationSnapshot[], layout?: WebsiteSiteLayoutSnapshot | null) {
  const ids = new Set(pages.map(page => page.id));
  const missingPages = new Set<string>(), people = new Set<string>();
  const calendarPages = new Set<string>(), calendars = new Set<string>();
  const directories = new Set<string>(), categories = new Set<string>(), audiences = new Set<string>();
  const newsPages = new Set<string>(), newsGroups = new Set<string>(), newsTopics = new Set<string>();
  const images = new Set<string>(), assets = new Set<string>(), headerVideos = new Set<string>(), forms = new Set<string>();
  let formattedText = false, inlineLinks = false;
  const nativeLinks: WebsiteNativeContentTarget[] = [];
  function addNativeLinks(links: readonly WebsiteNativeContentTarget[]) {
    for (const link of links) {
      nativeLinks.push(link);
      if (link.kind.startsWith("calendar-")) calendarPages.add(link.sourceId);
      else if (link.kind.startsWith("group-")) directories.add(link.sourceId);
      else newsPages.add(link.sourceId);
    }
  }
  if (layout) addNativeLinks(websiteLayoutNativeTargets(layout.layout));
  // Deleted targets remain dormant in both draft and published copies.
  const libraryContents = (sidebar?.elements ?? []).flatMap(row => [row.draft, row.published].flatMap(content => content ? [{ blocks: [content.block] }] : []));
  const nativeContents = (nativePresentations ?? []).flatMap(row => [row.draft, row.published].flatMap(content => content
    ? [{ blocks: content.description?.blocks ?? [], header: content.header }] : []));
  const contents: Array<Pick<WebsitePageContent, "blocks" | "header" | "seo" | "overview"> | null> = [
    ...pages.flatMap(page => [page.draft, page.published]), ...libraryContents, ...nativeContents,
  ];
  for (const content of contents) {
    if (!content) continue;
    for (const id of websitePageContentImageIds(content)) images.add(id);
    for (const id of websitePageAssetIds(content.blocks)) assets.add(id);
    for (const id of websitePageHeaderVideoIds(content.header)) { assets.add(id); headerVideos.add(id); }
    for (const id of websitePageHeaderLinkIds(content.header)) if (!ids.has(id)) missingPages.add(id);
    addNativeLinks(websitePageHeaderNativeTargets(content.header));
    if (content.overview) {
      const { kind, sourceId, preselection, visitorFilters } = content.overview;
      if (kind === "calendar") calendarPages.add(sourceId);
      else if (kind === "groups") directories.add(sourceId);
      else newsPages.add(sourceId);
      for (const selections of [preselection, visitorFilters]) {
        for (const id of selections.calendar ?? []) calendars.add(id);
        for (const id of selections.category ?? []) categories.add(id);
        for (const id of [...(selections.target ?? []), ...(selections.age ?? [])]) audiences.add(id);
        for (const id of selections.group ?? []) newsGroups.add(id);
        if (kind === "news") for (const id of selections.topic ?? []) newsTopics.add(id);
      }
    }
    for (const block of flattenWebsitePageBlocks(content.blocks)) {
      if (block.type === "formatted-text") {
        formattedText = true;
        if (websiteFormattedTextDestinations(block.text).length) inlineLinks = true;
      }
      addNativeLinks(websitePageBlockNativeTargets(block));
      for (const id of websitePageBlockLinkIds(block)) if (!ids.has(id)) missingPages.add(id);
      if (block.type === "people") people.add(block.sectionId);
      if (block.type === "contact-form") forms.add(block.formId);
      if (block.type === "calendar") {
        calendarPages.add(block.calendarPageId);
        if (block.calendarId) calendars.add(block.calendarId);
      }
      if (block.type === "groups") {
        directories.add(block.directoryId);
        if (block.categoryId) categories.add(block.categoryId);
        if (block.targetGroupId) audiences.add(block.targetGroupId);
        if (block.ageGroupId) audiences.add(block.ageGroupId);
      }
      if (block.type === "news") {
        newsPages.add(block.newsPageId);
        if (block.groupId) newsGroups.add(block.groupId);
        if (block.topicId) newsTopics.add(block.topicId);
      }
    }
  }
  return { missingPages, people, calendarPages, calendars, directories, categories, audiences, newsPages, newsGroups, newsTopics, images, assets, headerVideos, forms, formattedText, inlineLinks, nativeLinks };
}

async function hasInlineManagedLinks(db: Db, departmentId: string) {
  const { rows } = await db.query<{ text: string }>(`
    SELECT entry->>'text' AS text FROM (
      SELECT draft,published FROM website_pages WHERE department_id=$1
      UNION ALL SELECT draft,published FROM website_sidebar_elements WHERE department_id=$1
      UNION ALL SELECT draft,published FROM website_native_content_presentation WHERE department_id=$1
    ) authored
    CROSS JOIN LATERAL (VALUES (authored.draft),(authored.published)) content(value)
    CROSS JOIN LATERAL jsonb_path_query(content.value,'$.** ? (@.type == "formatted-text")') entry
    WHERE position('website:' in lower(entry->>'text'))>0`, [departmentId]);
  return rows.some(row => websiteFormattedTextDestinations(row.text).length > 0);
}

async function protectOlderSnapshot(db: Db, departmentId: string, snapshot: Snapshot) {
  if (snapshot.version === currentVersion) return;
  if (await hasWebsiteCustomDomainState(db, departmentId)) throw new Error(olderCustomDomainOmission);
  if (snapshot.version >= losungenVersion) return;
  if (await hasWebsiteLosungenState(db, departmentId)) throw new Error(olderLosungenOmission);
  if (snapshot.version >= auditVersion) return;
  if (await hasWebsiteAuditState(db, departmentId)) throw new Error(olderAuditOmission);
  if (snapshot.version >= inlineLinkVersion) return;
  if (await hasInlineManagedLinks(db, departmentId)) throw new Error(olderInlineLinkOmission);
  if (snapshot.version >= analyticsVersion) return;
  if (await hasWebsiteAnalyticsState(db, departmentId)) throw new Error(olderAnalyticsOmission);
  if (snapshot.version >= nativeSlugVersion) return;
  if (await hasNativeSlugState(db, departmentId)) throw new Error(olderNativeSlugOmission);
  if (snapshot.version >= nativeLinkVersion) return;
  const { rowCount: authoredNativeLinks } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.** ? (@.type == "native" || @.type == "native-link")' OR published @? '$.** ? (@.type == "native" || @.type == "native-link")')
    UNION ALL
    SELECT 1 FROM website_sidebar_elements WHERE department_id=$1 AND
      (draft @? '$.** ? (@.type == "native" || @.type == "native-link")' OR published @? '$.** ? (@.type == "native" || @.type == "native-link")')
    UNION ALL
    SELECT 1 FROM website_native_content_presentation WHERE department_id=$1 AND
      (draft @? '$.** ? (@.type == "native" || @.type == "native-link")' OR published @? '$.** ? (@.type == "native" || @.type == "native-link")')
    UNION ALL
    SELECT 1 FROM website_site_layout WHERE department_id=$1 AND layout @? '$.** ? (@.kind == "native")' LIMIT 1`, [departmentId]);
  if (authoredNativeLinks) throw new Error(olderNativeLinkOmission);
  if (snapshot.version >= sharingVersion) return;
  if (await hasSiteSharing(db, departmentId)) throw new Error(olderSharingOmission);
  if (snapshot.version >= formattedTextVersion) return;
  const { rowCount: authoredFormattedText } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks.** ? (@.type == "formatted-text")'
        OR published @? '$.blocks.** ? (@.type == "formatted-text")')
    UNION ALL
    SELECT 1 FROM website_sidebar_elements WHERE department_id=$1 AND
      (draft @? '$.block.** ? (@.type == "formatted-text")'
        OR published @? '$.block.** ? (@.type == "formatted-text")')
    UNION ALL
    SELECT 1 FROM website_native_content_presentation WHERE department_id=$1 AND
      (draft @? '$.description.blocks.** ? (@.type == "formatted-text")'
        OR published @? '$.description.blocks.** ? (@.type == "formatted-text")') LIMIT 1`, [departmentId]);
  if (authoredFormattedText) throw new Error(olderFormattedTextOmission);
  if (snapshot.version >= nativeDescriptionVersion) return;
  if (await hasWebsiteNativeDescriptions(db, departmentId)) throw new Error(olderNativeDescriptionOmission);
  if (snapshot.version >= nativePresentationVersion) return;
  if (await hasWebsiteNativePresentations(db, departmentId)) throw new Error(olderNativePresentationOmission);
  if (snapshot.version >= passwordVersion) return;
  const { rowCount: protectedPages } = await db.query(
    "SELECT 1 FROM website_page_passwords WHERE department_id=$1 UNION ALL SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'passwordProtected' OR published ? 'passwordProtected') LIMIT 1", [departmentId]);
  if (protectedPages) throw new Error(olderPasswordOmission);
  if (snapshot.version >= overviewVersion) return;
  const { rowCount: authoredOverview } = await db.query("SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'overview' OR published ? 'overview') LIMIT 1", [departmentId]);
  if (authoredOverview) throw new Error(olderOverviewOmission);
  if (snapshot.version >= visibilityVersion) return;
  const { rowCount: authoredVisibility } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.** ? (exists(@.visibility))' OR published @? '$.** ? (exists(@.visibility))')
    UNION ALL
    SELECT 1 FROM website_sidebar_elements WHERE department_id=$1 AND
      (draft @? '$.** ? (exists(@.visibility))' OR published @? '$.** ? (exists(@.visibility))') LIMIT 1`, [departmentId]);
  if (authoredVisibility) throw new Error(olderVisibilityOmission);
  if (snapshot.version >= sidebarVersion) return;
  const { rowCount: sidebarSelection } = await db.query("SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'sidebar' OR published ? 'sidebar') LIMIT 1", [departmentId]);
  if (sidebarSelection || await hasWebsiteSidebar(db, departmentId)) throw new Error(olderSidebarOmission);
  if (snapshot.version >= externalVersion) return;
  const { rowCount: externalService } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks.** ? (@.type == "external-service")'
        OR published @? '$.blocks.** ? (@.type == "external-service")') LIMIT 1`, [departmentId],
  );
  if (externalService) throw new Error(olderExternalOmission);
  if (snapshot.version >= privateContactVersion) return;
  const { rowCount: hiddenContact } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks.** ? (@.type == "people" && @.hideContact == true)'
        OR published @? '$.blocks.** ? (@.type == "people" && @.hideContact == true)') LIMIT 1`, [departmentId],
  );
  if (hiddenContact) throw new Error(olderPrivateContactOmission);
  if (snapshot.version >= containerVersion) return;
  const { rowCount: authoredContainer } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "disclosure" || @.type == "section" || @.type == "tabs")'
        OR published @? '$.blocks[*] ? (@.type == "disclosure" || @.type == "section" || @.type == "tabs")') LIMIT 1`, [departmentId],
  );
  if (authoredContainer) throw new Error(olderContainerOmission);
  if (snapshot.version >= editorialVersion) return;
  const { rowCount: authoredEditorial } = await db.query(`
    SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "button" || @.type == "teaser" || @.type == "slider")'
        OR published @? '$.blocks[*] ? (@.type == "button" || @.type == "teaser" || @.type == "slider")') LIMIT 1`, [departmentId],
  );
  if (authoredEditorial) throw new Error(olderEditorialOmission);
  if (snapshot.version >= contactVersion) return;
  await protectWebsiteContactForms(db, departmentId);
  if (snapshot.version >= headerVersion) return;
  const { rowCount: authoredHeader } = await db.query(
    "SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'header' OR published ? 'header') LIMIT 1", [departmentId],
  );
  if (authoredHeader) throw new Error(olderHeaderOmission);
  if (snapshot.version >= libraryVersion) return;
  await protectWebsitePageAssets(db, departmentId);
  if (snapshot.version >= tonesVersion) return;
  const { rowCount: authoredTones } = await db.query(
    "SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'tones' OR published ? 'tones') LIMIT 1", [departmentId],
  );
  if (authoredTones) throw new Error(olderTonesOmission);
  if (snapshot.version >= layoutVersion) return;
  if (await hasSiteLayout(db, departmentId)) throw new Error(olderLayoutOmission);
  if (snapshot.version >= brandingVersion) return;
  const { rows: [latest] } = await db.query<{ branding: boolean; description_mode: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM website_site_branding WHERE department_id=$1) AS branding,
      EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
        (draft->'seo' ? 'descriptionMode' OR published->'seo' ? 'descriptionMode')) AS description_mode`, [departmentId]);
  if (latest?.branding) throw new Error(olderBrandingOmission);
  if (latest?.description_mode) throw new Error(olderDescriptionModeOmission);
  if (snapshot.version >= appearanceVersion) return;
  if (await hasSiteAppearance(db, departmentId)) throw new Error(olderAppearanceOmission);
  if (snapshot.version >= expandableVersion) return;
  const { rows: [modern] } = await db.query<{ media: boolean; seo: boolean; expandable: boolean }>(`
    SELECT $3 AND EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "audio" || @.type == "video")'
        OR published @? '$.blocks[*] ? (@.type == "audio" || @.type == "video")')) AS media,
      $2 AND EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND (draft ? 'seo' OR published ? 'seo')) AS seo,
      EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "expandable")'
        OR published @? '$.blocks[*] ? (@.type == "expandable")')) AS expandable`,
  [departmentId, snapshot.version < seoVersion, snapshot.version < mediaVersion]);
  if (modern?.expandable) throw new Error(olderExpandableOmission);
  if (modern?.media) throw new Error(olderMediaOmission);
  if (modern?.seo) throw new Error(olderSeoOmission);
  if (snapshot.version >= redirectVersion) return;
  await protectWebsitePageRedirects(db, departmentId);
  if (snapshot.version === identityVersion) return;
  if (await hasSiteIdentity(db, departmentId)) throw new Error(olderIdentityOmission);
  if (snapshot.version === imageVersion) return;
  const { rows: [found] } = await db.query<{ people: boolean; native_sources: boolean; news: boolean; images: boolean }>(`
    SELECT $2 AND EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "people")' OR published @? '$.blocks[*] ? (@.type == "people")')) AS people,
      $3 AND EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "calendar" || @.type == "groups")'
        OR published @? '$.blocks[*] ? (@.type == "calendar" || @.type == "groups")')) AS native_sources,
      $4 AND EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "news")' OR published @? '$.blocks[*] ? (@.type == "news")')) AS news,
      EXISTS(SELECT 1 FROM website_pages WHERE department_id=$1 AND
      (draft @? '$.blocks[*] ? (@.type == "image" || @.type == "gallery")'
        OR published @? '$.blocks[*] ? (@.type == "image" || @.type == "gallery")')) AS images`,
  [departmentId, snapshot.version === 1, snapshot.version < 3, snapshot.version < 4]);
  if (found?.people) throw new Error(olderPeopleOmission);
  if (found?.native_sources) throw new Error(olderNativeOmission);
  if (found?.news) throw new Error(olderNewsOmission);
  if (found?.images) throw new Error(olderImageOmission);
  await protectWebsitePageImages(db, departmentId);
}

async function assertOptionalReferenceScope(
  db: Db, departmentId: string, targets: ReturnType<typeof blockTargets>,
) {
  const checked = [
    { ids: targets.people, table: "people_website_sections", key: "id", error: foreignPeople },
    { ids: targets.calendarPages, table: "church_calendar_website_settings", key: "page_id", error: foreignCalendar },
    { ids: targets.calendars, table: "church_calendar_calendars", key: "id", error: foreignCalendar },
    { ids: targets.directories, table: "community_website_groups_settings", key: "page_id", error: foreignGroups },
    { ids: targets.categories, table: "group_category_definitions", key: "id", error: foreignGroups },
    { ids: targets.audiences, table: "group_audience_definitions", key: "id", error: foreignGroups },
    { ids: targets.newsPages, table: "community_website_news_settings", key: "page_id", error: foreignNews },
    { ids: targets.newsGroups, table: "church_groups", key: "id", error: foreignNews },
    { ids: targets.newsTopics, table: "community_website_news_tags", key: "id", error: foreignNews },
  ].filter(check => check.ids.size);
  if (!checked.length) return;
  const { rows } = await db.query<{ name: string }>(`
    SELECT name FROM unnest($1::text[]) AS requested(name) WHERE to_regclass('public.' || name) IS NOT NULL`,
  [checked.map(check => check.table)]);
  const available = new Set(rows.map(row => row.name));
  for (const { ids, table, key, error } of checked) {
    if (!available.has(table)) continue;
    const { rowCount } = await db.query(
      `SELECT 1 FROM ${table} WHERE department_id<>$1 AND ${key}=ANY($2::uuid[]) LIMIT 1`,
      [departmentId, [...ids]],
    );
    if (rowCount) throw new Error(error);
  }
}

function assertNativeDependencyScope(
  input: unknown, sourceDepartmentId: string, sources: readonly { field: string; key: string; ids: Set<string> }[], error: string,
) {
  if (!record(input) || !sources.some(source => source.ids.size)) return;
  if (Object.hasOwn(input, "sourceDepartmentId") && input.sourceDepartmentId !== sourceDepartmentId) throw new Error(error);
  for (const { field, key, ids } of sources) {
    const values = input[field];
    const rows = Array.isArray(values) ? values : [values];
    if (rows.some(row => {
      if (!record(row)) return false;
      const id = row[key];
      return isPageId(id) && ids.has(id) && Object.hasOwn(row, "department_id") && row.department_id !== sourceDepartmentId;
    })) throw new Error(error);
  }
}

async function checkReferenceScope(db: Db, departmentId: string, snapshot: Snapshot) {
  await checkWebsiteCustomDomainSnapshotScope(db, departmentId, snapshot.customDomain ?? null);
  if (snapshot.analytics?.settings) {
    const { rowCount } = await db.query("SELECT 1 FROM pg_timezone_names WHERE name=$1", [snapshot.analytics.settings.timezone]);
    if (!rowCount) throw new Error(invalid);
  }
  const targets = blockTargets(snapshot.pages, snapshot.sidebar, snapshot.nativePresentations, snapshot.layout);
  const brandingImages = snapshot.branding ? websiteBrandingImageIds(snapshot.branding.branding) : [];
  await checkWebsitePageImageScope(db, departmentId, snapshot.images ?? [], [...targets.images, ...brandingImages]);
  await checkWebsitePageAssetScope(db, departmentId, snapshot.assets ?? [], [...targets.assets]);
  if (snapshot.contactForms) await checkWebsiteContactFormScope(db, departmentId, snapshot.contactForms, [...targets.forms]);
  const localPages = new Set(snapshot.pages.map(page => page.id));
  if (snapshot.layout) {
    for (const id of websiteLayoutPageIds(snapshot.layout.layout)) {
      if (!localPages.has(id)) targets.missingPages.add(id);
    }
  }
  await assertOptionalReferenceScope(db, departmentId, targets);
  await checkWebsiteNativePresentationScope(db, departmentId, snapshot.nativePresentations ?? []);
  if (await nativeLinkTargetsAreForeign(db, departmentId, targets.nativeLinks)) throw new Error(foreignNativeLink);
  if (!snapshot.settings && !targets.missingPages.size) return;
  const { rows: [scope] } = await db.query<{ site_collision: boolean; foreign_page: boolean }>(`
    SELECT EXISTS (SELECT 1 FROM website_page_settings WHERE department_id<>$1 AND site_id=$2) AS site_collision,
           EXISTS (SELECT 1 FROM website_pages WHERE department_id<>$1 AND id=ANY($3::uuid[])) AS foreign_page`,
  [departmentId, snapshot.settings?.site_id ?? null, [...targets.missingPages]]);
  if (scope?.site_collision) throw new Error("The public Website Pages site ID belongs to another location.");
  if (scope?.foreign_page) throw new Error(foreign);
  if (!snapshot.settings) return;
  await checkWebsitePageRedirectScope(db, departmentId, snapshot.redirects ?? [], localPages);
}

async function collect(db: Db, departmentId: string) {
  const settings = await db.query<Settings>(
    "SELECT site_id,revision,title,enabled,home_page_id FROM website_page_settings WHERE department_id=$1", [departmentId]);
  const pages = await db.query<Page>(`
    SELECT id,slug,revision,draft,published,to_char(published_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS published_at
      FROM website_pages WHERE department_id=$1 ORDER BY id`, [departmentId]);
  const assetSize = await inspectWebsitePageAssets(db, departmentId);
  const contactSize = await inspectWebsiteContactForms(db, departmentId);
  const nativeSize = await inspectWebsiteNativePresentations(db, departmentId);
  const aliasSize = await inspectNativeSlugAliases(db, departmentId);
  const analyticsSize = await inspectWebsiteAnalyticsSnapshot(db, departmentId);
  const auditSize = await inspectWebsiteAuditSnapshot(db, departmentId);
  const losungenSize = await inspectWebsiteLosungenSnapshot(db, departmentId);
  const customDomainSize = await inspectWebsiteCustomDomainSnapshot(db, departmentId);
  if (losungenSize.recordCount > maxWebsiteLosungenSnapshotRecords || auditSize.recordCount > maxWebsiteAuditSnapshotRecords || analyticsSize.bucketCount > maxWebsiteAnalyticsSnapshotRecords || aliasSize.recordCount > maxNativeSlugAliases || nativeSize.recordCount > maxNativePresentationSnapshotRecords || assetSize.recordCount > maxWebsitePageAssetSnapshotRecords || contactSize.recordCount > maxWebsiteContactFormSnapshotRecords
    || assetSize.base64Bytes + assetSize.metadataBytes + contactSize.metadataBytes + nativeSize.metadataBytes + aliasSize.metadataBytes + analyticsSize.metadataBytes + auditSize.metadataBytes + losungenSize.metadataBytes + customDomainSize.metadataBytes > maxSnapshotBytes) throw new Error(overLimit);
  const images = await loadWebsitePageImages(db, departmentId);
  const assets = await loadWebsitePageAssets(db, departmentId);
  const identity = await readWebsiteSiteIdentitySnapshot(db, departmentId);
  const appearance = await readWebsiteSiteAppearanceSnapshot(db, departmentId);
  const branding = await readWebsiteSiteBrandingSnapshot(db, departmentId);
  const layout = await readWebsiteSiteLayoutSnapshot(db, departmentId);
  const sharing = await readWebsiteSiteSharingSnapshot(db, departmentId);
  const redirects = await loadWebsitePageRedirects(db, departmentId);
  const snapshot = readSnapshot({
    version: currentVersion, sourceDepartmentId: departmentId, settings: settings.rows[0] ?? null, pages: pages.rows, images, identity, redirects,
    appearance, branding, layout, assets, contactForms: await loadWebsiteContactForms(db, departmentId), sidebar: await loadWebsiteSidebarSnapshot(db, departmentId), passwords: await loadWebsitePagePasswords(db, departmentId),
    nativePresentations: await loadWebsiteNativePresentations(db, departmentId), sharing, nativeSlugAliases: await loadNativeSlugAliases(db, departmentId),
    analytics: await loadWebsiteAnalyticsSnapshot(db, departmentId), auditLog: await loadWebsiteAuditSnapshot(db, departmentId),
    losungenYears: await loadWebsiteLosungenSnapshot(db, departmentId),
    customDomain: await loadWebsiteCustomDomainSnapshot(db, departmentId),
  });
  await checkReferenceScope(db, departmentId, snapshot);
  return snapshot;
}

async function hasSite(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_page_settings WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasSiteIdentity(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_site_identity WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasSiteAppearance(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_site_appearance WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasSiteBranding(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_site_branding WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasSiteLayout(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_site_layout WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasSiteSharing(db: Db, departmentId: string) {
  const result = await db.query("SELECT 1 FROM website_site_sharing WHERE department_id=$1", [departmentId]);
  return result.rowCount === 1;
}

async function hasWebsiteData(db: Db, departmentId: string) {
  return await hasSite(db, departmentId) || await hasWebsitePageImages(db, departmentId)
    || await hasSiteIdentity(db, departmentId) || await hasSiteAppearance(db, departmentId)
    || await hasSiteBranding(db, departmentId) || await hasSiteLayout(db, departmentId) || await hasSiteSharing(db, departmentId) || await hasWebsitePageAssets(db, departmentId)
    || await hasWebsiteContactForms(db, departmentId) || await hasWebsiteSidebar(db, departmentId)
    || await hasWebsiteNativePresentations(db, departmentId) || await hasWebsiteAnalyticsState(db, departmentId) || await hasWebsiteAuditState(db, departmentId) || await hasWebsiteLosungenState(db, departmentId) || await hasWebsiteCustomDomainState(db, departmentId);
}

async function restoreSiteIdentity(db: Db, departmentId: string, identity: WebsiteSiteIdentitySnapshot | null) {
  if (identity) {
    await db.query(`
      INSERT INTO website_site_identity(department_id,revision,identity) VALUES($1,$2,$3::jsonb)
      ON CONFLICT (department_id) DO UPDATE SET revision=EXCLUDED.revision,identity=EXCLUDED.identity`,
    [departmentId, identity.revision, JSON.stringify(identity.identity)]);
  } else {
    await db.query("DELETE FROM website_site_identity WHERE department_id=$1", [departmentId]);
  }
}

async function restoreSiteAppearance(db: Db, departmentId: string, appearance: WebsiteSiteAppearanceSnapshot | null) {
  if (appearance) {
    await db.query(`
      INSERT INTO website_site_appearance(department_id,revision,appearance) VALUES($1,$2,$3::jsonb)
      ON CONFLICT (department_id) DO UPDATE SET revision=EXCLUDED.revision,appearance=EXCLUDED.appearance`,
    [departmentId, appearance.revision, JSON.stringify(appearance.appearance)]);
  } else {
    await db.query("DELETE FROM website_site_appearance WHERE department_id=$1", [departmentId]);
  }
}

async function restoreSiteBranding(db: Db, departmentId: string, branding: WebsiteSiteBrandingSnapshot | null) {
  if (branding) {
    await db.query(`
      INSERT INTO website_site_branding(department_id,revision,branding) VALUES($1,$2,$3::jsonb)
      ON CONFLICT (department_id) DO UPDATE SET revision=EXCLUDED.revision,branding=EXCLUDED.branding`,
    [departmentId, branding.revision, JSON.stringify(branding.branding)]);
  } else {
    await db.query("DELETE FROM website_site_branding WHERE department_id=$1", [departmentId]);
  }
}

async function restoreSiteLayout(db: Db, departmentId: string, layout: WebsiteSiteLayoutSnapshot | null) {
  if (layout) {
    await db.query(`
      INSERT INTO website_site_layout(department_id,revision,layout) VALUES($1,$2,$3::jsonb)
      ON CONFLICT (department_id) DO UPDATE SET revision=EXCLUDED.revision,layout=EXCLUDED.layout`,
    [departmentId, layout.revision, JSON.stringify(layout.layout)]);
  } else {
    await db.query("DELETE FROM website_site_layout WHERE department_id=$1", [departmentId]);
  }
}

async function restoreSiteSharing(db: Db, departmentId: string, sharing: WebsiteSiteSharingSnapshot | null) {
  if (sharing) {
    await db.query(`
      INSERT INTO website_site_sharing(department_id,revision,channels) VALUES($1,$2,$3::jsonb)
      ON CONFLICT (department_id) DO UPDATE SET revision=EXCLUDED.revision,channels=EXCLUDED.channels`,
    [departmentId, sharing.revision, JSON.stringify(sharing.channels)]);
  } else {
    await db.query("DELETE FROM website_site_sharing WHERE department_id=$1", [departmentId]);
  }
}

function openEnvelope(input: unknown, open: (value: string) => string) {
  if (!hasFields(input, ["version", "sealedKey", "iv", "tag", "ciphertext"]) || input.version !== 1
      || typeof input.sealedKey !== "string" || input.sealedKey.length > 65_536
      || typeof input.iv !== "string" || input.iv.length !== 16 || typeof input.tag !== "string" || input.tag.length !== 24
      || typeof input.ciphertext !== "string" || input.ciphertext.length > Math.ceil(maxSnapshotBytes / 3) * 4) throw new Error(protectedSnapshot);
  const key = Buffer.from(open(input.sealedKey), "base64");
  const iv = Buffer.from(input.iv, "base64");
  const tag = Buffer.from(input.tag, "base64");
  if (key.length !== 32 || iv.length !== 12 || tag.length !== 16) throw new Error(protectedSnapshot);
  const decipher = createDecipheriv("aes-256-gcm", key, iv);
  decipher.setAAD(envelopeContext);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(Buffer.from(input.ciphertext, "base64")), decipher.final()]);
  if (plain.length > maxSnapshotBytes) throw new Error(overLimit);
  return readSnapshot(JSON.parse(plain.toString("utf8")));
}

export function registerWebsitePagesReplication(context: ModuleServerContext) {
  const { pool, isDatabaseReady } = context;
  context.replication.register({
    schemaVersion: String(currentVersion),
    requiresSnapshot: async departmentId => Boolean(pool && isDatabaseReady() && await hasWebsiteData(pool, departmentId)),
    async inspect(departmentId) {
      if (!pool || !isDatabaseReady()) return { ready: false, blockers: ["The Website Pages database is unavailable."], recordCount: 0 };
      const { rows: [counts] } = await pool.query<{ pages: number; settings: number; identity: number; redirects: number; appearance: number; branding: number; layout: number; sharing: number; bytes: string }>(`
        SELECT count(*)::int AS pages,
          (SELECT count(*)::int FROM website_page_settings WHERE department_id=$1) AS settings,
          (SELECT count(*)::int FROM website_site_identity WHERE department_id=$1) AS identity,
          (SELECT count(*)::int FROM website_page_redirects WHERE department_id=$1) AS redirects,
          (SELECT count(*)::int FROM website_site_appearance WHERE department_id=$1) AS appearance,
          (SELECT count(*)::int FROM website_site_branding WHERE department_id=$1) AS branding,
          (SELECT count(*)::int FROM website_site_layout WHERE department_id=$1) AS layout,
          (SELECT count(*)::int FROM website_site_sharing WHERE department_id=$1) AS sharing,
          (COALESCE(sum(octet_length(to_jsonb(page)::text)),0) + COALESCE((
            SELECT octet_length(to_jsonb(details)::text) FROM website_site_identity details WHERE department_id=$1
          ),0) + COALESCE((
            SELECT sum(octet_length(to_jsonb(rule)::text)) FROM website_page_redirects rule WHERE department_id=$1
          ),0) + COALESCE((
            SELECT octet_length(to_jsonb(style)::text) FROM website_site_appearance style WHERE department_id=$1
          ),0) + COALESCE((
            SELECT octet_length(to_jsonb(brand)::text) FROM website_site_branding brand WHERE department_id=$1
          ),0) + COALESCE((
            SELECT octet_length(to_jsonb(structure)::text) FROM website_site_layout structure WHERE department_id=$1
          ),0) + COALESCE((
            SELECT octet_length(to_jsonb(sharing)::text) FROM website_site_sharing sharing WHERE department_id=$1
          ),0))::text AS bytes
          FROM website_pages page WHERE department_id=$1`, [departmentId]);
      const images = await inspectWebsitePageImages(pool, departmentId);
      const assets = await inspectWebsitePageAssets(pool, departmentId);
      const forms = await inspectWebsiteContactForms(pool, departmentId);
      const sidebar = await inspectWebsiteSidebar(pool, departmentId);
      const passwords = await inspectWebsitePagePasswords(pool, departmentId);
      const native = await inspectWebsiteNativePresentations(pool, departmentId);
      const aliases = await inspectNativeSlugAliases(pool, departmentId);
      const analytics = await inspectWebsiteAnalyticsSnapshot(pool, departmentId);
      const audit = await inspectWebsiteAuditSnapshot(pool, departmentId);
      const losungen = await inspectWebsiteLosungenSnapshot(pool, departmentId);
      const customDomain = await inspectWebsiteCustomDomainSnapshot(pool, departmentId);
      const recordCount = counts!.pages + counts!.settings + counts!.identity + counts!.redirects
        + counts!.appearance + counts!.branding + counts!.layout + counts!.sharing + images.recordCount + assets.recordCount + forms.recordCount + sidebar.recordCount + passwords.recordCount + native.recordCount + aliases.recordCount + analytics.recordCount + audit.recordCount + losungen.recordCount + customDomain.recordCount;
      const blockers = counts!.pages > maxPages || images.recordCount > maxWebsitePageImageSnapshotRecords
        || counts!.redirects > maxWebsitePageRedirectSnapshotRecords || assets.recordCount > maxWebsitePageAssetSnapshotRecords
        || forms.recordCount > maxWebsiteContactFormSnapshotRecords || sidebar.overLimit || native.recordCount > maxNativePresentationSnapshotRecords || aliases.recordCount > maxNativeSlugAliases || analytics.bucketCount > maxWebsiteAnalyticsSnapshotRecords || audit.recordCount > maxWebsiteAuditSnapshotRecords || losungen.recordCount > maxWebsiteLosungenSnapshotRecords
        || Number(counts!.bytes) + sidebar.metadataBytes + passwords.metadataBytes + native.metadataBytes + aliases.metadataBytes + analytics.metadataBytes + audit.metadataBytes + losungen.metadataBytes + customDomain.metadataBytes + images.base64Bytes + assets.base64Bytes + assets.metadataBytes + forms.metadataBytes > maxSnapshotBytes ? [overLimit] : [];
      return { ready: blockers.length === 0, blockers, recordCount };
    },
    async exportSnapshot(client, departmentId) {
      const snapshot = await collect(client, departmentId);
      snapshotBytes(snapshot);
      return snapshot;
    },
    async prepareSnapshotForPeer(input, seal) {
      const plain = snapshotBytes(readSnapshot(input));
      const key = randomBytes(32), iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      cipher.setAAD(envelopeContext);
      const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
      return { version: 1, sealedKey: seal(key.toString("base64")), iv: iv.toString("base64"),
        tag: cipher.getAuthTag().toString("base64"), ciphertext: ciphertext.toString("base64") };
    },
    async restoreSnapshotFromPeer(input, open) {
      return openEnvelope(input, open);
    },
    restoreDependencies: {
      moduleIds: ["core-site", "people-records", "church-calendar", "community", "community-feed"],
      validate(input, dependencies) {
        const snapshot = readSnapshot(input);
        const core = dependencies.get("core-site");
        if (!record(core) || core.sourceDepartmentId !== snapshot.sourceDepartmentId) {
          throw new Error("The Website Pages snapshot belongs to a different source location than the Core snapshot.");
        }
        const targets = blockTargets(snapshot.pages, snapshot.sidebar, snapshot.nativePresentations, snapshot.layout);
        checkWebsiteNativePresentationDependencies([...(snapshot.nativePresentations ?? []),
          ...targets.nativeLinks.map(link => ({ kind: link.kind, content_id: link.id }))], snapshot.sourceDepartmentId, dependencies);
        const peopleTargets = targets.people;
        const people = dependencies.get("people-records");
        if (peopleTargets.size && record(people)) {
          if (people.sourceDepartmentId !== snapshot.sourceDepartmentId) throw new Error(foreignPeople);
          const sections = Array.isArray(people.websitePeopleSections) ? people.websitePeopleSections : [];
          if (sections.some(section => record(section) && isPageId(section.id) && peopleTargets.has(section.id)
            && section.department_id !== snapshot.sourceDepartmentId)) throw new Error(foreignPeople);
        }
        assertNativeDependencyScope(dependencies.get("church-calendar"), snapshot.sourceDepartmentId, [
          { field: "websiteSettings", key: "page_id", ids: targets.calendarPages },
          { field: "calendars", key: "id", ids: targets.calendars },
        ], foreignCalendar);
        const feed = dependencies.get("community-feed");
        if (targets.newsPages.size && record(feed)) {
          const settings = record(feed.websiteNews) ? feed.websiteNews.settings : null;
          const tags = record(feed.websiteNewsTags) ? feed.websiteNewsTags.tags : null;
          assertNativeDependencyScope({ sourceDepartmentId: feed.sourceDepartmentId, settings, tags }, snapshot.sourceDepartmentId, [
            { field: "settings", key: "page_id", ids: targets.newsPages },
            { field: "tags", key: "id", ids: targets.newsTopics },
          ], foreignNews);
        }
        assertNativeDependencyScope(dependencies.get("community"), snapshot.sourceDepartmentId, [
          { field: "websiteGroups", key: "page_id", ids: targets.directories },
          { field: "categoryDefinitions", key: "id", ids: targets.categories },
          { field: "audienceDefinitions", key: "id", ids: targets.audiences },
        ], foreignGroups);
      },
    },
    async validateRestoreTarget(client, departmentId, input) {
      if (input === undefined) {
        if (await hasWebsiteData(client, departmentId)) throw new Error(missing);
        return;
      }
      const snapshot = readSnapshot(input);
      await protectOlderSnapshot(client, departmentId, snapshot);
      await checkReferenceScope(client, departmentId, snapshot);
    },
    async restoreSnapshot(client, departmentId, input) {
      const snapshot = readSnapshot(input);
      await protectOlderSnapshot(client, departmentId, snapshot);
      await checkReferenceScope(client, departmentId, snapshot);
      const images = snapshot.images ?? [], redirects = snapshot.redirects ?? [];
      await restoreWebsitePageImages(client, departmentId, images);
      const targets = blockTargets(snapshot.pages, snapshot.sidebar, snapshot.nativePresentations);
      if (snapshot.assets) await restoreWebsitePageAssets(client, departmentId, snapshot.assets, [...targets.assets]);
      const contactForms = snapshot.contactForms
        ? await scopeWebsiteContactFormsForRestore(client, departmentId, snapshot.contactForms) : emptyContactForms;
      if (snapshot.contactForms) await restoreWebsiteContactForms(client, departmentId, contactForms, [...targets.forms]);
      if (snapshot.version >= identityVersion) await restoreSiteIdentity(client, departmentId, snapshot.identity ?? null);
      if (snapshot.version >= appearanceVersion) await restoreSiteAppearance(client, departmentId, snapshot.appearance ?? null);
      if (snapshot.version >= brandingVersion) await restoreSiteBranding(client, departmentId, snapshot.branding ?? null);
      if (snapshot.version >= layoutVersion) await restoreSiteLayout(client, departmentId, snapshot.layout ?? null);
      if (snapshot.version >= sharingVersion) await restoreSiteSharing(client, departmentId, snapshot.sharing ?? null);
      const sidebarRecordCount = snapshot.sidebar ? await restoreWebsiteSidebar(client, departmentId, snapshot.sidebar) : 0;
      await restoreWebsiteNativePresentations(client, departmentId, snapshot.nativePresentations ?? []);
      await restoreNativeSlugAliases(client, departmentId, snapshot.nativeSlugAliases ?? []);
      const analytics = snapshot.analytics ?? emptyWebsiteAnalyticsSnapshot;
      await restoreWebsiteAnalyticsSnapshot(client, departmentId, analytics);
      resetWebsiteAnalyticsSessions(departmentId);
      const auditLog = snapshot.auditLog ?? [];
      await restoreWebsiteAuditSnapshot(client, departmentId, auditLog);
      const losungenYears = snapshot.losungenYears ?? [];
      await restoreWebsiteLosungenSnapshot(client, departmentId, losungenYears);
      await restoreWebsiteCustomDomainSnapshot(client, departmentId, snapshot.customDomain ?? null);
      const recordCount = sidebarRecordCount + (snapshot.nativePresentations?.length ?? 0) + (snapshot.nativeSlugAliases?.length ?? 0) + analytics.buckets.length + Number(Boolean(analytics.settings)) + auditLog.length + losungenYears.length + Number(Boolean(snapshot.customDomain)) + images.length + Number(Boolean(snapshot.identity)) + redirects.length
        + Number(Boolean(snapshot.appearance)) + Number(Boolean(snapshot.branding)) + Number(Boolean(snapshot.layout)) + Number(Boolean(snapshot.sharing))
        + (snapshot.assets?.length ?? 0) + contactForms.definitions.length + contactForms.submissions.length + contactForms.deliveries.length;
      await client.query("DELETE FROM website_page_settings WHERE department_id=$1", [departmentId]);
      if (!snapshot.settings) return { recordCount };
      const settings = snapshot.settings;
      await client.query(`
        INSERT INTO website_page_settings(department_id,site_id,revision,title,enabled,home_page_id) VALUES ($1,$2,$3,$4,$5,$6)`,
      [departmentId, settings.site_id, settings.revision, settings.title, settings.enabled, settings.home_page_id]);
      if (snapshot.pages.length) await client.query(`
        INSERT INTO website_pages(department_id,id,slug,revision,draft,published,published_at)
        SELECT $1,id,slug,revision,draft,published,published_at FROM jsonb_to_recordset($2::jsonb)
          AS page(id uuid,slug text,revision integer,draft jsonb,published jsonb,published_at timestamptz)`,
      [departmentId, JSON.stringify(snapshot.pages)]);
      await restoreWebsitePagePasswords(client, departmentId, snapshot.passwords ?? []);
      await insertWebsitePageRedirects(client, departmentId, redirects);
      return { recordCount: snapshot.pages.length + recordCount + (snapshot.passwords?.length ?? 0) + 1 };
    },
    async verifySnapshot(client, departmentId, input) {
      const expected = readSnapshot(input);
      const actual = await collect(client, departmentId);
      const images = (expected.images ?? []).map(image => ({ ...image, department_id: departmentId }));
      const assets = (expected.assets ?? []).map(asset => ({ ...asset, department_id: departmentId }));
      const identity = expected.identity ? { ...expected.identity, department_id: departmentId } : null;
      const redirects = (expected.redirects ?? []).map(redirect => ({ ...redirect, department_id: departmentId }));
      const appearance = expected.appearance ? { ...expected.appearance, department_id: departmentId } : null;
      const branding = expected.branding ? { ...expected.branding, department_id: departmentId } : null;
      const layout = expected.layout ? { ...expected.layout, department_id: departmentId } : null;
      const sharing = expected.sharing ? { ...expected.sharing, department_id: departmentId } : null;
      const contactForms = await scopeWebsiteContactFormsForRestore(client, departmentId, expected.contactForms ?? emptyContactForms);
      const match = isDeepStrictEqual({
        ...expected, version: actual.version, sourceDepartmentId: departmentId, images, identity, redirects, appearance, branding, layout, sharing, assets, contactForms, sidebar: expected.sidebar ?? emptyWebsiteSidebarSnapshot,
        passwords: (expected.passwords ?? []).map(row => ({ ...row, department_id: departmentId })),
        nativePresentations: (expected.nativePresentations ?? []).map(row => ({ ...row, department_id: departmentId })),
        nativeSlugAliases: (expected.nativeSlugAliases ?? []).map(row => ({ ...row, department_id: departmentId })),
        analytics: { settings: expected.analytics?.settings ? { ...expected.analytics.settings, department_id: departmentId } : null,
          buckets: (expected.analytics?.buckets ?? []).map(row => ({ ...row, department_id: departmentId })) },
        auditLog: (expected.auditLog ?? []).map(row => ({ ...row, department_id: departmentId })),
        losungenYears: (expected.losungenYears ?? []).map(row => ({ ...row, department_id: departmentId })),
        customDomain: expected.customDomain ? { ...expected.customDomain, department_id: departmentId } : null,
      }, actual);
      return match ? { ready: true, blockers: [] } : { ready: false, blockers: ["Website Pages differ from the signed snapshot."] };
    },
  });
}
