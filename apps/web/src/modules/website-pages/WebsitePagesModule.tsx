import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { websiteAppearanceColorKeys, websiteAppearanceColors, websiteAppearancePalettes, type WebsiteSiteAppearance as SiteAppearance, type WebsiteExternalBlock, type WebsiteSidebarSelection, type WebsiteVisibility, isWebsiteVisibilityOpen, type WebsiteOverviewSettings, normalizeWebsiteFormattedText, type WebsiteFormattedTextBlock, normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget } from "@smart-church/contracts";
import { NativeDestination } from "./NativeDestination";
import { translateModuleText, type ModuleContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import { WebsitePageImageLibrary } from "./WebsitePageImageLibrary";
import { WebsitePageAssetLibrary } from "./WebsitePageAssetLibrary";
import { WebsiteContactFormLibrary, type WebsiteContactForm } from "./WebsiteContactFormLibrary";
import { WebsiteContactFormInbox } from "./WebsiteContactFormInbox";
import { WebsiteContactFormBlockFields, WebsiteContactFormBlockPreview, emptyWebsiteContactFormBlock,
  websiteContactFormBlockReady, type WebsiteContactFormBlock } from "./WebsiteContactFormBlock";
import { WebsitePageAssetBlockFields, WebsitePageAssetBlockPreview, type WebsitePageAssetBlock } from "./WebsitePageAssetBlock";
import { WebsiteSiteIdentity } from "./WebsiteSiteIdentity";
import { WebsiteDomainSettings } from "./WebsiteDomainSettings";
import { WebsiteSiteAppearance } from "./WebsiteSiteAppearance";
import { WebsiteSiteBranding } from "./WebsiteSiteBranding";
import { WebsiteSiteLayout } from "./WebsiteSiteLayout";
import { WebsiteSiteSharing } from "./WebsiteSiteSharing";
import { WebsiteAnalytics } from "./WebsiteAnalytics";
import { WebsiteAuditLog } from "./WebsiteAuditLog";
import { WebsiteLosungen, WebsiteLosungenPreview, emptyWebsiteLosungenBlock } from "./WebsiteLosungen";
import { WebsitePageToneFields, defaultWebsitePageTones, type WebsitePageTones } from "./WebsitePageToneFields";
import { WebsitePageHeaderFields, WebsitePageHeaderPreview, websitePageHeaderDraftComplete, type WebsitePageHeader } from "./WebsitePageHeaderFields";
import { WebsitePageRedirects } from "./WebsitePageRedirects";
import { WebsitePageSeoFields, defaultWebsitePageSeo, type WebsitePageSeo } from "./WebsitePageSeoFields";
import { WebsitePageSeoReport } from "./WebsitePageSeoReport";
import { WebsiteMediaBlockFields, WebsiteMediaBlockPreview, type WebsiteMediaBlock } from "./WebsiteMediaBlock";
import { emptyWebsiteExternalBlock, WebsiteExternalServiceFields, WebsiteExternalServicePreview } from "./WebsiteExternalServiceBlock";
import { WebsiteEditorialBlockFields, WebsiteEditorialBlockPreview, emptyWebsiteButtonBlock, emptyWebsiteTeaserBlock,
  emptyWebsiteSliderBlock, websiteEditorialBlockReady, PageDestination, type WebsiteEditorialBlock } from "./WebsiteEditorialBlocks";
import { WebsiteExpandableBlockFields, WebsiteExpandableBlockPreview, type WebsiteExpandableBlock } from "./WebsiteExpandableBlock";
import { WebsitePageImageBlockFields, WebsitePageImageBlockPreview, type GalleryBlock, type ImageBlock } from "./WebsitePageImageBlocks";
import {
  emptyWebsiteDisclosureBlock, emptyWebsiteSectionBlock, emptyWebsiteTabsBlock, maxWebsiteContainerDepth,
  WebsitePageContainerFields, WebsitePageContainerPreview, websitePageContainerFieldsReady,
  type WebsitePageContainerPath, type WebsitePageDisclosureBlock, type WebsitePageSectionBlock, type WebsitePageTabsBlock,
} from "./WebsitePageContainers";
import { WebsiteSidebarLibrary, WebsitePageSidebarFields, resolveSidebarPreview, type SidebarLibraryData } from "./WebsiteSidebarLibrary";
import { WebsiteNativeContentPresentation } from "./WebsiteNativeContentPresentation";
import { WebsiteVisibilityFields, websiteVisibilityReady, useWebsitePreviewClock } from "./WebsiteVisibilityFields";
import { WebsiteOverviewFields, WebsiteOverviewPreview, websiteOverviewDraftComplete, newWebsiteOverview, type OverviewSources } from "./WebsiteOverviewFields";
import { WebsiteFormattedTextFields, WebsiteFormattedTextPreview } from "./WebsiteFormattedTextBlock";
import "./website-pages.css";

type CalendarBlock = { type: "calendar"; label: string; calendarPageId: string; limit: number; calendarId: string | null; topicKey: string | null };
type GroupsBlock = { type: "groups"; label: string; directoryId: string; limit: number; categoryId: string | null; targetGroupId: string | null; ageGroupId: string | null };
type NewsBlock = { type: "news"; label: string; newsPageId: string; limit: number; groupId: string | null; topicId: string | null };
type LiveBlock = CalendarBlock | GroupsBlock | NewsBlock;
type BannerBlock = { type: "banner"; label: string; imageId: string; link: { type: "page"; pageId: string } | { type: "external"; href: string } | { type: "native"; target: WebsiteNativeContentTarget | null } | null };
type Block = (WebsitePageDisclosureBlock<Block> | WebsitePageSectionBlock<Block> | WebsitePageTabsBlock<Block>
  | { type: "text"; text: string } | WebsiteFormattedTextBlock | { type: "link"; label: string; href: string }
  | { type: "page"; label: string; pageId: string } | { type: "native-link"; label: string; target: WebsiteNativeContentTarget | null }
  | { type: "people"; label: string; sectionId: string; hideContact?: boolean } | LiveBlock | ImageBlock | GalleryBlock | WebsiteMediaBlock | WebsiteExpandableBlock | WebsitePageAssetBlock | WebsiteContactFormBlock | WebsiteEditorialBlock | WebsiteExternalBlock | BannerBlock) & { visibility?: WebsiteVisibility };
type SectionChoice = { id: string; title: string };
type FacetChoice = { id: string; name: string };
type ContentSources = OverviewSources;
type Content = {
  title: string; subtitle: string; layout: "standard" | "portal" | "overview"; parentId: string | null;
  showInNavigation: boolean; navigationLabel: string; sortOrder: number; blocks: Block[]; seo?: WebsitePageSeo; tones?: WebsitePageTones;
  header?: WebsitePageHeader | null; sidebar?: WebsiteSidebarSelection; overview?: WebsiteOverviewSettings; passwordProtected?: true;
};
type Page = { id: string; slug: string; revision: number; draft: Content; published: Content | null;
  publishedAt: string | null; publishedPath: string | null };
type Summary = Omit<Page, "draft" | "published"> & { draft: Omit<Content, "blocks">; published: Omit<Content, "blocks"> | null };
type Site = { siteId: string | null; title: string; enabled: boolean; homePageId: string | null; revision: number };
type List = { pages: Summary[]; nextOffset: number | null };
type Mutation = { method: "PUT" | "POST" | "DELETE"; body: object };
type Editor = { page: Page | null; slug: string; content: Content; password?: string | null };
type Context = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
const translation = translationsForModule("website-pages");
const base = "/api/modules/website-pages";
const publicBase = "/api/public/website-pages/";
const initialContent: Content = {
  title: "", subtitle: "", layout: "standard", parentId: null, showInNavigation: true, navigationLabel: "", sortOrder: 0, blocks: [],
};
const newEditor: Editor = { page: null, slug: "", content: initialContent };
const emptyText: Block = { type: "text", text: "" };
const emptyFormattedText: WebsiteFormattedTextBlock = { type: "formatted-text", text: "" };
const emptyLink: Block = { type: "link", label: "", href: "" };
const emptyPage: Block = { type: "page", label: "", pageId: "" };
const emptyNative: Block = { type: "native-link", label: "", target: null };
const emptyPeople: Block = { type: "people", label: "", sectionId: "" };
const emptyCalendar: CalendarBlock = { type: "calendar", label: "", calendarPageId: "", limit: 6, calendarId: null, topicKey: null };
const emptyGroups: GroupsBlock = { type: "groups", label: "", directoryId: "", limit: 6, categoryId: null, targetGroupId: null, ageGroupId: null };
const emptyNews: NewsBlock = { type: "news", label: "", newsPageId: "", limit: 6, groupId: null, topicId: null };
const emptyAsset: WebsitePageAssetBlock = { type: "asset", label: "", assetId: "" };
const emptyImage: ImageBlock = { type: "image", label: "", imageId: "" };
const emptyBanner: BannerBlock = { type: "banner", label: "", imageId: "", link: null };
const emptyGallery: GalleryBlock = { type: "gallery", label: "", imageIds: [] };
const emptyAudio: WebsiteMediaBlock = { type: "audio", label: "", provider: "spotify", url: "" };
const emptyVideo: WebsiteMediaBlock = { type: "video", label: "", provider: "youtube", url: "" };
const emptyExpandable: WebsiteExpandableBlock = { type: "expandable", label: "", text: "", open: false };
const emptySources: ContentSources = { calendars: [], groups: [], news: [] };

async function call<Result>(scope: Context, path: string, signal: AbortSignal, mutation?: Mutation) {
  const result = await fetch(base + path, {
    signal, cache: "no-store",
    headers: { "x-department-id": scope.departmentId,
      ...(mutation && { "content-type": "application/json", "x-csrf-token": scope.csrfToken }) },
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }),
  });
  if (result.status === 204) return undefined as Result;
  const data = await result.json().catch(() => null) as (Result & { error?: unknown }) | null;
  if (!result.ok) {
    const message = data?.error;
    throw new Error(result.status < 500 && typeof message === "string" && message.length <= 180
      ? message : "Could not update Website Pages.");
  }
  return data as Result;
}

