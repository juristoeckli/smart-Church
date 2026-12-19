import type { PoolClient } from "pg";
import { isWebsitePageAccessGranted } from "./public-page-password.js";
import { parseWebsiteFormattedText, type WebsiteFormattedTextInline, type WebsiteFormattedTextParagraph, type WebsiteOverviewSettings, type WebsiteOverviewVisitorQuery, type WebsiteShareChannel } from "@smart-church/contracts";
import {
  isWebsitePageSlug, maxWebsitePageDepth, normalizeWebsitePageContent, normalizeWebsitePageId, visibleWebsitePageContent, websitePageAssetIds, websitePageContentImageIds, websitePageSearchDescription, websitePagesModuleId, websitePageBlockNativeTargets,
  type WebsitePageBlock, type WebsitePageContent, type WebsitePageLeafBlock, type WebsitePageGraphNode, type WebsitePageMetadata, type WebsitePageNav, type WebsitePageTones,
} from "./model.js";

import { readWebsitePagePeopleContent, type WebsitePagePeopleContent } from "./people-content.js";
import { readWebsitePageCalendarContent, type WebsitePageCalendarContent } from "./calendar-content.js";
import { readWebsitePageGroupsContent, type WebsitePageGroupsContent } from "./groups-content.js";
import { readWebsitePageNewsContent } from "./news-content.js";
import { readWebsitePageImageMetadata, type WebsitePageImageMetadata } from "./image-library.js";
import { readWebsitePageAssetMetadata, type WebsitePageAssetKind } from "./asset-library.js";
import { isWebsiteContactFormBlockOpen, type WebsiteContactFormBlock } from "./contact-form-block.js";
import { isWebsiteContactFormAccepting, readWebsiteContactForm, type WebsiteContactForm } from "./contact-forms.js";
import { websiteContactFormAction } from "./contact-submissions.js";
import type { PublicWebsiteEditorialBlock, PublicWebsiteEditorialCard } from "./editorial-presentation.js";
import { flattenWebsitePageBlocks, type WebsitePageBlockTree } from "./page-containers.js";
import type { WebsiteEditorialCard } from "./editorial-blocks.js";
import { websitePageAssetHref } from "./public-asset.js";
import { websitePageHeaderVideoIds, websitePageHeaderNativeTargets, type WebsitePageHeader, type WebsitePageHeaderLink } from "./header-slides.js";
import type { PublicWebsitePageHeader, PublicWebsitePageHeaderImage, PublicWebsitePageHeaderSlide } from "./page-header-presentation.js";
import { websitePageImageHref } from "./public-image.js";
import { readPublicWebsiteSiteIdentity, type WebsiteSiteIdentity } from "./site-identity.js";
import { readPublicWebsiteSiteAppearance, type WebsiteSiteAppearance } from "./site-appearance.js";
import { readPublicWebsiteSiteBranding, type PublicWebsiteSiteBranding } from "./site-branding.js";
import { defaultWebsiteSiteLayout, readPublicWebsiteSiteLayout, websiteLayoutNativeTargets, type WebsiteSiteLayout, type WebsiteSiteLayoutLink } from "./site-layout.js";
import { normalizeWebsiteMediaSource, type WebsiteMediaSource } from "./media-source.js";
import { normalizeWebsiteExternalSource, type WebsiteExternalSource } from "./external-source.js";
import { readWebsiteSidebarBlocks } from "./sidebar-library.js";
import { readWebsiteOverview, type WebsiteOverviewContent } from "./overview-source.js";
import { readWebsiteSiteSharing } from "./site-sharing.js";
import { readPublishedNativeContentReference, type WebsiteNativeDetail } from "./native-content-source.js";
import { websiteNativeContentHref, websiteNativeMediaQuery, type WebsiteNativeContentTarget } from "./native-content-path.js";
import { resolveWebsiteNativeLink } from "./native-content-links.js";
import { readWebsiteLosungenDay, type WebsiteLosungenDay } from "./website-losungen.js";
import { websiteDomainPagePath, websiteDomainPublicHref, websiteDomainStillScoped, type WebsiteDomainSession } from "./website-domain-routing.js";
type NewsContent = NonNullable<Awaited<ReturnType<typeof readWebsitePageNewsContent>>>;

