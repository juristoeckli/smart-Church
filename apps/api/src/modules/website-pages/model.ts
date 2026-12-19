import { isWebsiteVisibilityOpen, normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget, normalizeWebsiteFormattedText, websiteFormattedTextDestinations, normalizeWebsitePublicLink as publicLink, type WebsiteFormattedTextBlock, websiteOverviewAxes, websiteOverviewHorizonLimits, websiteOverviewMaxSelections, type WebsiteExternalBlock, type WebsiteOverviewAxis, type WebsiteOverviewFilters, type WebsiteOverviewKind, type WebsiteOverviewSettings, type WebsiteSidebarEntry, type WebsiteSidebarSelection } from "@smart-church/contracts";
import { normalizeWebsiteExternalSource } from "./external-source.js";
import { normalizeWebsiteCalendarTopicKey } from "../church-calendar/website-calendar-topics.js";
import { normalizeWebsiteMediaSource, type WebsiteMediaProvider } from "./media-source.js";
import { flattenWebsitePageBlocks, normalizeWebsitePageBlockList, type WebsitePageBlockTree } from "./page-containers.js";
import { normalizeWebsitePageHeader, normalizeWebsitePageHeaderLink, websitePageHeaderImageIds, type WebsitePageHeader, type WebsitePageHeaderLink } from "./header-slides.js";
import { isWebsiteContactFormBlockOpen, normalizeWebsiteContactFormBlock, type WebsiteContactFormBlock } from "./contact-form-block.js";
import { normalizeWebsiteEditorialBlock, websiteEditorialBlockImageIds, websiteEditorialBlockPageIds, websiteEditorialBlockNativeTargets, type WebsiteEditorialBlock } from "./editorial-blocks.js";

export const websitePagesModuleId = "website-pages";
export const maxWebsitePageDepth = 16;
export const maxRevision = 2_147_483_647;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const singleLineControls = /\p{Cc}/u;
const multilineControls = /[^\P{Cc}\t\n]/u;

type WebsitePageMediaBlock = { label: string; provider: WebsiteMediaProvider; url: string }
  & ({ type: "audio" } | { type: "video" });

export type WebsitePageBlock = WebsitePageBlockTree<WebsitePageLeafBlock>;
export type WebsitePageLeafBlock =
  | { type: "text"; text: string }
  | WebsiteFormattedTextBlock
  | { type: "expandable"; label: string; text: string; open: boolean }
  | { type: "link"; label: string; href: string }
  | { type: "page"; label: string; pageId: string }
  | { type: "native-link"; label: string; target: WebsiteNativeContentTarget }
  | { type: "people"; label: string; sectionId: string; hideContact?: boolean }
  | { type: "calendar"; label: string; calendarPageId: string; limit: number; calendarId: string | null; topicKey: string | null }
  | { type: "groups"; label: string; directoryId: string; limit: number; categoryId: string | null;
      targetGroupId: string | null; ageGroupId: string | null }
  | { type: "news"; label: string; newsPageId: string; limit: number; groupId: string | null; topicId: string | null }
  | { type: "image"; label: string; imageId: string }
  | { type: "banner"; label: string; imageId: string; link: WebsitePageHeaderLink | null }
  | { type: "gallery"; label: string; imageIds: string[] }
  | { type: "asset"; label: string; assetId: string }
  | WebsitePageMediaBlock | WebsiteContactFormBlock | WebsiteEditorialBlock | WebsiteExternalBlock;

export type WebsitePageSeoDescriptionMode = "inherit" | "custom" | "disabled";
export type WebsitePageSeo = { title: string; description: string; imageId: string | null; descriptionMode?: WebsitePageSeoDescriptionMode };

export type WebsitePageTone = "inherit" | "canvas" | "panel" | "accent";
export type WebsitePageTones = { header: WebsitePageTone; content: WebsitePageTone; footer: WebsitePageTone };

export type WebsitePageContent = {
  title: string; subtitle: string; layout: "standard" | "portal" | "overview"; parentId: string | null;
  showInNavigation: boolean; navigationLabel: string; sortOrder: number; blocks: WebsitePageBlock[]; seo?: WebsitePageSeo; tones?: WebsitePageTones;
  header?: WebsitePageHeader;
  sidebar?: WebsiteSidebarSelection;
  overview?: WebsiteOverviewSettings;
  passwordProtected?: true;
};