function freezeLink(href: string) {
  try {
    const url = new URL(href);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

function LiveBlockSelect({ label, current, choices, emptyLabel, onChange, t }: {
  label: string; current: string | null; choices: Array<{ value: string; name: string }>;
  emptyLabel: string; onChange: (value: string) => void; t: Translate;
}) {
  return <label>{t(label)}
    <select value={current ?? ""} onChange={event => onChange(event.target.value)}>
      <option value="">{t(emptyLabel)}</option>
      {current && !choices.some(choice => choice.value === current) && <option value={current}>{t("Unavailable selection")}</option>}
      {choices.map(choice => <option key={choice.value} value={choice.value} data-no-translate>{choice.name}</option>)}
    </select>
  </label>;
}

function facetChoices(choices: FacetChoice[] = []) {
  return choices.map(choice => ({ value: choice.id, name: choice.name }));
}

function LiveBlockFields({ block, sources, onChange, t }: { block: LiveBlock; sources: ContentSources; onChange: (block: LiveBlock) => void; t: Translate }) {
  const calendar = block.type === "calendar" ? sources.calendars.find(choice => choice.id === block.calendarPageId) : null;
  const groups = block.type === "groups" ? sources.groups.find(choice => choice.id === block.directoryId) : null;
  const news = block.type === "news" ? sources.news.find(choice => choice.id === block.newsPageId) : null;
  return <>
    {block.type === "calendar"
      ? <LiveBlockSelect label="Published Website Calendar" current={block.calendarPageId} emptyLabel="Choose a Website Calendar"
        choices={sources.calendars.map(choice => ({ value: choice.id, name: choice.title }))}
        onChange={calendarPageId => onChange({ ...block, calendarPageId, calendarId: null, topicKey: null })} t={t} />
      : block.type === "groups" ? <LiveBlockSelect label="Published Website Groups directory" current={block.directoryId} emptyLabel="Choose a Groups directory"
        choices={sources.groups.map(choice => ({ value: choice.id, name: choice.title }))}
        onChange={directoryId => onChange({ ...block, directoryId, categoryId: null, targetGroupId: null, ageGroupId: null })} t={t} />
      : <LiveBlockSelect label="Enabled Website News page" current={block.newsPageId} emptyLabel="Choose a Website News page"
        choices={sources.news.map(choice => ({ value: choice.id, name: choice.title }))}
        onChange={newsPageId => onChange({ ...block, newsPageId, groupId: null, topicId: null })} t={t} />}
    <div className="website-page-facets">
      {block.type === "calendar" ? <>
        <LiveBlockSelect label="Calendar" current={block.calendarId} choices={facetChoices(calendar?.calendars)} emptyLabel="All calendars"
          onChange={calendarId => onChange({ ...block, calendarId: calendarId || null })} t={t} />
        <LiveBlockSelect label="Appointment topic" current={block.topicKey}
          choices={(calendar?.topics ?? []).map(choice => ({ value: choice.key, name: choice.name }))} emptyLabel="All topics"
          onChange={topicKey => onChange({ ...block, topicKey: topicKey || null })} t={t} />
      </> : block.type === "groups" ? <>
        <LiveBlockSelect label="Category" current={block.categoryId} choices={facetChoices(groups?.categories)} emptyLabel="All categories"
          onChange={categoryId => onChange({ ...block, categoryId: categoryId || null })} t={t} />
        <LiveBlockSelect label="Target group" current={block.targetGroupId} choices={facetChoices(groups?.targetGroups)} emptyLabel="All target groups"
          onChange={targetGroupId => onChange({ ...block, targetGroupId: targetGroupId || null })} t={t} />
        <LiveBlockSelect label="Age group" current={block.ageGroupId} choices={facetChoices(groups?.ageGroups)} emptyLabel="All age groups"
          onChange={ageGroupId => onChange({ ...block, ageGroupId: ageGroupId || null })} t={t} />
      </> : <>
        <LiveBlockSelect label="News group" current={block.groupId} choices={facetChoices(news?.groups)} emptyLabel="All groups"
          onChange={groupId => onChange({ ...block, groupId: groupId || null })} t={t} />
        <LiveBlockSelect label="News topic" current={block.topicId} choices={facetChoices(news?.topics)} emptyLabel="All topics"
          onChange={topicId => onChange({ ...block, topicId: topicId || null })} t={t} />
      </>}
      <label>{t("Maximum entries")}<select value={block.limit} onChange={event => onChange({ ...block, limit: Number(event.target.value) })}>
        {Array.from({ length: 12 }, (_, index) => index + 1).map(limit => <option value={limit} key={limit}>{limit}</option>)}
      </select></label>
    </div>
  </>;
}

const blockTitles = { banner: "Sidebar banner", text: "Text block", "formatted-text": "Formatted text block", link: "Link block", page: "Page link block", "native-link": "Native content link block", people: "People section block",
  calendar: "Calendar section block", groups: "Groups section block", news: "News section block",
  image: "Image block", gallery: "Image gallery block", audio: "Audio block", video: "Video block", "external-service": "External service block", expandable: "Expandable content", asset: "Hosted media or download", "contact-form": "Contact form block", button: "Button block", teaser: "Teaser card row", slider: "Content slider", disclosure: "Expandable section", section: "Coloured section", tabs: "Tabbed content" } as const;

const maxPageBlocks = 60;

function walkDraftBlocks(blocks: readonly Block[]): Block[] {
  return blocks.flatMap(block => [block, ...(block.type === "tabs" ? block.tabs.flatMap(tab => walkDraftBlocks(tab.blocks))
    : block.type === "section" || block.type === "disclosure" ? walkDraftBlocks(block.blocks) : [])]);
}

function visibleDraftBlocks(blocks: readonly Block[], now: number): Block[] {
  const visible: Block[] = [];
  for (const block of blocks) {
    if (!isWebsiteVisibilityOpen(block.visibility, now)) continue;
    if (block.type === "contact-form" && !isWebsiteVisibilityOpen({ hidden: false, opensAt: block.opensAt, closesAt: block.closesAt }, now)) continue;
    if (block.type === "section" || block.type === "disclosure") {
      const children = visibleDraftBlocks(block.blocks, now);
      if (children.length) visible.push({ ...block, blocks: children });
    } else if (block.type === "tabs") {
      const tabs = block.tabs.filter(tab => isWebsiteVisibilityOpen(tab.visibility, now))
        .map(tab => ({ ...tab, blocks: visibleDraftBlocks(tab.blocks, now) })).filter(tab => tab.blocks.length > 0);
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

function BannerLinkFields({ block, scope, t, onChange }: { block: BannerBlock; scope: Context; t: Translate; onChange: (value: BannerBlock) => void }) {
  const link = block.link;
  return <>
    <label>{t("Banner destination")}<select value={link?.type ?? ""} onChange={event => onChange({ ...block, link: event.target.value === "page" ? { type: "page", pageId: "" } : event.target.value === "external" ? { type: "external", href: "" } : event.target.value === "native" ? { type: "native", target: null } : null })}>
      <option value="">{t("No link")}</option><option value="page">{t("Destination page")}</option><option value="native">{t("Native website content")}</option><option value="external">{t("HTTPS link address")}</option>
    </select></label>
    {link && !block.label.trim() && <p>{t("Enter a section heading for the linked banner.")}</p>}
    {link?.type === "external" && <label>{t("HTTPS link address")}<input value={link.href} maxLength={2000} onChange={event => onChange({ ...block, link: { type: "external", href: event.target.value } })} /></label>}
    {link?.type === "native" && <NativeDestination departmentId={scope.departmentId} target={link.target} t={t}
      select={target => onChange({ ...block, link: { type: "native", target } })} />}
    {link?.type === "page" && <PageDestination departmentId={scope.departmentId} pageId={link.pageId} t={t}
      select={pageId => onChange({ ...block, link: { type: "page", pageId } })} />}
  </>;
}

function BlocksEditor(props: {
  values: Block[]; choices: Summary[]; people: SectionChoice[]; sources: ContentSources; scope: Context; imageRefresh: number; assetRefresh: number; contactRefresh: number;
  onPeopleSearch: (query: string) => void;
  onChange: (value: Block[]) => void; t: Translate; totalBlocks: number; depth?: number; path?: WebsitePageContainerPath; sidebarElement?: boolean;
}) {
  const { values, choices, people, sources, scope, imageRefresh, assetRefresh, contactRefresh, onPeopleSearch, onChange, t,
    totalBlocks, depth = 0, path = [], sidebarElement = false } = props;
  const full = totalBlocks >= maxPageBlocks || (sidebarElement && depth === 0 && values.length > 0);
  const [peopleQuery, setPeopleQuery] = useState("");
  const elements = useRef<HTMLDivElement>(null);
  function update(index: number, value: Block) {
    onChange(values.map((block, position) => position === index ? { ...value, visibility: block.visibility } : block));
  }
  function duplicate(index: number) {
    const value = values[index];
    if (full || totalBlocks + walkDraftBlocks([value]).length > maxPageBlocks) return;
    onChange([...values.slice(0, index + 1), structuredClone(value), ...values.slice(index + 1)]);
  }
  function toggleAll(open: boolean) {
    elements.current?.querySelectorAll<HTMLDetailsElement>(".website-element-details").forEach(element => { element.open = open; });
  }
  function move(index: number, direction: -1 | 1) {
    const next = [...values];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }
  return <section className="website-pages-block-form">
    {depth === 0 && <h3>{t(sidebarElement ? "Sidebar element content" : "Page content")}</h3>}
    {depth === 0 && walkDraftBlocks(values).some(block => block.type === "people") && <div className="website-page-actions">
      <label>{t("Search People sections")}<input type="search" maxLength={120} value={peopleQuery}
        onChange={event => setPeopleQuery(event.target.value)} /></label>
      <button type="button" onClick={() => onPeopleSearch(peopleQuery.trim())}>{t("Search")}</button>
    </div>}
    {values.length > 0 && <div className="website-page-actions"><button type="button" onClick={() => toggleAll(false)}>{t("Collapse elements")}</button><button type="button" onClick={() => toggleAll(true)}>{t("Expand elements")}</button></div>}
    <div ref={elements} className="website-element-list">
    {values.map((block, index) => <fieldset key={index}>
      <details className="website-element-details" open onInvalidCapture={event => { event.currentTarget.open = true; }}>
      <summary>{t(blockTitles[block.type])}{block.visibility?.hidden && " · " + t("Hidden")}</summary>
      <WebsiteVisibilityFields value={block.visibility} t={t} onChange={visibility => onChange(values.map((item, position) => position === index ? { ...item, visibility } : item))} />
      {block.type === "contact-form" && <p>{t("Contact form submission dates also apply to this element.")}</p>}
      {block.type === "disclosure" || block.type === "section" || block.type === "tabs"
        ? <WebsitePageContainerFields<Block> block={block} t={t} path={[...path, index]} depth={depth + 1}
            onChange={value => update(index, value)} renderBlocks={(blocks, change, childPath, childDepth) =>
              <BlocksEditor {...props} values={blocks} onChange={change} path={childPath} depth={childDepth - 1} />} />
      : block.type === "button" || block.type === "teaser" || block.type === "slider"
        ? <WebsiteEditorialBlockFields block={block} scope={scope} imageRefresh={imageRefresh} t={t} onChange={value => update(index, value)} />
      : block.type === "contact-form" ? <WebsiteContactFormBlockFields block={block} scope={scope} t={t}
        refresh={contactRefresh} imageRefresh={imageRefresh} onChange={value => update(index, value)} />
      : block.type === "expandable" ? <WebsiteExpandableBlockFields block={block} t={t} onChange={value => update(index, value)} />
      : block.type === "formatted-text" ? <WebsiteFormattedTextFields block={block} departmentId={scope.departmentId} t={t} onChange={value => update(index, value)} />
      : block.type === "text" ? <label>{t("Text")}
        <textarea rows={4} value={block.text} maxLength={4000} onChange={event => update(index, { ...block, text: event.target.value })} />
      </label> : <>
        <label>{t(block.type !== "page" && block.type !== "link" && block.type !== "native-link" ? "Section heading" : "Link label")}<input maxLength={120} value={block.label} onChange={event => update(index, { ...block, label: event.target.value })} /></label>
        {block.type === "link" ? <label>{t("HTTPS link address")}<input maxLength={2000} value={block.href}
          onChange={event => update(index, { ...block, href: event.target.value })} /></label>
          : block.type === "native-link" ? <NativeDestination departmentId={scope.departmentId} target={block.target} t={t}
            select={target => update(index, { ...block, target })} />
          : block.type === "people" ? <><label>{t("Published People section")}
            <select value={block.sectionId} onChange={event => update(index, { ...block, sectionId: event.target.value })}>
              <option value="">{t("Choose a People section")}</option>
              {block.sectionId && !people.some(section => section.id === block.sectionId) && <option value={block.sectionId}>{t("Unavailable People section")}</option>}
              {people.map(section => <option key={section.id} value={section.id} data-no-translate>{section.title}</option>)}
            </select></label>
            <label className="website-page-people-contact-toggle"><input type="checkbox" checked={Boolean(block.hideContact)}
              onChange={event => update(index, { ...block, hideContact: event.target.checked || undefined })} /> {t("Hide private contact buttons")}</label></>
          : block.type === "banner" ? <>
            <WebsitePageImageBlockFields block={{ type: "image", label: block.label, imageId: block.imageId }} scope={scope} t={t} refresh={imageRefresh}
              onChange={value => { if (value.type === "image") update(index, { ...block, imageId: value.imageId }); }} />
            <BannerLinkFields block={block} scope={scope} t={t} onChange={value => update(index, value)} />
          </>
          : block.type === "calendar" || block.type === "groups" || block.type === "news"
            ? <LiveBlockFields block={block} sources={sources} onChange={value => update(index, value)} t={t} />
            : block.type === "image" || block.type === "gallery"
              ? <WebsitePageImageBlockFields block={block} scope={scope} t={t} refresh={imageRefresh} onChange={value => update(index, value)} />
              : block.type === "asset"
                ? <WebsitePageAssetBlockFields block={block} scope={scope} t={t} refresh={assetRefresh} onChange={value => update(index, value)} />
              : block.type === "external-service"
                ? <WebsiteExternalServiceFields block={block} t={t} onChange={value => update(index, value)} />
              : block.type === "audio" || block.type === "video"
                ? <WebsiteMediaBlockFields block={block} t={t} onChange={value => update(index, value)} />
                : <label>{t("Destination page")}<select value={block.pageId} onChange={event => update(index, { ...block, pageId: event.target.value })}>
            <option value="">{t("Choose a page")}</option>
            {block.pageId && !choices.some(page => page.id === block.pageId) && <option value={block.pageId}>{t("Selected page")}</option>}
            {choices.map(page => <option key={page.id} value={page.id} data-no-translate>{page.draft.title}</option>)}
          </select></label>}
      </>}
      <div className="website-page-actions">
        <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>{t("Move up")}</button>
        <button type="button" disabled={index + 1 === values.length} onClick={() => move(index, 1)}>{t("Move down")}</button>
        <button type="button" disabled={full || totalBlocks + walkDraftBlocks([block]).length > maxPageBlocks} onClick={() => duplicate(index)}>{t("Duplicate element")}</button>
        <button type="button" onClick={() => onChange(values.filter((_, position) => position !== index))}>{t("Remove block")}</button>
      </div>
      </details>
    </fieldset>)}
    </div>
    <div className="website-page-actions">
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyText])}>{t("Add text")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyFormattedText])}>{t("Add formatted text")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyLink])}>{t("Add link")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyPage])}>{t("Link to a page")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyNative])}>{t("Link to native content")}</button>
      <button type="button" disabled={full || !people.length} onClick={() => onChange([...values, emptyPeople])}>{t("Add People section")}</button>
      <button type="button" disabled={full || !sources.calendars.length} onClick={() => onChange([...values, emptyCalendar])}>{t("Add Calendar section")}</button>
      <button type="button" disabled={full || !sources.groups.length} onClick={() => onChange([...values, emptyGroups])}>{t("Add Groups section")}</button>
      <button type="button" disabled={full || !sources.news.length} onClick={() => onChange([...values, emptyNews])}>{t("Add News section")}</button>
      {sidebarElement && depth === 0 && <button type="button" disabled={full} onClick={() => onChange([...values, emptyBanner])}>{t("Add sidebar banner")}</button>}
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyImage])}>{t("Add image")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyGallery])}>{t("Add image gallery")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyAudio])}>{t("Add audio")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyVideo])}>{t("Add video")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteExternalBlock])}>{t("Add external service")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteLosungenBlock])}>{t("Add daily devotional")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyAsset])}>{t("Add hosted media or download")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteButtonBlock])}>{t("Add button")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteTeaserBlock])}>{t("Add teaser card row")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteSliderBlock])}>{t("Add content slider")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyWebsiteContactFormBlock])}>{t("Add contact form")}</button>
      <button type="button" disabled={full} onClick={() => onChange([...values, emptyExpandable])}>{t("Add expandable content")}</button>
      <button type="button" disabled={full || depth >= maxWebsiteContainerDepth} onClick={() => onChange([...values, emptyWebsiteDisclosureBlock])}>{t("Add expandable section")}</button>
      <button type="button" disabled={full || depth >= maxWebsiteContainerDepth} onClick={() => onChange([...values, emptyWebsiteSectionBlock])}>{t("Add coloured section")}</button>
      <button type="button" disabled={full || depth >= maxWebsiteContainerDepth} onClick={() => onChange([...values, emptyWebsiteTabsBlock])}>{t("Add tabbed content")}</button>
    </div>
  </section>;
}