type Db = Pick<PoolClient, "query">;
type PublishedNode = Pick<WebsitePageGraphNode, "id" | "slug" | "published">;
type PublicSettings = { departmentId: string; siteId: string; title: string; homePageId: string | null };
type PublicImage = WebsitePageImageMetadata & { href: string };
type PublicBlock = WebsitePageBlockTree<PublicLeafBlock>;
type PublicLeafBlock = Exclude<WebsitePageLeafBlock, { type: "formatted-text" | "page" | "native-link" | "people" | "calendar" | "groups" | "news" | "image" | "gallery" | "audio" | "video" | "asset" | "contact-form" | "button" | "teaser" | "slider" | "external-service" | "banner" }>
  | { type: "formatted-text"; paragraphs: WebsiteFormattedTextParagraph[] }
  | { type: "native-link"; label: string; href: string }
  | { type: "people"; title: string; cards: WebsitePagePeopleContent["cards"] }
  | { type: "calendar"; title: string; agendaHref: string; occurrences: WebsitePageCalendarContent["occurrences"] }
  | { type: "groups"; title: string; directoryHref: string; groups: WebsitePageGroupsContent["groups"] }
  | { type: "news"; title: string; newsHref: string; articles: NewsContent["articles"] }
  | { type: "images"; title: string; gallery: boolean; images: PublicImage[] }
  | { type: "banner"; title: string; image: PublicImage; href: string | null }
  | { type: "media"; title: string; source: WebsiteMediaSource }
  | { type: "external-service"; title: string; source: WebsiteExternalSource; devotional?: WebsiteLosungenDay }
  | { type: "asset"; title: string; href: string; kind: WebsitePageAssetKind }
  | PublicWebsiteEditorialBlock
  | { type: "contact-form"; title: string; description: string; layout: WebsiteContactFormBlock["layout"]; action: string; image: PublicImage | null };
export type ResolvedWebsiteSiteLink = { label: string; href: string; style: WebsiteSiteLayoutLink["style"] };
type PublicWebsiteSiteLayout = Omit<WebsiteSiteLayout, "headerActions" | "footerLinks">
  & { headerActions: ResolvedWebsiteSiteLink[]; footerLinks: ResolvedWebsiteSiteLink[] };

export type PublicWebsitePage = {
  siteId: string; siteTitle: string; homePath: string | null; identity: WebsiteSiteIdentity | null; appearance: WebsiteSiteAppearance | null;
  analytics: { departmentId: string; pageKey: string; title: string };
  domainOrigin?: string;
  branding: PublicWebsiteSiteBranding | null;
  siteLayout: PublicWebsiteSiteLayout;
  page: { id: string; path: string; title: string; subtitle: string; layout: WebsitePageMetadata["layout"]; blocks: PublicBlock[]; sidebar: PublicBlock[];
    seo: { title: string; description: string; image: PublicImage | null }; tones?: WebsitePageTones;
    header: (PublicWebsitePageHeader & Pick<WebsitePageHeader, "placement">) | null;
    overview: { settings: WebsiteOverviewSettings; result: WebsiteOverviewContent | null; filtered: boolean } | null;
    nativeDetail?: WebsiteNativeDetail; canonicalHref?: string; shareChannels?: WebsiteShareChannel[] };
  navigation: WebsitePageNav[];
};

export async function readWebsitePageGraph(client: Db, departmentId: string) {
  const { rows } = await client.query<WebsitePageGraphNode>(`
    SELECT id,slug,draft-'blocks' AS draft,
           CASE WHEN published_at<=statement_timestamp() THEN published-'blocks' END AS published
      FROM website_pages WHERE department_id=$1`, [departmentId]);
  return new Map(rows.map(row => [row.id, row]));
}