export type WebsitePageMetadata = Omit<WebsitePageContent, "blocks">;
export type WebsitePageGraphNode = { id: string; slug: string; draft: WebsitePageMetadata; published: WebsitePageMetadata | null };
export type WebsitePageNav = { id: string; parentId: string | null; label: string; path: string };

export function normalizeWebsitePageId(value: unknown): string | null {
  return typeof value === "string" && uuid.test(value) ? value.toLowerCase() : null;
}

export function isWebsitePageSlug(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 80 && slug.test(value);
}

export function websitePageLine(value: unknown, maxLength: number, required = false): string | null {
  if (typeof value !== "string") return null;
  const clean = value.trim();
  return (!required || clean.length > 0) && clean.length <= maxLength && !singleLineControls.test(clean) ? clean : null;
}

function plainText(value: unknown) {
  if (typeof value !== "string") return null;
  const clean = value.replace(/\r\n?/g, "\n").trim();
  return clean.length > 0 && clean.length <= 4000 && !multilineControls.test(clean) ? clean : null;
}

export { publicLink as normalizeWebsitePublicLink };

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function websitePageBlockLimit(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 12;
}

function liveBlock(value: Record<string, unknown>): WebsitePageLeafBlock | null {
  const label = websitePageLine(value.label, 120);
  const { limit } = value;
  if (label === null || !websitePageBlockLimit(limit)) return null;
  if (value.type === "calendar" && Object.keys(value).length === 6) {
    const calendarPageId = normalizeWebsitePageId(value.calendarPageId);
    const calendarId = normalizeWebsitePageId(value.calendarId);
    const topicKey = normalizeWebsiteCalendarTopicKey(value.topicKey);
    if (!calendarPageId || (value.calendarId !== null && !calendarId) || (value.topicKey !== null && !topicKey)) return null;
    return { type: "calendar", label, calendarPageId, limit, calendarId, topicKey };
  }
  if (value.type === "groups" && Object.keys(value).length === 7) {
    const directoryId = normalizeWebsitePageId(value.directoryId);
    const categoryId = normalizeWebsitePageId(value.categoryId);
    const targetGroupId = normalizeWebsitePageId(value.targetGroupId);
    const ageGroupId = normalizeWebsitePageId(value.ageGroupId);
    if (!directoryId || (value.categoryId !== null && !categoryId) || (value.targetGroupId !== null && !targetGroupId)
      || (value.ageGroupId !== null && !ageGroupId)) return null;
    return { type: "groups", label, directoryId, limit, categoryId, targetGroupId, ageGroupId };
  }
  if (value.type === "news" && Object.keys(value).length === 6) {
    const newsPageId = normalizeWebsitePageId(value.newsPageId);
    const groupId = normalizeWebsitePageId(value.groupId);
    const topicId = normalizeWebsitePageId(value.topicId);
    if (!newsPageId || (value.groupId !== null && !groupId) || (value.topicId !== null && !topicId)) return null;
    return { type: "news", label, newsPageId, limit, groupId, topicId };
  }
  return null;
}

export function websitePageImageIds(blocks: readonly WebsitePageBlock[]) {
  return [...new Set(flattenWebsitePageBlocks(blocks).flatMap(item => (item.type === "image" || item.type === "banner") ? [item.imageId]
    : item.type === "gallery" ? item.imageIds : []))];
}

export function websitePageAssetIds(blocks: readonly WebsitePageBlock[]) {
  return [...new Set(flattenWebsitePageBlocks(blocks).flatMap(item => item.type === "asset" ? [item.assetId] : []))];
}

function normalizeGalleryIds(value: unknown) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 12) return null;
  const ids = value.map(normalizeWebsitePageId);
  return ids.every(id => id !== null) && new Set(ids).size === ids.length ? ids : null;
}