type PeoplePreview = { title: string; cards: Array<{ firstName: string; lastName: string; roleTitle: string; description: string;
  email: string | null; phone: string | null; contactHref?: string | null; portrait: { href: string; altText: string; credit: string } | null }> };
function PeopleBlockPreview({ sectionId, label, hideContact, scope, t }: { sectionId: string; label: string; hideContact?: boolean; scope: Context; t: Translate }) {
  const [preview, setPreview] = useState<PeoplePreview | null>(null);
  const { departmentId, csrfToken, language } = scope;
  useEffect(() => {
    const controller = new AbortController();
    setPreview(null);
    if (sectionId) void call<PeoplePreview | null>({ departmentId, csrfToken, language }, "/people-sections/" + sectionId, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPreview(data); }).catch(() => {});
    return () => controller.abort();
  }, [departmentId, csrfToken, language, sectionId]);
  return <section className="block">
    <h3 data-no-translate>{label || preview?.title || t("People section block")}</h3>
    {preview?.cards.map((card, index) => <article key={index} data-no-translate>
      {card.portrait && <img src={card.portrait.href} alt={card.portrait.altText} width={96} />}
      <strong>{card.firstName} {card.lastName}</strong>
      {[card.roleTitle, card.description, card.email, card.phone].filter(Boolean).map((line, i) => <p key={i}>{line}</p>)}
      {!hideContact && <PreviewLink href={card.contactHref} label={t("Contact person")} />}
    </article>)}
  </section>;
}