export function projectPublishedWebsitePageGraph(nodes: Iterable<PublishedNode>) {
  const children = new Map<string | null, PublishedNode[]>();
  for (const node of nodes) {
    if (!node.published || !isWebsitePageSlug(node.slug)) continue;
    const parent = node.published.parentId;
    const siblings = children.get(parent) ?? [];
    siblings.push(node);
    children.set(parent, siblings);
  }
  const compare = (left: PublishedNode, right: PublishedNode) =>
    left.published!.sortOrder - right.published!.sortOrder || left.slug.localeCompare(right.slug) || left.id.localeCompare(right.id);
  for (const siblings of children.values()) siblings.sort(compare);

  const paths = new Map<string, { path: string }>();
  const pageIds = new Map<string, string>();
  const navigation: WebsitePageNav[] = [];
  const roots = children.get(null) ?? [];
  function visit(node: PublishedNode, path: string, depth: number, navParent: string | null) {
    const content = node.published;
    if (depth > maxWebsitePageDepth || paths.has(node.id) || !content) return;
    const current = path + "/" + node.slug;
    paths.set(node.id, { path: current });
    pageIds.set(current, node.id);
    const nav = content.showInNavigation;
    if (nav) {
      navigation.push({ id: node.id, parentId: navParent, label: content.navigationLabel || content.title, path: current });
    }
    for (const child of children.get(node.id) ?? []) visit(child, current, depth + 1, nav ? node.id : navParent);
  }
  for (const node of roots) visit(node, "", 1, null);
  return { paths, pageIds, navigation,
    defaultHomePageId: roots.find(node => node.published!.showInNavigation)?.id ?? roots[0]?.id ?? null };
}

// Use the same published paths and automatic root fallback for visitor pages and the Home checklist.
export async function readWebsitePublication(client: Db, departmentId: string, homePageId: string | null) {
  const { rows } = await client.query<PublishedNode>(`
    SELECT id,slug,published-'blocks' AS published FROM website_pages
     WHERE department_id=$1 AND published IS NOT NULL AND published_at<=transaction_timestamp()`, [departmentId]);
  const graph = projectPublishedWebsitePageGraph(rows);
  const home = homePageId && graph.paths.has(homePageId) ? homePageId : graph.defaultHomePageId;
  return { graph, home };
}

export type LockedWebsitePage = { locked: true; siteId: string; pageId: string };

/** The caller owns a single repeatable read transaction across this projection and response. */
export async function readPublishedWebsitePage(
  client: PoolClient, requestedSiteId: string, segments: readonly string[], requested: WebsiteOverviewVisitorQuery = {}, cookieHeader?: string, domain?: WebsiteDomainSession,
): Promise<PublicWebsitePage | LockedWebsitePage | null> {
  const requestedSite = normalizeWebsitePageId(requestedSiteId);
  if (!requestedSite || segments.length > maxWebsitePageDepth || !segments.every(isWebsitePageSlug)) return null;
  const { rows: [site] } = await client.query<PublicSettings>(`
    SELECT settings.department_id AS "departmentId",settings.site_id AS "siteId",settings.title,settings.home_page_id AS "homePageId"
      FROM website_page_settings settings JOIN departments site ON site.id=settings.department_id
     WHERE settings.site_id=$1 AND settings.enabled AND $2=ANY(site.enabled_modules)`, [requestedSite, websitePagesModuleId]);
  if (!site || !await websiteDomainStillScoped(client, domain, site.departmentId, site.siteId)) return null;
  const { siteId } = site;

  const { graph, home } = await readWebsitePublication(client, site.departmentId, site.homePageId);
  const candidateId = segments.length ? graph.pageIds.get("/" + segments.join("/")) : home;
  const path = candidateId ? graph.paths.get(candidateId)?.path : null;
  if (!candidateId || !path) return null;
  const id: string = candidateId;

  const { rows: [page] } = await client.query<{ published: unknown; now: Date }>(`
    SELECT published,transaction_timestamp() AS now FROM website_pages
     WHERE department_id=$1 AND id=$2 AND published IS NOT NULL AND published_at<=transaction_timestamp()`, [site.departmentId, id]);
  const authored = normalizeWebsitePageContent(page?.published);
  if (!page || !authored) return null;
  if (!await isWebsitePageAccessGranted(client, site.departmentId, siteId, id, authored, cookieHeader, page.now)) {
    return { locked: true, siteId, pageId: id };
  }
  const content = visibleWebsitePageContent(authored, page.now);
  return projectPublicWebsiteContent(client, site, graph, home, id, path, content, page.now, requested, undefined, domain);
}