function block(value: unknown): WebsitePageLeafBlock | null {
  if (!record(value)) return null;
  if (value.type === "button" || value.type === "teaser" || value.type === "slider") return normalizeWebsiteEditorialBlock(value);
  if (value.type === "formatted-text" && Object.keys(value).length === 2) {
    const text = normalizeWebsiteFormattedText(value.text);
    return text ? { type: "formatted-text", text } : null;
  }
  if (value.type === "text" && Object.keys(value).length === 2) {
    const text = plainText(value.text);
    return text ? { type: "text", text } : null;
  }
  if (value.type === "expandable" && Object.keys(value).length === 4) {
    const label = websitePageLine(value.label, 120, true);
    const text = plainText(value.text);
    return label && text && typeof value.open === "boolean" ? { type: "expandable", label, text, open: value.open } : null;
  }
  if (value.type === "calendar" || value.type === "groups" || value.type === "news") return liveBlock(value);
  if (value.type === "contact-form") return normalizeWebsiteContactFormBlock(value);
  if (value.type === "external-service" && Object.keys(value).length === 4) {
    const source = normalizeWebsiteExternalSource(value.provider, value.url);
    const label = websitePageLine(value.label, 120);
    return label !== null && source ? { type: "external-service", label, provider: source.provider, url: source.sourceUrl } : null;
  }
  if ((value.type === "audio" || value.type === "video") && Object.keys(value).length === 4) {
    const media = normalizeWebsiteMediaSource(value.url);
    const label = websitePageLine(value.label, 120);
    if (label === null || !media || media.mediaType !== value.type || media.provider !== value.provider) return null;
    return { type: value.type, label, provider: media.provider, url: media.sourceUrl };
  }
  if (value.type === "people") {
    const hasSetting = Object.hasOwn(value, "hideContact");
    const sectionId = normalizeWebsitePageId(value.sectionId);
    const label = websitePageLine(value.label, 120);
    if (!sectionId || label === null || Object.keys(value).length !== (hasSetting ? 4 : 3)
      || (hasSetting && typeof value.hideContact !== "boolean")) return null;
    return { type: "people", label, sectionId, ...(value.hideContact === true && { hideContact: true }) };
  }
  if (Object.keys(value).length !== 3) return null;
  const label = websitePageLine(value.label, 120, value.type === "link" || value.type === "page" || value.type === "native-link");
  if (value.type === "image") {
    const imageId = normalizeWebsitePageId(value.imageId);
    return imageId && label !== null ? { type: "image", label, imageId } : null;
  }
  if (value.type === "gallery") {
    const imageIds = normalizeGalleryIds(value.imageIds);
    return imageIds && label !== null ? { type: "gallery", label, imageIds } : null;
  }
  if (value.type === "asset") {
    const assetId = normalizeWebsitePageId(value.assetId);
    return assetId && label !== null ? { type: "asset", label, assetId } : null;
  }
  if (!label) return null;
  if (value.type === "link") {
    const href = publicLink(value.href);
    return href ? { type: "link", label, href } : null;
  }
  if (value.type === "page") {
    const pageId = normalizeWebsitePageId(value.pageId);
    return pageId ? { type: "page", label, pageId } : null;
  }
  if (value.type === "native-link") {
    const target = normalizeWebsiteNativeContentTarget(value.target);
    return target ? { type: "native-link", label, target } : null;
  }
  return null;
}

export function normalizeWebsiteSidebarEntries(value: unknown): WebsiteSidebarEntry[] | null {
  if (!Array.isArray(value) || value.length > 12) return null;
  const entries: WebsiteSidebarEntry[] = [];
  for (const item of value) {
    if (!record(item) || Object.keys(item).length !== 2 || (item.kind !== "element" && item.kind !== "group")) return null;
    const id = normalizeWebsitePageId(item.id);
    if (!id || entries.some(entry => entry.id === id && entry.kind === item.kind)) return null;
    entries.push({ kind: item.kind, id });
  }
  return entries;
}

export function normalizeWebsiteSidebarSelection(value: unknown): WebsiteSidebarSelection | null {
  if (!record(value) || Object.keys(value).length !== 2 || (value.mode !== "hidden" && value.mode !== "custom")) return null;
  const entries = normalizeWebsiteSidebarEntries(value.entries);
  if (!entries || (value.mode === "hidden" ? entries.length !== 0 : entries.length === 0)) return null;
  return { mode: value.mode, entries };
}