type NativePreviewImage = { href: string; altText: string; credit?: string; focalX?: number; focalY?: number; aiGenerated?: boolean };
type CalendarPreview = {
  title: string; agendaHref: string; occurrences: Array<{
    title: string; subtitle: string; description: string; place: string; calendarName: string | null; url: string | null;
    allDay: boolean; startsAt: string; endsAt: string; startsAtUtc: string | null; startDate: string | null; endDateExclusive: string | null;
    groupHref: string | null; eventHref: string | null; image: NativePreviewImage | null;
  }>;
};
type GroupsPreview = {
  title: string; directoryHref: string; groups: Array<{
    name: string; description: string; weekday: number | null; startTime: string | null; meetingName: string | null;
    detailHref: string; signupHref: string | null; contactHref?: string | null; image?: NativePreviewImage | null;
  }>;
};
type NewsPreview = {
  title: string; newsHref: string; articles: Array<{
    title: string; summary: string; publishedAt: string; groupName: string | null; href: string | null; image?: NativePreviewImage | null;
  }>;
};
type PreviewData = CalendarPreview | GroupsPreview | NewsPreview | null;
type LivePreview = { path: string; data: PreviewData };

function livePreviewPath(block: LiveBlock) {
  const params = new URLSearchParams({ limit: String(block.limit) });
  if (block.type === "calendar") {
    if (!block.calendarPageId) return "";
    if (block.calendarId) params.set("calendarId", block.calendarId);
    if (block.topicKey) params.set("topicKey", block.topicKey);
    return "/calendar-content/" + encodeURIComponent(block.calendarPageId) + "?" + params;
  }
  if (block.type === "news") {
    if (!block.newsPageId) return "";
    if (block.groupId) params.set("groupId", block.groupId);
    if (block.topicId) params.set("topicId", block.topicId);
    return "/news-content/" + encodeURIComponent(block.newsPageId) + "?" + params;
  }
  if (!block.directoryId) return "";
  if (block.categoryId) params.set("categoryId", block.categoryId);
  if (block.targetGroupId) params.set("targetGroupId", block.targetGroupId);
  if (block.ageGroupId) params.set("ageGroupId", block.ageGroupId);
  return "/groups-content/" + encodeURIComponent(block.directoryId) + "?" + params;
}

function formatAppointmentTime(entry: CalendarPreview["occurrences"][number], language: Context["language"]) {
  const date = (wall: string) => new Date(wall.slice(0, 19).replace(" ", "T") + "Z");
  const start = date(entry.startDate ? entry.startDate + "T00:00:00" : entry.startsAt);
  const end = entry.endDateExclusive ? new Date(date(entry.endDateExclusive + "T00:00:00").getTime() - 86_400_000) : date(entry.endsAt);
  if (!Number.isFinite(start.getTime())) return "";
  const format = new Intl.DateTimeFormat(language, { timeZone: "UTC", dateStyle: "medium", ...(entry.allDay ? {} : { timeStyle: "short" }) });
  return Number.isFinite(end.getTime()) && end > start ? format.formatRange(start, end) : format.format(start);
}

function safeLocalHref(value: string | null | undefined) {
  return value?.startsWith("/") && !value.startsWith("//") && !/[\\\x00-\x20]/.test(value) ? value : null;
}

function pageDraftComplete(content: Content) {
  return (content.layout !== "overview" || websiteOverviewDraftComplete(content.overview))
    && (content.layout !== "standard" || content.sidebar?.mode !== "custom" || content.sidebar.entries.length > 0)
    && websitePageHeaderDraftComplete(content.header)
    && walkDraftBlocks(content.blocks).every(block => {
      if (!websiteVisibilityReady(block.visibility)) return false;
      if (block.type === "formatted-text") return normalizeWebsiteFormattedText(block.text) !== null;
      if (block.type === "disclosure" || block.type === "section" || block.type === "tabs") return websitePageContainerFieldsReady(block);
      if (block.type === "contact-form") return websiteContactFormBlockReady(block);
      if (block.type === "external-service") return Boolean(block.url.trim());
      if (block.type === "native-link") return Boolean(block.label.trim() && normalizeWebsiteNativeContentTarget(block.target));
      if (block.type === "banner") return Boolean(block.imageId && (!block.link || (block.label.trim() && (block.link.type === "page" ? block.link.pageId : block.link.type === "native" ? normalizeWebsiteNativeContentTarget(block.link.target) : freezeLink(block.link.href)))));
      return block.type !== "button" && block.type !== "teaser" && block.type !== "slider" || websiteEditorialBlockReady(block);
    });
}

function PreviewLink({ href, label, external = false }: { href: string | null | undefined; label: string; external?: boolean }) {
  const link = external && href ? freezeLink(href) : safeLocalHref(href);
  return link ? <a href={link} target="_blank" rel="noopener noreferrer">{label}</a> : null;
}

function LiveBlockPreview({ block, scope, t }: { block: LiveBlock; scope: Context; t: Translate }) {
  const [result, setResult] = useState<LivePreview | null>(null);
  const path = livePreviewPath(block);
  const { departmentId, csrfToken, language } = scope;
  const requestKey = departmentId + path;
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    void call<PreviewData>({ departmentId, csrfToken, language }, path, controller.signal)
      .then(data => { if (!controller.signal.aborted) setResult({ path: requestKey, data }); })
      .catch(() => { if (!controller.signal.aborted) setResult({ path: requestKey, data: null }); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, path, requestKey]);
  const current = path && result?.path === requestKey ? result : null;
  const preview = current?.data;
  const header = <h3 data-no-translate>{block.label || preview?.title || t(blockTitles[block.type])}</h3>;
  if (!current) return <section className="block">{header}</section>;
  if (!preview) return <section className="block">{header}<p>{t("This selection is unavailable.")}</p></section>;
  return <LiveContentPreview preview={preview} header={header} scope={scope} t={t} />;
}