export async function readPublishedNativeWebsitePage(client: PoolClient, siteId: string, target: WebsiteNativeContentTarget, language: "en" | "de" | "fr" | "it", domain?: WebsiteDomainSession) {
  const reference = await readPublishedNativeContentReference(client, siteId, target, language);
  if (!reference || !await websiteDomainStillScoped(client, domain, reference.departmentId, siteId)) return null;
  const { rows: [site] } = await client.query<PublicSettings>(`
    SELECT department_id AS "departmentId",site_id AS "siteId",title,home_page_id AS "homePageId"
      FROM website_page_settings WHERE department_id=$1 AND site_id=$2 AND enabled`, [reference.departmentId, siteId]);
  if (!site) return null;
  const { graph, home } = await readWebsitePublication(client, site.departmentId, site.homePageId);
  return projectPublicWebsiteContent(client, site, graph, home, target.id, "", reference.content, reference.now, {},
    { target, detail: reference.nativeDetail, slug: reference.slug }, domain);
}

async function projectPublicWebsiteContent(client: PoolClient, site: PublicSettings, graph: ReturnType<typeof projectPublishedWebsitePageGraph>,
  home: string | null, id: string, path: string, content: WebsitePageContent, now: Date,
  requested: WebsiteOverviewVisitorQuery, native?: { target: WebsiteNativeContentTarget; detail: WebsiteNativeDetail; slug: string | null }, domain?: WebsiteDomainSession): Promise<PublicWebsitePage> {
  const { siteId } = site;
  const publicHref = (href: string) => domain ? websiteDomainPublicHref(href, siteId) : href;
  const optionalHref = (href: string | null) => href === null ? null : publicHref(href);
  const pagePath = (path: string) => domain ? websiteDomainPagePath(path) : path;
  const calendarLinks = (occurrences: WebsitePageCalendarContent["occurrences"]) => occurrences.map(event => ({ ...event,
    detailHref: optionalHref(event.detailHref), groupHref: optionalHref(event.groupHref), eventHref: optionalHref(event.eventHref) }));
  const groupLinks = (groups: WebsitePageGroupsContent["groups"]) => groups.map(group => ({ ...group,
    detailHref: publicHref(group.detailHref), signupHref: optionalHref(group.signupHref), contactHref: optionalHref(group.contactHref) }));
  const newsLinks = (articles: NewsContent["articles"]) => articles.map(article => ({ ...article, href: optionalHref(article.href) }));
  const suffix = native ? websiteNativeMediaQuery(native.target) : "";
  const imageHref = (mediaId: string) => websitePageImageHref(siteId, id, mediaId) + suffix;
  const assetHref = (mediaId: string) => websitePageAssetHref(siteId, id, mediaId) + suffix;
  const formAction = (formId: string) => websiteContactFormAction(siteId, id, formId) + suffix;
  const peopleSections = new Map<string, WebsitePagePeopleContent | null>();
  const calendarSources = new Map<string, WebsitePageCalendarContent | null>();
  const groupSources = new Map<string, WebsitePageGroupsContent | null>();
  const newsSources = new Map<string, NewsContent | null>();
  const forms = new Map<string, WebsiteContactForm | undefined>();
  const sidebarBlocks = await readWebsiteSidebarBlocks(client, site.departmentId, content, now);
  const combinedContent = { ...content, blocks: [...content.blocks, ...sidebarBlocks] };
  const devotional = flattenWebsitePageBlocks(combinedContent.blocks).some(block => block.type === "external-service" && block.provider === "losungen")
    ? await readWebsiteLosungenDay(client, site.departmentId, now) : null;
  const layout = await readPublicWebsiteSiteLayout(client, site.departmentId) ?? defaultWebsiteSiteLayout;
  const nativeTargets = [...flattenWebsitePageBlocks(combinedContent.blocks).flatMap(websitePageBlockNativeTargets),
    ...websitePageHeaderNativeTargets(content.header), ...websiteLayoutNativeTargets(layout)];
  const nativeDestinations = new Map<string, string | null>();
  const nativeKey = (target: WebsiteNativeContentTarget) => JSON.stringify([target.sourceId, target.kind, target.id, target.occurrence]);
  for (const target of nativeTargets) {
    const key = nativeKey(target);
    if (!nativeDestinations.has(key)) nativeDestinations.set(key, await resolveWebsiteNativeLink(client, site.departmentId, siteId, target));
  }
  const nativeHref = (target: WebsiteNativeContentTarget) => optionalHref(nativeDestinations.get(nativeKey(target)) ?? null);
  const media = await readWebsitePageImageMetadata(client, site.departmentId, websitePageContentImageIds(combinedContent));
  const assets = await readWebsitePageAssetMetadata(client, site.departmentId,
    [...websitePageAssetIds(combinedContent.blocks), ...websitePageHeaderVideoIds(content.header)]);
  const resolveImage = (idValue: string | null) => {
    const image = idValue ? media.get(idValue) : null;
    return image && idValue ? { src: imageHref(idValue),
      focalX: image.focalX, focalY: image.focalY, credit: image.credit } satisfies PublicWebsitePageHeaderImage : null;
  };
  const resolveVideo = (idValue: string | null) => idValue && assets.get(idValue)?.kind === "video"
    ? assetHref(idValue) : null;
  function resolveEditorialHref(link: WebsitePageHeaderLink) {
    if (link.type === "external") return link.href;
    if (link.type === "native") return nativeHref(link.target);
    const destination = graph.paths.get(link.pageId);
    return destination ? publicHref("/api/public/website-pages/" + siteId + destination.path) : null;
  }
  function projectFormattedInline(nodes: WebsiteFormattedTextInline[]): WebsiteFormattedTextInline[] {
    return nodes.map(node => {
      if (node.type === "text") return node;
      const children = projectFormattedInline(node.children);
      if (node.type === "managed-link") return { type: "link", href: resolveEditorialHref(node.destination), children };
      return { ...node, children };
    });
  }
  function projectFormattedText(text: string): WebsiteFormattedTextParagraph[] {
    return parseWebsiteFormattedText(text).map(paragraph => paragraph.type === "list"
      ? { ...paragraph, items: paragraph.items.map(projectFormattedInline) }
      : { ...paragraph, lines: paragraph.lines.map(projectFormattedInline) });
  }
  function projectEditorialCard(card: WebsiteEditorialCard): PublicWebsiteEditorialCard {
    const image = card.imageId ? media.get(card.imageId) : null;
    const imageLink = resolveImage(card.imageId);
    const href = card.action ? resolveEditorialHref(card.action.link) : null;
    return { title: card.title, text: card.text,
      image: image && imageLink ? { ...imageLink, alt: image.altText, credit: image.credit } : null,
      action: card.action && href ? { label: card.action.label, href } : null };
  }
  const slides = content.header?.slides.flatMap((slide): PublicWebsitePageHeaderSlide[] => {
    const href = slide.link ? resolveEditorialHref(slide.link) : null;
    const { label } = slide;
    if (slide.type === "image") {
      const primary = resolveImage(slide.imageId);
      const mobileImage = resolveImage(slide.mobileImageId);
      const image = primary ?? mobileImage;
      const libraryAlt = media.get(slide.imageId)?.altText ?? (slide.mobileImageId ? media.get(slide.mobileImageId)?.altText : "");
      return image ? [{ type: "image", image, mobileImage: primary ? mobileImage : null, alt: slide.alt || libraryAlt || "", label, href }] : [];
    }
    const primary = resolveVideo(slide.assetId);
    const mobile = resolveVideo(slide.mobileAssetId);
    const poster = resolveImage(slide.posterImageId);
    const mobilePoster = resolveImage(slide.mobilePosterImageId);
    const posterAlt = (slide.posterImageId ? media.get(slide.posterImageId)?.altText : "")
      || (slide.mobilePosterImageId ? media.get(slide.mobilePosterImageId)?.altText : "");
    const alt = slide.alt || posterAlt || "";
    const src = primary ?? mobile;
    if (src) return [{ type: "video", src, mobileSrc: primary ? mobile : null, poster, mobilePoster, alt, label, href }];
    const image = poster ?? mobilePoster;
    return image ? [{ type: "image", image, mobileImage: poster ? mobilePoster : null, alt, label, href }] : [];
  });
  const header = content.header && slides?.length ? { placement: content.header.placement, width: content.header.width,
    height: content.header.height, autoplaySeconds: content.header.autoplaySeconds, slides } : null;
  const seoAssetId = content.seo?.imageId;
  const seoAsset = seoAssetId ? media.get(seoAssetId) : null;
  const seo = { title: content.seo?.title || content.title, description: websitePageSearchDescription(content.seo, content.subtitle),
    image: seoAsset && seoAssetId ? { ...seoAsset, href: imageHref(seoAssetId) } : null };
  async function project(sourceBlocks: WebsitePageBlock[]): Promise<PublicBlock[]> {
    const blocks: PublicBlock[] = [];
    for (const item of sourceBlocks) {
      if (item.type === "disclosure" || item.type === "section") {
        const children = await project(item.blocks);
        if (children.length) blocks.push({ ...item, blocks: children });
        continue;
      }
      if (item.type === "tabs") {
        const tabs: { label: string; blocks: PublicBlock[] }[] = [];
        for (const tab of item.tabs) {
          const children = await project(tab.blocks);
          if (children.length) tabs.push({ label: tab.label, blocks: children });
        }
        if (tabs.length) blocks.push({ ...item, tabs });
        continue;
      }
      if (item.type === "people") {
        if (!peopleSections.has(item.sectionId)) {
          peopleSections.set(item.sectionId, await readWebsitePagePeopleContent(client, site.departmentId, item.sectionId));
        }
        const people = peopleSections.get(item.sectionId);
        if (people?.cards.length) blocks.push({ type: "people", title: item.label || people.title,
          cards: item.hideContact ? people.cards.map(card => ({ ...card, contactHref: null })) : people.cards });
      } else if (item.type === "calendar") {
        const { label, calendarPageId, ...options } = item;
        const key = JSON.stringify([calendarPageId, options.calendarId, options.topicKey, options.limit]);
        if (!calendarSources.has(key)) {
          calendarSources.set(key, await readWebsitePageCalendarContent(client, site.departmentId, calendarPageId, options));
        }
        const source = calendarSources.get(key);
        if (source) blocks.push({ type: "calendar", title: label || source.title, agendaHref: source.agendaHref, occurrences: calendarLinks(source.occurrences) });
      } else if (item.type === "groups") {
        const { label, directoryId, ...options } = item;
        const key = JSON.stringify([directoryId, options.categoryId, options.targetGroupId, options.ageGroupId, options.limit]);
        if (!groupSources.has(key)) {
          groupSources.set(key, await readWebsitePageGroupsContent(client, site.departmentId, directoryId, options));
        }
        const source = groupSources.get(key);
        if (source) blocks.push({ type: "groups", title: label || source.title, directoryHref: source.directoryHref, groups: groupLinks(source.groups) });
      } else if (item.type === "news") {
        const { label, newsPageId, ...options } = item;
        const key = JSON.stringify([newsPageId, options.groupId, options.topicId, options.limit]);
        if (!newsSources.has(key)) {
          newsSources.set(key, await readWebsitePageNewsContent(client, site.departmentId, newsPageId, options));
        }
        const source = newsSources.get(key);
        if (source) blocks.push({ type: "news", title: label || source.title, newsHref: source.newsHref, articles: newsLinks(source.articles) });
      } else if (item.type === "banner") {
        const image = media.get(item.imageId);
        if (image) blocks.push({ type: "banner", title: item.label, image: { ...image, href: imageHref(item.imageId) },
          href: item.link ? resolveEditorialHref(item.link) : null });
      } else if (item.type === "image" || item.type === "gallery") {
        const images = (item.type === "image" ? [item.imageId] : item.imageIds).flatMap(imageId => {
          const entry = media.get(imageId);
          return entry ? [{ ...entry, href: imageHref(imageId) }] : [];
        });
        if (images.length) blocks.push({ type: "images", title: item.label, gallery: item.type === "gallery", images });
      } else if (item.type === "button") {
        const href = resolveEditorialHref(item.link);
        if (href) blocks.push({ type: "button", label: item.label, href, style: item.style });
      } else if (item.type === "teaser") {
        blocks.push({ ...item, cards: item.cards.map(projectEditorialCard) });
      } else if (item.type === "slider") {
        const slides = item.slides.map(projectEditorialCard);
        if (slides.some(slide => slide.title || slide.text || slide.image)) blocks.push({ ...item, slides });
      } else if (item.type === "contact-form") {
        if (!isWebsiteContactFormBlockOpen(item, now)) continue;
        if (!forms.has(item.formId)) forms.set(item.formId, await readWebsiteContactForm(client, site.departmentId, item.formId));
        const form = forms.get(item.formId);
        if (!form || !isWebsiteContactFormAccepting(form)) continue;
        const image = item.imageId ? media.get(item.imageId) : null;
        blocks.push({ type: "contact-form", title: item.label || form.title, description: item.description, layout: item.layout,
          action: formAction(form.id), image: image && item.imageId
            ? { ...image, href: imageHref(item.imageId) } : null });
      } else if (item.type === "asset") {
        const asset = assets.get(item.assetId);
        if (asset) blocks.push({ type: "asset", title: item.label || asset.title,
          href: assetHref(item.assetId), kind: asset.kind });
      } else if (item.type === "external-service") {
        const source = normalizeWebsiteExternalSource(item.provider, item.url);
        if (source) blocks.push({ type: "external-service", title: item.label, source,
          ...(item.provider === "losungen" && devotional ? { devotional } : {}) });
      } else if (item.type === "audio" || item.type === "video") {
        const source = normalizeWebsiteMediaSource(item.url);
        if (source) blocks.push({ type: "media", title: item.label, source });
      } else if (item.type === "formatted-text") {
        blocks.push({ type: "formatted-text", paragraphs: projectFormattedText(item.text) });
      } else if (item.type === "native-link") {
        const href = nativeHref(item.target);
        if (href) blocks.push({ type: "native-link", label: item.label, href });
      } else if (item.type !== "page") blocks.push(item);
      else {
        const href = graph.paths.get(item.pageId)?.path;
        if (href) blocks.push({ type: "link", label: item.label, href: pagePath(href) });
      }
    }
    return blocks;
  }
  const blocks = await project(content.blocks);
  const sidebar = await project(sidebarBlocks);
  const overviewSource = content.overview ? await readWebsiteOverview(client, site.departmentId, content.overview, requested) : null;
  const overviewResult = overviewSource?.kind === "calendar" ? { ...overviewSource, content: { ...overviewSource.content, occurrences: calendarLinks(overviewSource.content.occurrences) } }
    : overviewSource?.kind === "groups" ? { ...overviewSource, content: { ...overviewSource.content, groups: groupLinks(overviewSource.content.groups) } }
    : overviewSource?.kind === "news" ? { ...overviewSource, content: { ...overviewSource.content, articles: newsLinks(overviewSource.content.articles) } } : null;
  const overview = content.overview ? { settings: content.overview, result: overviewResult, filtered: Object.keys(requested).length > 0 } : null;
  const identity = await readPublicWebsiteSiteIdentity(client, site.departmentId);
  const appearance = await readPublicWebsiteSiteAppearance(client, site.departmentId);
  const branding = await readPublicWebsiteSiteBranding(client, site.departmentId);
  const resolveLinks = (links: WebsiteSiteLayoutLink[]): ResolvedWebsiteSiteLink[] => links.flatMap(link => {
    const path = link.kind === "page" ? graph.paths.get(link.pageId)?.path : null;
    const href = link.kind === "external" ? link.href : link.kind === "native" ? nativeHref(link.target) : path ? publicHref("/api/public/website-pages/" + siteId + path) : null;
    return href ? [{ label: link.label, href, style: link.style }] : [];
  });
  const siteLayout = { ...layout, headerActions: resolveLinks(layout.headerActions), footerLinks: resolveLinks(layout.footerLinks) };
  const shareChannels = native ? (await readWebsiteSiteSharing(client, site.departmentId)).channels : [];
  const analytics = { departmentId: site.departmentId,
    pageKey: native ? [native.target.kind, id, native.target.occurrence].filter(Boolean).join(":") : "page:" + id,
    title: native?.target.occurrence ? content.title + " · " + native.target.occurrence.replace("T", " ") : content.title };
  return { siteId: site.siteId, siteTitle: site.title, homePath: home && graph.paths.has(home) ? pagePath(graph.paths.get(home)!.path) : null, identity, appearance, branding, siteLayout, analytics,
    ...(domain && { domainOrigin: domain.origin }),
    page: { id, path: pagePath(path), title: content.title, subtitle: content.subtitle, layout: content.layout, blocks, sidebar, seo, tones: content.tones, header, overview,
      ...(native && { nativeDetail: { ...native.detail, links: native.detail.links.map(link => ({ ...link, href: publicHref(link.href) })) }, shareChannels, canonicalHref: publicHref(websiteNativeContentHref(siteId, native.target.sourceId, native.target.kind, native.target.id, native.target.occurrence, native.slug)) }) },
    navigation: domain ? graph.navigation.map(link => ({ ...link, path: pagePath(link.path) })) : graph.navigation };
}