function normalizeSidebarBanner(value: Record<string, unknown>): WebsitePageLeafBlock | null {
  if (Object.keys(value).length !== 4) return null;
  const label = websitePageLine(value.label, 120);
  const imageId = normalizeWebsitePageId(value.imageId);
  const link = value.link === null ? null : normalizeWebsitePageHeaderLink(value.link);
  if (label === null || !imageId || (value.link !== null && (!link || !label))) return null;
  return { type: "banner", label, imageId, link };
}

export function normalizeWebsiteSidebarBlock(value: unknown): WebsitePageBlock | null {
  return normalizeWebsitePageBlockList([value], item => record(item) && item.type === "banner"
    ? normalizeSidebarBanner(item) : block(item), websitePageLine)?.[0] ?? null;
}

export function normalizePageSeo(value: unknown): WebsitePageSeo | null {
  if (!record(value)) return null;
  const mode = value.descriptionMode;
  const declaredMode = Object.hasOwn(value, "descriptionMode");
  if (Object.keys(value).length !== (declaredMode ? 4 : 3)
    || (declaredMode && mode !== "inherit" && mode !== "custom" && mode !== "disabled")) return null;
  const title = websitePageLine(value.title, 160);
  const description = websitePageLine(typeof value.description === "string" ? value.description.replace(/\s+/gu, " ") : value.description, 320);
  const imageId = normalizeWebsitePageId(value.imageId);
  if (title === null || description === null || (mode === "custom" && !description)
    || (value.imageId !== null && !imageId)) return null;
  return { title, description, imageId, ...((mode === "inherit" || mode === "custom" || mode === "disabled") && { descriptionMode: mode }) };
}

export function websitePageSearchDescription(seo: WebsitePageSeo | null | undefined, subtitle: string) {
  if (seo?.descriptionMode === "disabled") return "";
  return seo?.descriptionMode === "inherit" ? subtitle : seo?.description || subtitle;
}

export function websitePageContentImageIds(content: Pick<WebsitePageContent, "blocks" | "header" | "seo" | "overview">, includeContactImages = true) {
  const ids = new Set([...websitePageImageIds(content.blocks), ...websitePageHeaderImageIds(content.header)]);
  for (const item of flattenWebsitePageBlocks(content.blocks)) {
    if (includeContactImages && item.type === "contact-form" && item.imageId) ids.add(item.imageId);
    if (item.type === "teaser" || item.type === "slider") for (const id of websiteEditorialBlockImageIds(item)) ids.add(id);
  }
  if (content.seo?.imageId) ids.add(content.seo.imageId);
  if (content.overview?.placeholderImageId) ids.add(content.overview.placeholderImageId);
  return [...ids];
}

export function websitePageBlockNativeTargets(block: WebsitePageBlock): WebsiteNativeContentTarget[] {
  if (block.type === "native-link") return [block.target];
  if (block.type === "formatted-text") return websiteFormattedTextDestinations(block.text).flatMap(destination => destination.type === "native" ? [destination.target] : []);
  if (block.type === "banner") return block.link?.type === "native" ? [block.link.target] : [];
  return block.type === "button" || block.type === "teaser" || block.type === "slider" ? websiteEditorialBlockNativeTargets(block) : [];
}

export function websitePageBlockLinkIds(block: WebsitePageBlock) {
  if (block.type === "page") return [block.pageId];
  if (block.type === "formatted-text") return websiteFormattedTextDestinations(block.text).flatMap(destination => destination.type === "page" ? [destination.pageId] : []);
  if (block.type === "banner") return block.link?.type === "page" ? [block.link.pageId] : [];
  return block.type === "button" || block.type === "teaser" || block.type === "slider" ? websiteEditorialBlockPageIds(block) : [];
}

function normalizePageTones(value: unknown): WebsitePageTones | null {
  if (!record(value) || Object.keys(value).length !== 3) return null;
  const tone = (entry: unknown): entry is WebsitePageTone =>
    entry === "inherit" || entry === "canvas" || entry === "panel" || entry === "accent";
  const { header, content, footer } = value;
  return tone(header) && tone(content) && tone(footer) ? { header, content, footer } : null;
}