function LiveContentPreview({ preview, header, scope, t, overview, placeholder, imageRefresh = 0 }: {
  preview: NonNullable<PreviewData>; header?: ReactNode; scope: Context; t: Translate; overview?: WebsiteOverviewSettings;
  placeholder?: { id: string; altText: string; credit: string } | null; imageRefresh?: number;
}) {
  const { language, departmentId } = scope;
  const placeholderId = overview?.showImages ? placeholder?.id : undefined;
  const placeholderKey = departmentId + ":" + placeholderId + ":" + imageRefresh;
  const [placeholderPreview, setPlaceholderPreview] = useState<{ key: string; href: string } | null>(null);
  useEffect(() => {
    if (!placeholderId) return;
    const controller = new AbortController();
    let href: string | undefined;
    void fetch(base + "/images/" + encodeURIComponent(placeholderId) + "/content", {
      signal: controller.signal, headers: { "x-department-id": departmentId }, cache: "no-store",
    }).then(response => {
      if (!response.ok || !["image/jpeg", "image/png", "image/webp"].includes(response.headers.get("content-type")?.split(";")[0] ?? "")) throw Error("Image unavailable");
      return response.blob();
    }).then(blob => {
      if (!controller.signal.aborted) {
        href = URL.createObjectURL(blob);
        setPlaceholderPreview({ key: placeholderKey, href });
      }
    }).catch(() => {});
    return () => {controller.abort(); if (href) URL.revokeObjectURL(href);};
  }, [departmentId, placeholderId, placeholderKey]);
  function image(entry: NativePreviewImage | null | undefined) {
    if (overview && !overview.showImages) return null;
    const href = safeLocalHref(entry?.href);
    if (href) {
      const caption = [entry?.credit, entry?.aiGenerated && t("AI-generated image")].filter(Boolean).join(" · ");
      return <figure><img src={href} alt={entry?.altText ?? ""} style={{ objectPosition: `${entry?.focalX ?? 50}% ${entry?.focalY ?? 50}%` }} />
        {caption && <figcaption data-no-translate>{caption}</figcaption>}</figure>;
    }
    return placeholderId && placeholderPreview?.key === placeholderKey ? <figure>
      <img src={placeholderPreview.href} alt={placeholder?.altText ?? ""} />
      {placeholder?.credit && <figcaption data-no-translate>{placeholder.credit}</figcaption>}
    </figure> : null;
  }
  function empty(message: string) { return overview?.emptyText || t(message); }
  if ("occurrences" in preview) return <section className="block">
    {header}
    <div className="website-page-live-preview-items">
      {preview.occurrences.map((entry, index) => {
        return <article key={index}>
          {image(entry.image)}
          <h4 data-no-translate>{entry.title}</h4>
          <time dateTime={entry.startsAtUtc ?? entry.startDate ?? entry.startsAt}>{formatAppointmentTime(entry, language)}</time>
          {[entry.subtitle, entry.calendarName, entry.place, (!overview || overview.showExcerpt) && entry.description].filter(Boolean).map((line, position) => <p data-no-translate key={position}>{line}</p>)}
          <div className="website-page-actions">
            <PreviewLink href={entry.url} external label={t("More information")} />
            <PreviewLink href={entry.groupHref} label={t("Group signup")} />
            <PreviewLink href={entry.eventHref} label={t("Event registration")} />
          </div>
        </article>;
      })}
    </div>
    {preview.occurrences.length === 0 && <p>{empty("No upcoming appointments match this selection.")}</p>}
    {!overview && <PreviewLink href={preview.agendaHref} label={t("View calendar")} />}
  </section>;
  if ("articles" in preview) {
    const date = new Intl.DateTimeFormat(language, { timeZone: "UTC", dateStyle: "medium" });
    return <section className="block">
      {header}
      <div className="website-page-live-preview-items">
        {preview.articles.map((item, index) => <article key={index}>
          {image(item.image)}
          <h4 data-no-translate>{item.title || t("News item")}</h4>
          <time dateTime={item.publishedAt}>{date.format(new Date(item.publishedAt))}</time>
          {item.groupName && <p data-no-translate>{item.groupName}</p>}
          {(!overview || overview.showExcerpt) && item.summary && <p data-no-translate>{item.summary}</p>}
          <PreviewLink href={item.href} label={t("Read article")} />
        </article>)}
      </div>
      {!preview.articles.length && <p>{empty("No published news matches this selection.")}</p>}
      {!overview && <PreviewLink href={preview.newsHref} label={t("View News")} />}
    </section>;
  }
  return <section className="block">
    {header}
    <div className="website-page-live-preview-items">
      {preview.groups.map(group => {
        const weekday = group.weekday === null ? "" : new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" })
          .format(new Date(Date.UTC(2024, 0, group.weekday)));
        const meeting = [weekday, group.startTime, group.meetingName].filter(Boolean).join(" · ");
        return <article key={group.detailHref}>
          {image(group.image)}
          <h4 data-no-translate>{group.name}</h4>
          {(!overview || overview.showExcerpt) && group.description && <p data-no-translate>{group.description}</p>}
          {meeting && <p data-no-translate>{meeting}</p>}
          <div className="website-page-actions">
            <PreviewLink href={group.detailHref} label={t("Group details")} />
            <PreviewLink href={group.signupHref} label={t("Sign up")} />
            <PreviewLink href={group.contactHref} label={t("Contact leader")} />
          </div>
        </article>;
      })}
    </div>
    {preview.groups.length === 0 && <p>{empty("No groups match this selection.")}</p>}
    {!overview && <PreviewLink href={preview.directoryHref} label={t("View Groups directory")} />}
  </section>;
}

type Tone = Exclude<WebsitePageTones["header"], "inherit">;
type PreviewDesign = { departmentId: string; appearance: SiteAppearance; headerTone: Tone; footerTone: Tone };

function Preview({ content, scope, imageRefresh, assetRefresh, contactRefresh, designRefresh, losungenRefresh, siteTitle, sidebarLibrary = null, t }: {
  content: Content; scope: Context; imageRefresh: number; assetRefresh: number; contactRefresh: number; designRefresh: number; losungenRefresh: number; siteTitle?: string; sidebarLibrary?: SidebarLibraryData<Block> | null; t: Translate;
}) {
  const [viewport, setViewport] = useState<"desktop" | "tablet" | "mobile">("desktop");
  const [design, setDesign] = useState<PreviewDesign | null>(null);
  const now = useWebsitePreviewClock();
  const visibleBlocks = visibleDraftBlocks(content.blocks, now);
  const sidebarBlocks = content.layout === "standard" ? resolveSidebarPreview(sidebarLibrary, content.sidebar,
    block => walkDraftBlocks([block]).length, block => visibleDraftBlocks([block], now)[0]) : [];
  const visibleSlides = content.header?.slides.filter(slide => isWebsiteVisibilityOpen(slide.visibility, now)) ?? [];
  const visibleHeader = content.header && visibleSlides.length ? { ...content.header, slides: visibleSlides } : null;
  const { departmentId, csrfToken, language } = scope;
  const tones = content.tones;
  const styled = Boolean(tones && Object.values(tones).some(tone => tone !== "inherit"));
  const usePalette = styled || walkDraftBlocks([...visibleBlocks, ...sidebarBlocks]).some(block => block.type === "section");
  useEffect(() => {
    if (!usePalette) return;
    const controller = new AbortController();
    const activeScope = { departmentId, csrfToken, language };
    void Promise.all([
      call<SiteAppearance>(activeScope, "/site-appearance", controller.signal),
      call<{ headerTone: Tone; footerTone: Tone }>(activeScope, "/site-layout", controller.signal),
    ]).then(([appearance, { headerTone, footerTone }]) => {
      if (!controller.signal.aborted) setDesign({ departmentId, appearance, headerTone, footerTone });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [departmentId, csrfToken, language, usePalette, designRefresh]);
  const activeDesign = design?.departmentId === departmentId ? design : null;
  const palette = activeDesign ? websiteAppearanceColors(activeDesign.appearance) : websiteAppearancePalettes.default;
  const variables = usePalette ? Object.fromEntries(["light", "dark"].flatMap(raw => {
    const mode = raw as "light" | "dark";
    return websiteAppearanceColorKeys.map(key => [`--preview-${mode}-${key}`, palette[mode][key]]);
  })) as CSSProperties : undefined;
  const header = tones?.header === "inherit" ? activeDesign?.headerTone ?? "canvas" : tones?.header;
  const footer = tones?.footer === "inherit" ? activeDesign?.footerTone ?? "canvas" : tones?.footer;
  function renderBlocks(blocks: Block[], blockPath: WebsitePageContainerPath = [], depth = 1): ReactNode {
    return blocks.map((block, index) => {
      if (block.type === "disclosure" || block.type === "section" || block.type === "tabs")
        return <WebsitePageContainerPreview<Block> key={index} block={block} t={t} path={[...blockPath, index]} depth={depth} renderBlocks={renderBlocks} />;
      if (block.type === "text") return <p key={index} data-no-translate>{block.text}</p>;
      if (block.type === "formatted-text") return <WebsiteFormattedTextPreview key={index} block={block} />;
      if (block.type === "people") return <PeopleBlockPreview key={index} sectionId={block.sectionId} label={block.label} hideContact={block.hideContact} scope={scope} t={t} />;
      if (block.type === "calendar" || block.type === "groups" || block.type === "news") return <LiveBlockPreview key={index} block={block} scope={scope} t={t} />;
      if (block.type === "banner") return <section key={index} className="block">
        <WebsitePageImageBlockPreview block={{ type: "image", label: block.label, imageId: block.imageId }} scope={scope} t={t} refresh={imageRefresh} />
        {block.link?.type === "external" && <PreviewLink href={block.link.href} label={t("Banner destination")} external />}
        {block.link?.type === "page" && <span>{t("Destination page")}</span>}
        {block.link?.type === "native" && <span>{t("Native website content")}</span>}
      </section>;
      if (block.type === "image" || block.type === "gallery") {
        return <WebsitePageImageBlockPreview key={index} block={block} scope={scope} t={t} refresh={imageRefresh} />;
      }
      if (block.type === "button" || block.type === "teaser" || block.type === "slider")
        return <WebsiteEditorialBlockPreview key={index} block={block} scope={scope} imageRefresh={imageRefresh} t={t} />;
      if (block.type === "contact-form") return <WebsiteContactFormBlockPreview key={index} block={block} scope={scope}
        t={t} refresh={contactRefresh} imageRefresh={imageRefresh} />;
      if (block.type === "asset") return <WebsitePageAssetBlockPreview key={index} block={block} scope={scope} t={t} refresh={assetRefresh} />;
      if (block.type === "external-service") return block.provider === "losungen"
        ? <WebsiteLosungenPreview key={index} block={block} scope={scope} request={call} refresh={losungenRefresh} t={t} />
        : <WebsiteExternalServicePreview key={index} block={block} t={t} />;
      if (block.type === "audio" || block.type === "video") {
        return <WebsiteMediaBlockPreview key={index} block={block} t={t} />;
      }
      if (block.type === "expandable") return <WebsiteExpandableBlockPreview key={index} block={block} t={t} />;
      const href = block.type === "link" ? freezeLink(block.href) : null;
      return href ? <a key={index} href={href} target="_blank" rel="noopener noreferrer" data-no-translate>{block.label}</a>
        : <span key={index} data-no-translate>{block.label}</span>;
    });
  }
  return <section className="website-pages-preview" aria-label={t("Live draft preview")}>
    <header><h3>{t("Live draft preview")}</h3><label>{t("Preview width")}
      <select value={viewport} onChange={event => setViewport(event.target.value as typeof viewport)}>
        <option value="desktop">{t("Desktop")}</option><option value="tablet">{t("Tablet")}</option><option value="mobile">{t("Mobile")}</option>
      </select>
    </label></header>
    <article className={"website-pages-preview-frame " + viewport + (usePalette ? " has-preview-tones" : "")} style={variables}>
      {(styled || visibleHeader) && <div className="website-preview-header-region" data-placement={visibleHeader?.placement}>
        <header className="website-tone-region website-preview-slide-brand" data-tone={header} aria-label={t("Header color style")}>
          <strong data-no-translate>{siteTitle || t("Website title")}</strong>
        </header>
        {visibleHeader && <WebsitePageHeaderPreview value={visibleHeader} scope={scope} imageRefresh={imageRefresh}
          assetRefresh={assetRefresh} viewport={viewport} t={t} />}
      </div>}
      <div className={styled ? "website-tone-region" : undefined} data-tone={styled && tones?.content !== "inherit" ? tones?.content : undefined}>
      <h2 data-no-translate>{content.title || t("Untitled page")}</h2>
      {content.subtitle && <p data-no-translate>{content.subtitle}</p>}
      <div className={sidebarBlocks.length ? "website-sidebar-preview-layout" : undefined}>
        <div className={"website-page-blocks " + content.layout}>{renderBlocks(visibleBlocks)}</div>
        {!!sidebarBlocks.length && <aside aria-label={t("Page sidebar")} className="website-page-blocks standard">{renderBlocks(sidebarBlocks, [content.blocks.length])}</aside>}
      </div>
      {content.layout === "overview" && content.overview && <WebsiteOverviewPreview<NonNullable<PreviewData>>
        value={content.overview} scope={scope} t={t} request={call} render={result => <LiveContentPreview
          preview={result.content} scope={scope} t={t} overview={content.overview} placeholder={result.placeholder} imageRefresh={imageRefresh} />} />}
      </div>
      {styled && <footer className="website-tone-region" data-tone={footer}>{t("Footer color style")}</footer>}
    </article>
  </section>;
}

function passwordDraftReady(editor: Editor) {
  const password = editor.password;
  return editor.content.layout !== "standard" || password === undefined || password === null
    || (password.trim().length > 0 && Array.from(password).length <= 128 && new TextEncoder().encode(password).length <= 512
      && !/[\p{Cc}\p{Cs}]/u.test(password));
}

function WebsitePagePasswordFields({ editor, onChange, t }: {
  editor: Editor; onChange: (password: string | null | undefined) => void; t: Translate;
}) {
  const saved = editor.page?.draft.passwordProtected === true;
  const published = editor.page?.published;
  const mode = editor.password === null ? "remove" : typeof editor.password === "string" ? "set" : "keep";
  return <fieldset className="website-password-fields">
    <legend>{t("Page password protection")}</legend>
    <p>{t(saved ? "Saved draft is password protected." : "Saved draft has no password protection.")}</p>
    {published && <p>{t(published.passwordProtected ? "Published page is password protected." : "Published page has no password protection.")}</p>}
    <label>{t("Password change")}<select value={mode} onChange={event => onChange(event.target.value === "set" ? "" : event.target.value === "remove" ? null : undefined)}>
      <option value="keep">{t(saved ? "Keep current password" : "No password")}</option>
      <option value="set">{t(saved ? "Change password" : "Set password")}</option>
      {saved && <option value="remove">{t("Remove password")}</option>}
    </select></label>
    {mode === "set" && <label>{t("New page password")}<input type="password" autoComplete="new-password"
      value={editor.password ?? ""} required onChange={event => onChange(event.target.value)} /></label>}
    {mode === "set" && !passwordDraftReady(editor) && <p>{t("Enter a nonblank password of up to 128 characters without control characters.")}</p>}
    <p>{t("Password changes take effect when you publish the saved draft.")}</p>
  </fieldset>;
}

function WebsitePagesLocation(scope: Context & Pick<ModuleContext, "state" | "onStateChange">) {
  const { departmentId, csrfToken, language } = scope;
  const t = (value: string) => translateModuleText(value, translation, language);
  const root = useRef<HTMLElement>(null);
  const [site, setSite] = useState<Site | null>(null);
  useEffect(() => {
    if (!site || !root.current) return;
    const selector = scope.state === "profile:identity" ? ".website-site-identity"
      : scope.state === "profile:branding" ? ".website-branding-settings"
      : scope.state === "profile:settings" ? ".website-public-settings" : null;
    if (!selector) return;
    const panel = root.current.querySelector<HTMLDetailsElement>(selector);
    if (!panel) return;
    panel.open = true;
    panel.querySelector("summary")?.focus({ preventScroll: true });
    panel.scrollIntoView({ block: "nearest" });
    scope.onStateChange("");
  }, [site, scope.state, scope.onStateChange]);
  const [settings, setSettings] = useState<Site | null>(null);
  const [pages, setPages] = useState<List | null>(null);
  const [people, setPeople] = useState<SectionChoice[]>([]);
  const [sources, setSources] = useState<ContentSources>(emptySources);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copySlug, setCopySlug] = useState<string | null>(null);
  const [search, setSearch] = useState({ q: "", offset: 0, previous: [] as number[] });
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
  const [imageRefresh, setImageRefresh] = useState(0);
  const [assetRefresh, setAssetRefresh] = useState(0);
  const [contactRefresh, setContactRefresh] = useState(0);
  const [inboxForm, setInboxForm] = useState<WebsiteContactForm | null>(null);
  const [inboxOpen, setInboxOpen] = useState(0);
  const [designRefresh, setDesignRefresh] = useState(0);
  const [losungenRefresh, setLosungenRefresh] = useState(0);
  const [sidebarLibrary, setSidebarLibrary] = useState<SidebarLibraryData<Block> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    void call<Site>({ departmentId, csrfToken, language }, "/settings", controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setSite(data);
        setSettings(current => {
          if (!current) return data;
          if (!current.siteId && data.siteId && data.revision === 1 && data.title === "Church Website" && !data.enabled && !data.homePageId) {
            return { ...current, siteId: data.siteId, revision: data.revision };
          }
          return current;
        });
      })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load website settings."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, reload]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void call<List>({ departmentId, csrfToken, language }, "/pages?" + params, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPages(data); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load website pages."); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, search, reload]);

  useEffect(() => {
    const controller = new AbortController();
    void call<{ sections: SectionChoice[] }>({ departmentId, csrfToken, language }, "/people-sections?" + new URLSearchParams({ q: peopleQuery }), controller.signal)
      .then(data => { if (!controller.signal.aborted) setPeople(data.sections); }).catch(() => {});
    return () => controller.abort();
  }, [departmentId, csrfToken, language, reload, peopleQuery]);

  useEffect(() => {
    const controller = new AbortController();
    void call<ContentSources>({ departmentId, csrfToken, language }, "/content-sources", controller.signal)
      .then(data => { if (!controller.signal.aborted) setSources(data); })
      .catch(() => { if (!controller.signal.aborted) setSources(emptySources); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, reload]);

  useEffect(() => () => active.current?.abort(), []);

  async function operate<Value>(path: string, action: Mutation | undefined, apply: (value: Value) => void) {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await call<Value>(scope, path, controller.signal, action);
      if (!controller.signal.aborted) apply(result);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website Pages.");
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function openPage(id: string) {
    void operate<Page>("/pages/" + id, undefined, page => {
      setEditor({ page, slug: page.slug, content: page.draft });
      setCopySlug(null); setDeleting(false);
    });
  }

  function adopt(page: Page, message: string) {
    setEditor({ page, slug: page.slug, content: page.draft });
    setCopySlug(null); setDeleting(false); setStatus(message); setReload(value => value + 1);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor || !pageDraftComplete(editor.content) || !passwordDraftReady(editor)) return;
    const { page, content, slug, password } = editor;
    const { passwordProtected: _passwordProtected, ...contentFields } = content;
    const draft = { ...contentFields, ...(content.layout === "standard" && password !== undefined && { password }), overview: content.layout === "overview" ? content.overview : undefined, sidebar: content.layout === "standard" ? content.sidebar ?? null : null, title: content.title.trim(), subtitle: content.subtitle.trim(), navigationLabel: content.navigationLabel.trim() };
    void operate<Page>(page ? "/pages/" + page.id : "/pages", {
      method: page ? "PUT" : "POST", body: page ? { ...draft, expectedRevision: page.revision } : { ...draft, slug },
    }, record => adopt(record, "Website page draft saved."));
  }

  function publish(verb: "publish" | "withdraw" | "duplicate" | "delete") {
    const page = editor?.page;
    if (!page) return;
    const path = "/pages/" + page.id;
    const body = { expectedRevision: page.revision, ...(verb === "duplicate" ? { slug: copySlug } : {}) };
    void operate<Page>(verb === "delete" ? path : path + "/" + verb, { method: verb === "delete" ? "DELETE" : "POST", body }, record => {
      if (verb === "delete") { setEditor(null); setDeleting(false); setReload(value => value + 1); setStatus("Website page deleted."); }
      else adopt(record, verb === "publish" ? "Website page published." : verb === "withdraw" ? "Website page withdrawn." : "Website page duplicated as a draft.");
    });
  }

  const known = pages?.pages ?? [];
  const page = editor?.page;
  const current = editor?.content;
  const dirty = Boolean(current && (!page || JSON.stringify(current) !== JSON.stringify(page.draft) || editor?.password !== undefined));
  const pagesForLinks = known.filter(item => item.id !== page?.id);
  const next = pages?.nextOffset;
  const previous = search.previous.at(-1);
  const liveHref = site?.siteId && site.enabled && page?.publishedPath ? publicBase + site.siteId + page.publishedPath : null;

  function edit(changes: Partial<Content>) {
    setEditor(value => value && ({ ...value, ...(changes.layout && changes.layout !== "standard" ? { password: undefined } : {}),
      content: { ...value.content, ...changes } }));
  }

  return <main ref={root} className="module-page website-pages">
    <header className="module-header"><div><h1>{t("Website Pages")}</h1></div></header>
    {status && <p role="status">{t(status)}</p>}
    {error && <div><p className="module-error" role="alert">{t(error)}</p>
      <button type="button" disabled={busy} onClick={() => {
        setSettings(null); setEditor(null); setCopySlug(null); setDeleting(false); setError(""); setReload(value => value + 1);
      }}>{t("Reload Website Pages")}</button>
    </div>}
    {settings && site && <details className="module-card website-public-settings">
      <summary>{t("Public website settings")}</summary>
      <form onSubmit={event => {
        event.preventDefault();
        void operate<Site>("/settings", { method: "PUT", body: { title: settings.title.trim(), enabled: settings.enabled,
          homePageId: settings.homePageId, expectedRevision: settings.revision } }, saved => {
          setSite(saved); setSettings(saved); setStatus("Public website settings saved."); setReload(value => value + 1);
        });
      }}>
        <fieldset disabled={busy}>
          <label>{t("Website title")}<input value={settings.title} required maxLength={120} onChange={event => setSettings({ ...settings, title: event.target.value })} /></label>
          <label><input type="checkbox" checked={settings.enabled} onChange={event => setSettings({ ...settings, enabled: event.target.checked })} /> {t("Enable the public website")}</label>
          <label>{t("Homepage")}<select value={settings.homePageId ?? ""} onChange={event => setSettings({ ...settings, homePageId: event.target.value || null })}>
            <option value="">{t("First published page")}</option>
            {settings.homePageId && !known.some(item => item.id === settings.homePageId && item.published)
              && <option value={settings.homePageId}>{t("Selected homepage")}</option>}
            {known.filter(item => item.published).map(item => <option key={item.id} value={item.id} data-no-translate>{item.published?.title}</option>)}
          </select></label>
          <button type="submit" className="button button-primary">{t("Save website settings")}</button>
          {site.enabled && site.siteId && <a href={publicBase + site.siteId} target="_blank" rel="noopener noreferrer">{t("Open public website")}</a>}
        </fieldset>
      </form>
    </details>}
    <WebsiteDomainSettings scope={scope} request={call} publicEnabled={site?.enabled} t={t} />
    <WebsiteSiteIdentity {...scope} t={t} publicEnabled={site?.enabled} />
    <WebsiteSiteAppearance {...scope} t={t} publicEnabled={site?.enabled} onChanged={() => setDesignRefresh(value => value + 1)} />
    <WebsiteSiteBranding {...scope} refresh={imageRefresh} publicEnabled={site?.enabled} t={t} />
    <WebsiteSiteLayout {...scope} publicEnabled={site?.enabled} t={t} onChanged={() => setDesignRefresh(value => value + 1)} />
    <WebsiteSiteSharing scope={scope} request={call} t={t} />
    <WebsiteAnalytics scope={scope} request={call} t={t} />
    <WebsiteAuditLog scope={scope} request={call} siteId={site?.enabled ? site.siteId : null} t={t} />
    <WebsiteLosungen scope={scope} request={call} t={t} onChanged={() => setLosungenRefresh(value => value + 1)} />
    <WebsitePageRedirects departmentId={departmentId} csrfToken={csrfToken} t={t} />
    <WebsitePageSeoReport departmentId={departmentId} publicEnabled={site?.enabled} t={t} />
    <WebsitePageImageLibrary {...scope} t={t} onChanged={() => setImageRefresh(value => value + 1)} />
    <WebsitePageAssetLibrary {...scope} t={t} onChanged={() => setAssetRefresh(value => value + 1)} />
    <WebsiteContactFormLibrary {...scope} t={t} refresh={contactRefresh} onChanged={() => setContactRefresh(value => value + 1)}
      onOpenInbox={form => { setInboxForm(form); setInboxOpen(value => value + 1); }} />
    <WebsiteContactFormInbox {...scope} t={t} form={inboxForm} openSignal={inboxOpen} refresh={contactRefresh}
      onClearForm={() => setInboxForm(null)} onChanged={() => setContactRefresh(value => value + 1)} />
    <WebsiteSidebarLibrary scope={scope} data={sidebarLibrary} onData={setSidebarLibrary} request={call} t={t}
      blockReady={block => pageDraftComplete({ ...initialContent, blocks: [block] })}
      renderEditor={(block, change) => <BlocksEditor values={block ? [block] : []} totalBlocks={block ? walkDraftBlocks([block]).length : 0}
        sidebarElement choices={known} people={people} sources={sources} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} contactRefresh={contactRefresh}
        onPeopleSearch={setPeopleQuery} onChange={blocks => change(blocks[0] ?? null)} t={t} />}
      renderPreview={block => <Preview content={{ ...initialContent, title: t("Sidebar element"), blocks: [block] }} scope={scope} imageRefresh={imageRefresh}
        assetRefresh={assetRefresh} contactRefresh={contactRefresh} designRefresh={designRefresh} losungenRefresh={losungenRefresh} t={t} />} />
    <WebsiteNativeContentPresentation<Block> scope={scope} siteId={site?.siteId} publicEnabled={site?.enabled} data={sidebarLibrary} imageRefresh={imageRefresh} assetRefresh={assetRefresh} request={call} t={t}
      blocksReady={blocks => pageDraftComplete({ ...initialContent, blocks }) && walkDraftBlocks(blocks).every(block => {
        if (block.type === "text" || block.type === "expandable") return Boolean(block.text.trim()) && (block.type === "text" || Boolean(block.label.trim()));
        if (block.type === "page") return Boolean(block.label.trim() && block.pageId);
        if (block.type === "link") return Boolean(block.label.trim() && freezeLink(block.href));
        if (block.type === "image") return Boolean(block.imageId);
        if (block.type === "gallery") return block.imageIds.length > 0;
        if (block.type === "asset") return Boolean(block.assetId);
        if (block.type === "people") return Boolean(block.sectionId);
        if (block.type === "calendar") return Boolean(block.calendarPageId);
        if (block.type === "groups") return Boolean(block.directoryId);
        if (block.type === "news") return Boolean(block.newsPageId);
        return block.type !== "audio" && block.type !== "video" || Boolean(block.url.trim());
      })}
      renderDescriptionEditor={(blocks, change) => <BlocksEditor values={blocks} totalBlocks={walkDraftBlocks(blocks).length}
        choices={known} people={people} sources={sources} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} contactRefresh={contactRefresh}
        onPeopleSearch={setPeopleQuery} onChange={change} t={t} />}
      renderDescriptionPreview={blocks => <Preview content={{ ...initialContent, title: t("Website description elements"), blocks }} scope={scope}
        imageRefresh={imageRefresh} assetRefresh={assetRefresh} contactRefresh={contactRefresh} designRefresh={designRefresh} losungenRefresh={losungenRefresh} t={t} />} />
    <div className="website-pages-workspace">
      <aside className="module-card">
        <h2>{t("Pages")}</h2>
        <form className="website-page-actions" onSubmit={event => { event.preventDefault(); setSearch({ q: query.trim(), offset: 0, previous: [] }); }}>
          <label>{t("Search website pages")}<input type="search" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} /></label>
          <button type="submit">{t("Search")}</button>
        </form>
        <button type="button" disabled={busy} onClick={() => { setEditor(newEditor); setCopySlug(null); setDeleting(false); }}>{t("Create page")}</button>
        <ul>{known.map(item => <li key={item.id}>
          <button type="button" disabled={busy} aria-pressed={page?.id === item.id} onClick={() => openPage(item.id)}>
            <span data-no-translate>{item.draft.title}</span> · {t(item.published ? "Published" : "Draft")}
          </button>
        </li>)}</ul>
        <div className="website-page-actions">
          {previous !== undefined && <button type="button" onClick={() => setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) })}>{t("Previous page")}</button>}
          {next != null && <button type="button" onClick={() => setSearch({ ...search, offset: next, previous: [...search.previous, search.offset] })}>{t("Next page")}</button>}
        </div>
      </aside>
      {editor && current && <section className="website-pages-edit-region">
        <form className="module-card" onSubmit={save}>
          <fieldset disabled={busy}>
            <legend>{t("Page draft")}</legend>
            <label>{t("Page title")}<input value={current.title} required maxLength={160} onChange={event => edit({ title: event.target.value })} /></label>
            <label>{t("Page subtitle")}<input value={current.subtitle} maxLength={200} onChange={event => edit({ subtitle: event.target.value })} /></label>
            <label>{t("Page link suffix")}<input value={editor.slug} maxLength={80} required readOnly={Boolean(page)}
              pattern="[a-z0-9]+(-[a-z0-9]+)*" onChange={event => setEditor({ ...editor, slug: event.target.value })} /></label>
            <label>{t("Page layout")}<select value={current.layout} onChange={event => {
              const layout = event.target.value as Content["layout"];
              edit({ layout, sidebar: layout === "standard" ? current.sidebar : undefined,
                overview: layout === "overview" ? current.overview ?? newWebsiteOverview() : undefined });
            }}>
              <option value="standard">{t("Standard page")}</option><option value="portal">{t("Portal page")}</option><option value="overview">{t("Overview page")}</option>
            </select></label>
            {current.layout === "standard" && <WebsitePagePasswordFields editor={editor} t={t}
              onChange={password => setEditor(value => value && ({ ...value, password }))} />}
            {current.layout !== "standard" && page?.draft.passwordProtected && <p>{t("Saving this layout removes password protection from the draft.")}</p>}
            <label>{t("Parent page")}<select value={current.parentId ?? ""} onChange={event => edit({ parentId: event.target.value || null })}>
              <option value="">{t("No parent page")}</option>
              {current.parentId && !pagesForLinks.some(item => item.id === current.parentId) && <option value={current.parentId}>{t("Selected page")}</option>}
              {pagesForLinks.map(item => <option key={item.id} value={item.id} data-no-translate>{item.draft.title}</option>)}
            </select></label>
            <label><input type="checkbox" checked={current.showInNavigation} onChange={event => edit({ showInNavigation: event.target.checked })} /> {t("Show in navigation")}</label>
            <label>{t("Navigation label")}<input maxLength={100} value={current.navigationLabel} onChange={event => edit({ navigationLabel: event.target.value })} /></label>
            <label>{t("Navigation order")}<input type="number" min={0} max={10_000} value={current.sortOrder}
              onChange={event => edit({ sortOrder: Number(event.target.value) })} /></label>
            <WebsitePageSeoFields value={current.seo ?? defaultWebsitePageSeo} pageTitle={current.title} pageSubtitle={current.subtitle}
              scope={scope} refresh={imageRefresh} t={t} onChange={seo => edit({ seo })} />
            <WebsitePageToneFields value={current.tones ?? defaultWebsitePageTones} t={t} onChange={tones => edit({ tones })} />
            <WebsitePageHeaderFields value={current.header ?? null} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh}
              t={t} onChange={header => edit({ header })} />
            {current.layout === "standard" && <WebsitePageSidebarFields data={sidebarLibrary} value={current.sidebar} onChange={sidebar => edit({ sidebar })} t={t} />}
            {current.layout === "overview" && current.overview && <WebsiteOverviewFields value={current.overview}
              sources={sources} scope={scope} refresh={imageRefresh} t={t} onChange={overview => edit({ overview })} />}
            {current.layout === "overview" && <h3>{t("Optional introductory content")}</h3>}
            <BlocksEditor values={current.blocks} totalBlocks={walkDraftBlocks(current.blocks).length} choices={pagesForLinks} people={people} sources={sources} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} contactRefresh={contactRefresh} onPeopleSearch={setPeopleQuery} onChange={blocks => edit({ blocks })} t={t} />
            <button className="button button-primary" type="submit" disabled={!dirty || !pageDraftComplete(current) || !passwordDraftReady(editor)}>{t("Save page draft")}</button>
          </fieldset>
        </form>
        {page && <section className="module-card website-page-actions">
          {liveHref && <a href={liveHref} target="_blank" rel="noopener noreferrer">{t("Open live page")}</a>}
          <button type="button" disabled={busy || dirty} onClick={() => publish("publish")}>{t("Publish saved draft")}</button>
          {page.published && <button type="button" disabled={busy} onClick={() => publish("withdraw")}>{t("Withdraw page")}</button>}
          <button type="button" disabled={busy} onClick={() => { setDeleting(false); setCopySlug(page.slug.slice(0, 75).replace(/-+$/, "") + "-copy"); }}>{t("Duplicate saved page")}</button>
          <button type="button" disabled={busy} onClick={() => { setCopySlug(null); setDeleting(true); }}>{t("Delete page")}</button>
          {copySlug !== null && <div>
            <label>{t("Copy link suffix")}<input maxLength={80} value={copySlug} onChange={event => setCopySlug(event.target.value)} /></label>
            <button type="button" disabled={busy || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(copySlug)} onClick={() => publish("duplicate")}>{t("Create draft copy")}</button>
          </div>}
          {deleting && <div><button type="button" disabled={busy} onClick={() => publish("delete")}>{t("Confirm page deletion")}</button>
            <button type="button" onClick={() => setDeleting(false)}>{t("Cancel")}</button></div>}
        </section>}
        <Preview content={current} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} contactRefresh={contactRefresh} designRefresh={designRefresh} losungenRefresh={losungenRefresh} siteTitle={site?.title} sidebarLibrary={sidebarLibrary} t={t} />
      </section>}
    </div>
  </main>;
}

export function WebsitePagesModule(context: ModuleContext) {
  return <WebsitePagesLocation key={context.departmentId + ":" + context.accountId} {...context} />;
}