function normalizeOverviewFilters(value: unknown, kind: WebsiteOverviewKind): WebsiteOverviewFilters | null {
  if (!record(value)) return null;
  const axes = websiteOverviewAxes[kind];
  const filters: WebsiteOverviewFilters = {};
  for (const [rawAxis, values] of Object.entries(value)) {
    const axis = rawAxis as WebsiteOverviewAxis;
    if (!axes.includes(axis) || !Array.isArray(values) || values.length > websiteOverviewMaxSelections) return null;
    const ids = values.map(value => kind === "calendar" && axis === "topic"
      ? normalizeWebsiteCalendarTopicKey(value) : normalizeWebsitePageId(value));
    if (ids.some(id => id === null) || new Set(ids).size !== ids.length) return null;
    if (ids.length) filters[axis] = ids as string[];
  }
  return filters;
}

export function normalizeWebsiteOverviewSettings(value: unknown): WebsiteOverviewSettings | null {
  if (!record(value) || Object.keys(value).length !== 12
    || (value.kind !== "calendar" && value.kind !== "groups" && value.kind !== "news")
    || (value.presentation !== "cards" && value.presentation !== "list" && value.presentation !== "compact")
    || typeof value.showImages !== "boolean" || typeof value.showExcerpt !== "boolean"
    || !Object.keys(value).every(key => ["kind", "sourceId", "heading", "preselection", "visitorFilters", "presentation", "showImages",
      "showExcerpt", "placeholderImageId", "emptyText", "limit", "horizon"].includes(key))) return null;
  const kind = value.kind;
  const sourceId = normalizeWebsitePageId(value.sourceId);
  const heading = websitePageLine(value.heading, 160);
  const emptyText = websitePageLine(value.emptyText, 320);
  const preselection = normalizeOverviewFilters(value.preselection, kind);
  const visitorFilters = normalizeOverviewFilters(value.visitorFilters, kind);
  const placeholderImageId = normalizeWebsitePageId(value.placeholderImageId);
  if (!sourceId || heading === null || emptyText === null || !preselection || !visitorFilters
    || (value.placeholderImageId !== null && !placeholderImageId) || typeof value.limit !== "number"
    || !Number.isInteger(value.limit) || value.limit < 1 || value.limit > 100) return null;
  let horizon: WebsiteOverviewSettings["horizon"] = null;
  if (value.horizon !== null) {
    if (kind !== "calendar" || !record(value.horizon) || Object.keys(value.horizon).length !== 2
      || typeof value.horizon.unit !== "string" || !Object.hasOwn(websiteOverviewHorizonLimits, value.horizon.unit)
      || typeof value.horizon.amount !== "number" || !Number.isInteger(value.horizon.amount)) return null;
    const unit = value.horizon.unit as keyof typeof websiteOverviewHorizonLimits;
    if (value.horizon.amount < 1 || value.horizon.amount > websiteOverviewHorizonLimits[unit]) return null;
    horizon = { amount: value.horizon.amount, unit };
  }
  return { kind, sourceId, heading, preselection, visitorFilters, presentation: value.presentation,
    showImages: value.showImages, showExcerpt: value.showExcerpt, placeholderImageId, emptyText, limit: value.limit, horizon };
}

export function normalizeWebsiteStandardBlocks(value: unknown): WebsitePageBlock[] | null {
  return normalizeWebsitePageBlockList(value, block, websitePageLine);
}

export function normalizeWebsitePageContent(value: unknown): WebsitePageContent | null {
  if (!record(value)
    || (value.layout !== "standard" && value.layout !== "portal" && value.layout !== "overview") || typeof value.showInNavigation !== "boolean"
    || typeof value.sortOrder !== "number" || !Number.isInteger(value.sortOrder) || value.sortOrder < 0 || value.sortOrder > 10_000) return null;
  const title = websitePageLine(value.title, 160, true);
  const subtitle = websitePageLine(value.subtitle, 200);
  const parentId = normalizeWebsitePageId(value.parentId);
  const navigationLabel = websitePageLine(value.navigationLabel, 100);
  const seo = value.seo === undefined ? null : normalizePageSeo(value.seo);
  const tones = value.tones === undefined ? null : normalizePageTones(value.tones);
  const header = value.header == null ? null : normalizeWebsitePageHeader(value.header);
  const sidebar = value.sidebar == null ? null : normalizeWebsiteSidebarSelection(value.sidebar);
  const overview = value.overview == null ? null : normalizeWebsiteOverviewSettings(value.overview);
  if (!title || subtitle === null || (value.parentId !== null && !parentId) || navigationLabel === null
    || (value.seo !== undefined && !seo) || (value.tones !== undefined && !tones) || (value.header != null && !header) || (value.sidebar != null && (!sidebar || value.layout !== "standard"))
    || (value.layout === "overview" ? !overview : value.overview != null)
    || (value.passwordProtected !== undefined && (value.passwordProtected !== true || value.layout !== "standard"))) return null;
  const blocks = normalizeWebsiteStandardBlocks(value.blocks);
  if (!blocks) return null;
  return { title, subtitle, layout: value.layout, parentId, showInNavigation: value.showInNavigation,
    navigationLabel, sortOrder: value.sortOrder, blocks, ...(seo && (seo.title || seo.description || seo.imageId || seo.descriptionMode) && { seo }),
    ...(tones && Object.values(tones).some(tone => tone !== "inherit") && { tones }), ...(header && { header }), ...(sidebar && { sidebar }), ...(overview && { overview }), ...(value.passwordProtected === true && { passwordProtected: true as const }) };
}


/** Resolve only the elements reachable through currently visible ancestor containers. */
export function visibleWebsitePageBlocks(blocks: readonly WebsitePageBlock[], now: Date | number): WebsitePageBlock[] {
  const visible: WebsitePageBlock[] = [];
  for (const block of blocks) {
    if (!isWebsiteVisibilityOpen(block.visibility, now) || (block.type === "contact-form" && !isWebsiteContactFormBlockOpen(block, now))) continue;
    if (block.type === "disclosure" || block.type === "section") {
      const children = visibleWebsitePageBlocks(block.blocks, now);
      if (children.length) visible.push({ ...block, blocks: children });
    } else if (block.type === "tabs") {
      const tabs = block.tabs.flatMap(tab => {
        if (!isWebsiteVisibilityOpen(tab.visibility, now)) return [];
        const children = visibleWebsitePageBlocks(tab.blocks, now);
        return children.length ? [{ ...tab, blocks: children }] : [];
      });
      if (tabs.length) visible.push({ ...block, tabs });
    } else if (block.type === "teaser") {
      const cards = block.cards.filter(card => isWebsiteVisibilityOpen(card.visibility, now));
      if (cards.length) visible.push({ ...block, cards });
    } else if (block.type === "slider") {
      const slides = block.slides.filter(slide => isWebsiteVisibilityOpen(slide.visibility, now));
      if (slides.length) visible.push({ ...block, slides });
    } else {
      visible.push(block);
    }
  }
  return visible;
}

export function visibleWebsitePageContent(content: WebsitePageContent, now: Date | number): WebsitePageContent {
  const { header, ...page } = content;
  const slides = header?.slides.filter(slide => isWebsiteVisibilityOpen(slide.visibility, now));
  return { ...page, blocks: visibleWebsitePageBlocks(page.blocks, now),
    ...(header && slides?.length && { header: { ...header, slides } }) };
}

export function websitePageRevision(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= maxRevision;
}

export function pageMetadata({ blocks: _blocks, ...metadata }: WebsitePageContent): WebsitePageMetadata {
  return metadata;
}

/** Drafts and the visible copy have separate parent graphs. Validate the affected branch of each. */
export function isValidWebsitePageParent(
  graph: ReadonlyMap<string, WebsitePageGraphNode>, id: string, desiredParentId: string | null, variant: "draft" | "published",
) {
  let depth = 1;
  let parentId = desiredParentId;
  const visited = new Set([id]);
  while (parentId) {
    if (visited.has(parentId) || depth >= maxWebsitePageDepth) return false;
    visited.add(parentId);
    const parent = graph.get(parentId)?.[variant];
    if (!parent) return false;
    parentId = parent.parentId;
    depth += 1;
  }

  const children = new Map<string, string[]>();
  for (const node of graph.values()) {
    const parent = node[variant]?.parentId;
    if (!parent || node.id === id) continue;
    const siblings = children.get(parent) ?? [];
    siblings.push(node.id);
    children.set(parent, siblings);
  }
  const pending = [{ id, depth }];
  while (pending.length) {
    const node = pending.pop()!;
    if (node.depth > maxWebsitePageDepth) return false;
    for (const child of children.get(node.id) ?? []) pending.push({ id: child, depth: node.depth + 1 });
  }
  return true;
}
