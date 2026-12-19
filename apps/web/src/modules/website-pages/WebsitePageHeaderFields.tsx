import { useEffect, useId, useState } from "react";
import type { ModuleContext } from "../../module-registry";
import {
  requestWebsiteAsset, searchWebsiteAssets, WebsitePageAssetPreview, type WebsitePageAsset,
} from "./WebsitePageAssetBlock";
import { WebsitePageImageBlockFields, WebsitePageImageBlockPreview } from "./WebsitePageImageBlocks";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget, type WebsiteVisibility } from "@smart-church/contracts";
import { NativeDestination } from "./NativeDestination";
import { WebsiteVisibilityFields, websiteVisibilityReady } from "./WebsiteVisibilityFields";
import "./website-page-header.css";

type HeaderLink = { type: "external"; href: string } | { type: "page"; pageId: string } | { type: "native"; target: WebsiteNativeContentTarget | null };
type SlideText = { alt: string; label: string; link: HeaderLink | null; visibility?: WebsiteVisibility };
type HeaderSlide = SlideText & (
  | { type: "image"; imageId: string; mobileImageId: string | null }
  | { type: "video"; assetId: string; mobileAssetId: string | null; posterImageId: string | null; mobilePosterImageId: string | null }
);
export type WebsitePageHeader = {
  placement: "below" | "behind"; width: "full" | "content"; height: "compact" | "standard" | "tall";
  autoplaySeconds: number | null; slides: HeaderSlide[];
};
type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type HeaderProps = { value: WebsitePageHeader | null; scope: Scope; imageRefresh: number; assetRefresh: number; t: Translate };
type LookupItem = { id: string; name: string; draft?: boolean };
type Search = { q: string; offset: number; history: number[] };
type LookupResult = { items: LookupItem[]; nextOffset: number | null };
type ReadLookup = (scopeId: string, q: string, offset: number, signal: AbortSignal) => Promise<LookupResult>;
type PageRow = { id: string; draft: { title: string }; published: { title: string } | null };

const firstSearch: Search = { q: "", offset: 0, history: [] };
const minSeconds = 3;
const maxSeconds = 30;
const maxSlides = 12;
const placements = { below: "Below the navigation", behind: "Behind the navigation" } as const;
const widths = { full: "Full width", content: "Content width" } as const;
const heights = { compact: "Compact", standard: "Standard", tall: "Tall" } as const;
const linkTypes = { none: "No link", page: "Website page", native: "Native website content", external: "External HTTPS link" } as const;
const fileUnavailable = "The selected header video is unavailable.";
const pageUnavailable = "The selected destination page is unavailable.";

function newImageSlide(): HeaderSlide {
  return { type: "image", imageId: "", mobileImageId: null, alt: "", label: "", link: null };
}

function newVideoSlide(): HeaderSlide {
  return { type: "video", assetId: "", mobileAssetId: null, posterImageId: null, mobilePosterImageId: null,
    alt: "", label: "", link: null };
}

function newHeader(): WebsitePageHeader {
  return { placement: "below", width: "full", height: "standard", autoplaySeconds: null, slides: [newImageSlide()] };
}

export function websitePageHeaderDraftComplete(value: WebsitePageHeader | null | undefined): boolean {
  if (!value) return true;
  const interval = value.autoplaySeconds;
  if (interval !== null && (!Number.isInteger(interval) || interval < minSeconds || interval > maxSeconds)) return false;
  return value.slides.length > 0 && value.slides.every(slide => {
    if (!websiteVisibilityReady(slide.visibility) || !(slide.type === "image" ? slide.imageId : slide.assetId)) return false;
    if (!slide.link) return true;
    return Boolean(slide.label.trim() && (slide.link.type === "page" ? slide.link.pageId : slide.link.type === "native" ? normalizeWebsiteNativeContentTarget(slide.link.target) : /^https:\/\/[^/\s]+/i.test(slide.link.href.trim())));
  });
}

function Choice<K extends string>({ label, value, options, t, onChange }: {
  label: string; value: K; options: Record<K, string>; t: Translate; onChange: (value: K) => void;
}) {
  return <label>{t(label)}
    <select value={value} onChange={event => onChange(event.target.value as K)}>
      {Object.entries<string>(options).map(([key, text]) => <option key={key} value={key}>{t(text)}</option>)}
    </select>
  </label>;
}

async function lookupVideos(departmentId: string, q: string, offset: number, signal: AbortSignal) {
  const data = await searchWebsiteAssets(departmentId, q, offset, signal);
  return { items: data.assets.filter(asset => asset.kind === "video").map(asset => ({ id: asset.id, name: asset.title })), nextOffset: data.nextOffset };
}

async function readPageJson<T>(departmentId: string, path: string, signal: AbortSignal) {
  const response = await fetch("/api/modules/website-pages/pages" + path, {
    signal, cache: "no-store", headers: { "x-department-id": departmentId },
  });
  if (!response.ok) throw new Error("Could not load website link destinations.");
  return response.json() as Promise<T>;
}

async function lookupPages(departmentId: string, q: string, offset: number, signal: AbortSignal) {
  const args = new URLSearchParams({ q, offset: String(offset) });
  const data = await readPageJson<{ pages: PageRow[]; nextOffset: number | null }>(departmentId, "?" + args, signal);
  return { items: data.pages.map(page => ({ id: page.id, name: page.published?.title ?? page.draft.title, draft: !page.published })),
    nextOffset: data.nextOffset };
}

function Lookup({ departmentId, refresh, selected, title, searchLabel, emptyLabel, loader, onSelect, t }: {
  departmentId: string; refresh: number; selected: string; title: string; searchLabel: string; emptyLabel: string;
  loader: ReadLookup; onSelect: (id: string) => void; t: Translate;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(firstSearch);
  const [result, setResult] = useState<{ key: string; search: Search; data: LookupResult | null } | null>(null);
  const key = departmentId + ":" + refresh;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void loader(departmentId, search.q, search.offset, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, search, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, search, data: null });
    });
    return () => controller.abort();
  }, [departmentId, key, loader, open, search]);

  function find() { setSearch({ ...firstSearch, q: query.trim() }); }
  const current = result?.key === key && result.search === search ? result : null;
  const previous = search.history.at(-1);
  const next = current?.data?.nextOffset ?? null;
  return <details className="website-page-header-picker" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t(title)}</summary>
    {open && <>
      <div className="website-page-actions">
        <label>{t(searchLabel)}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)}
          onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); find(); } }} /></label>
        <button type="button" onClick={find}>{t("Search")}</button>
      </div>
      {!current && <p role="status">{t("Loading choices…")}</p>}
      {current && !current.data && <p role="alert">{t("Could not load choices.")} <button type="button" onClick={find}>{t("Retry")}</button></p>}
      {current?.data?.items.length === 0 && <p>{t(emptyLabel)}</p>}
      {!!current?.data?.items.length && <ul className="website-page-header-choices">
        {current.data.items.map(item => <li key={item.id}>
          <button type="button" aria-pressed={selected === item.id} disabled={selected === item.id}
            onClick={() => { onSelect(item.id); setOpen(false); }}>
            <span data-no-translate>{item.name}</span>{item.draft && <small>{t("Draft")}</small>}
          </button>
        </li>)}
      </ul>}
      {(previous !== undefined || next !== null) && <div className="website-page-actions">
        <button type="button" disabled={previous === undefined} onClick={() => setSearch({
          ...search, offset: previous ?? 0, history: search.history.slice(0, -1),
        })}>{t("Previous page")}</button>
        <button type="button" disabled={next === null} onClick={() => setSearch({
          ...search, offset: next ?? 0, history: [...search.history, search.offset],
        })}>{t("Next page")}</button>
      </div>}
    </>}
  </details>;
}

function useVideo(departmentId: string, id: string, refresh: number) {
  const key = departmentId + ":" + id + ":" + refresh;
  const [result, setResult] = useState<{ key: string; data: WebsitePageAsset | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void requestWebsiteAsset<WebsitePageAsset>(departmentId, "/" + encodeURIComponent(id), controller.signal, fileUnavailable).then(data => {
      if (!controller.signal.aborted) setResult({ key, data: data.kind === "video" ? data : null });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, data: null });
    });
    return () => controller.abort();
  }, [departmentId, id, key]);
  return id && result?.key === key ? result : null;
}

function SelectedPage({ scope, id, t }: { scope: Scope; id: string; t: Translate }) {
  const key = scope.departmentId + ":" + id;
  const [result, setResult] = useState<{ key: string; data: PageRow | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void readPageJson<PageRow>(scope.departmentId, "/" + encodeURIComponent(id), controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ key, data });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, data: null });
    });
    return () => controller.abort();
  }, [id, key, scope.departmentId]);
  const current = result?.key === key ? result : null;
  if (!current?.data) return <p role="status">{t(current ? pageUnavailable : "Loading destination page…")}</p>;
  const page = current.data;
  return <p><strong data-no-translate>{page.published?.title ?? page.draft.title}</strong>{!page.published && <> · {t("Draft")}</>}</p>;
}

function ImageSlot({ title, id, scope, refresh, t, change, optional = false }: {
  title: string; id: string | null; scope: Scope; refresh: number; t: Translate; change: (id: string | null) => void; optional?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return <details className="website-page-header-slot" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t(title)}{optional && <> · {t("Optional")}</>}</summary>
    {open && <>
      <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: id ?? "" }} scope={scope} t={t} refresh={refresh}
        onChange={block => { if (block.type === "image") change(block.imageId || null); }} />
      {optional && id && <button type="button" onClick={() => change(null)}>{t("Clear image")}</button>}
    </>}
  </details>;
}

function VideoSlot({ title, id, scope, refresh, t, change, optional = false }: {
  title: string; id: string | null; scope: Scope; refresh: number; t: Translate; change: (id: string | null) => void; optional?: boolean;
}) {
  const current = useVideo(scope.departmentId, id ?? "", refresh);
  return <fieldset className="website-page-header-slot">
    <legend>{t(title)}{optional && <> · {t("Optional")}</>}</legend>
    {id && <p>{current?.data ? <strong data-no-translate>{current.data.title}</strong>
      : t(current ? fileUnavailable : "Loading website file details…")}</p>}
    <Lookup departmentId={scope.departmentId} refresh={refresh} selected={id ?? ""} loader={lookupVideos} title="Choose a hosted MP4 video"
      searchLabel="Search website files" emptyLabel="No MP4 videos on this results page." t={t} onSelect={change} />
    {optional && id && <button type="button" onClick={() => change(null)}>{t("Clear video")}</button>}
  </fieldset>;
}

function SlideFields({ slide, scope, imageRefresh, assetRefresh, t, onChange }: Pick<HeaderProps, "scope" | "imageRefresh" | "assetRefresh" | "t">
  & { slide: HeaderSlide; onChange: (slide: HeaderSlide) => void }) {
  const linkType = slide.link?.type ?? "none";
  return <div className="website-page-header-slide-fields">
    <WebsiteVisibilityFields value={slide.visibility} t={t} onChange={visibility => onChange({ ...slide, visibility })} />
    {slide.type === "image" ? <>
      <ImageSlot title="Header image" id={slide.imageId} scope={scope} refresh={imageRefresh} t={t}
        change={imageId => onChange({ ...slide, imageId: imageId ?? "" })} />
      <ImageSlot title="Mobile header image" id={slide.mobileImageId} optional scope={scope} refresh={imageRefresh} t={t}
        change={mobileImageId => onChange({ ...slide, mobileImageId })} />
    </> : <>
      <VideoSlot title="Header video" id={slide.assetId} scope={scope} refresh={assetRefresh} t={t}
        change={assetId => onChange({ ...slide, assetId: assetId ?? "" })} />
      <VideoSlot title="Mobile header video" id={slide.mobileAssetId} optional scope={scope} refresh={assetRefresh} t={t}
        change={mobileAssetId => onChange({ ...slide, mobileAssetId })} />
      <ImageSlot title="Video poster image" id={slide.posterImageId} optional scope={scope} refresh={imageRefresh} t={t}
        change={posterImageId => onChange({ ...slide, posterImageId })} />
      <ImageSlot title="Mobile video poster image" id={slide.mobilePosterImageId} optional scope={scope} refresh={imageRefresh} t={t}
        change={mobilePosterImageId => onChange({ ...slide, mobilePosterImageId })} />
    </>}
    <label>{t("Slide alternative text")}
      <input maxLength={200} value={slide.alt} onChange={event => onChange({ ...slide, alt: event.target.value })} />
    </label>
    <label>{t("Slide label")}
      <input required={linkType !== "none"} maxLength={120} value={slide.label} onChange={event => onChange({ ...slide, label: event.target.value })} />
    </label>
    <Choice label="Slide link" value={linkType} options={linkTypes} t={t} onChange={type => onChange({
      ...slide, link: type === "none" ? null : type === "page" ? { type, pageId: "" } : type === "native" ? { type, target: null } : { type, href: "" },
    })} />
    {slide.link?.type === "external" && <label>{t("HTTPS destination")}
      <input type="url" pattern="[Hh][Tt][Tt][Pp][Ss]://.+" required maxLength={2000} value={slide.link.href}
        onChange={event => onChange({ ...slide, link: { type: "external", href: event.target.value } })} />
    </label>}
    {slide.link?.type === "native" && <NativeDestination departmentId={scope.departmentId} target={slide.link.target} t={t}
      select={target => onChange({ ...slide, link: { type: "native", target } })} />}
    {slide.link?.type === "page" && <fieldset className="website-page-header-slot">
      <legend>{t("Destination page")}</legend>
      {slide.link.pageId && <SelectedPage scope={scope} id={slide.link.pageId} t={t} />}
      <Lookup departmentId={scope.departmentId} refresh={0} selected={slide.link.pageId} title="Choose a page" searchLabel="Search website pages"
        loader={lookupPages} emptyLabel="No website pages match this search." t={t}
        onSelect={pageId => onChange({ ...slide, link: { type: "page", pageId } })} />
    </fieldset>}
  </div>;
}

export function WebsitePageHeaderFields({ value, scope, imageRefresh, assetRefresh, t, onChange }: HeaderProps
  & { onChange: (value: WebsitePageHeader | null) => void }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const editorId = useId();
  const selected = value ? Math.min(active, value.slides.length - 1) : -1;
  const slide = value?.slides[selected];

  function add(item: HeaderSlide) {
    if (!value || value.slides.length >= maxSlides) return;
    setActive(value.slides.length);
    onChange({ ...value, slides: [...value.slides, item] });
  }

  function remove(index: number) {
    if (!value) return;
    const slides = value.slides.filter((_, position) => index !== position);
    setActive(index < selected ? selected - 1 : Math.min(selected, Math.max(0, slides.length - 1)));
    onChange(slides.length ? { ...value, slides } : null);
  }

  function move(index: number, shift: -1 | 1) {
    if (!value) return;
    const next = index + shift;
    const slides = [...value.slides];
    if (!slides[index] || !slides[next]) return;
    [slides[index], slides[next]] = [slides[next], slides[index]];
    setActive(selected === index ? next : selected === next ? index : selected);
    onChange({ ...value, slides });
  }

  return <details className="website-page-header-fields" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Page header slides")}</summary>
    {open && (!value
      ? <button type="button" onClick={() => { setActive(0); onChange(newHeader()); }}>{t("Enable page header slides")}</button>
      : <>
        <div className="website-page-header-settings">
          <Choice label="Header placement" value={value.placement} options={placements} t={t} onChange={placement => onChange({ ...value, placement })} />
          <Choice label="Header width" value={value.width} options={widths} t={t} onChange={width => onChange({ ...value, width })} />
          <Choice label="Header height" value={value.height} options={heights} t={t} onChange={height => onChange({ ...value, height })} />
          <label>{t("Rotate slides automatically")}
            <input type="checkbox" checked={value.autoplaySeconds !== null}
              onChange={event => onChange({ ...value, autoplaySeconds: event.target.checked ? 8 : null })} />
          </label>
          {value.autoplaySeconds !== null && <label>{t("Seconds between slides")}
            <input type="number" required min={minSeconds} max={maxSeconds} step={1} value={value.autoplaySeconds || ""}
              onChange={event => onChange({ ...value, autoplaySeconds: Number(event.target.value) })} />
          </label>}
        </div>
        <ol className="website-page-header-slide-list" aria-label={t("Header slide order")}>
          {value.slides.map((item, index) => <li key={index}>
            <button type="button" aria-pressed={index === selected} aria-controls={editorId} onClick={() => setActive(index)}>
              {t(item.type === "image" ? "Image slide" : "Video slide")} {index + 1}
              {item.label && <span data-no-translate> · {item.label}</span>}
            </button>
            <div className="website-page-actions">
              <button type="button" disabled={index === 0} aria-label={t("Move slide up") + " " + (index + 1)} onClick={() => move(index, -1)}>{t("Move slide up")}</button>
              <button type="button" disabled={index + 1 === value.slides.length} aria-label={t("Move slide down") + " " + (index + 1)} onClick={() => move(index, 1)}>{t("Move slide down")}</button>
              <button type="button" disabled={value.slides.length >= maxSlides} onClick={() => { setActive(index + 1); onChange({ ...value, slides: [...value.slides.slice(0, index + 1), structuredClone(item), ...value.slides.slice(index + 1)] }); }}>{t("Duplicate element")}</button>
              <button type="button" aria-label={t("Remove slide") + " " + (index + 1)} onClick={() => remove(index)}>{t("Remove slide")}</button>
            </div>
          </li>)}
        </ol>
        <div className="website-page-actions">
          <button type="button" disabled={value.slides.length >= maxSlides} onClick={() => add(newImageSlide())}>{t("Add image slide")}</button>
          <button type="button" disabled={value.slides.length >= maxSlides} onClick={() => add(newVideoSlide())}>{t("Add video slide")}</button>
          <button type="button" onClick={() => onChange(null)}>{t("Remove page header slides")}</button>
        </div>
        {slide && <section id={editorId} aria-label={t("Edit header slide") + " " + (selected + 1)}>
          <SlideFields key={selected + ":" + slide.type} slide={slide} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} t={t}
            onChange={next => onChange({ ...value, slides: value.slides.map((item, index) => index === selected ? next : item) })} />
        </section>}
        {!websitePageHeaderDraftComplete(value) && <p role="status">{t("Choose the main media for every slide and complete any slide links before saving.")}</p>}
      </>)}
  </details>;
}

function HeaderVideoPreview({ id, scope, refresh, t }: { id: string; scope: Scope; refresh: number; t: Translate }) {
  const current = useVideo(scope.departmentId, id, refresh);
  return current?.data ? <WebsitePageAssetPreview asset={current.data} departmentId={scope.departmentId} t={t} />
    : <p role="status">{t(current ? fileUnavailable : "Loading website file details…")}</p>;
}

function HeaderPreviewImage({ id, scope, refresh, t }: { id: string; scope: Scope; refresh: number; t: Translate }) {
  return <WebsitePageImageBlockPreview block={{ type: "image", label: "", imageId: id }} scope={scope} refresh={refresh} t={t} />;
}

type PreviewViewport = "desktop" | "tablet" | "mobile";

export function WebsitePageHeaderPreview({ value, scope, imageRefresh, assetRefresh, t, viewport }: HeaderProps
  & { viewport?: PreviewViewport }) {
  const [localViewport, setLocalViewport] = useState<PreviewViewport>("desktop");
  const activeViewport = viewport ?? localViewport;
  const mobile = activeViewport === "mobile";
  const [active, setActive] = useState(0);
  const index = value ? Math.min(active, value.slides.length - 1) : -1;
  const slide = value?.slides[index];
  if (!value || !slide) return null;
  const imageId = slide.type === "image" && (mobile && slide.mobileImageId || slide.imageId);
  const videoId = slide.type === "video" && (mobile && slide.mobileAssetId || slide.assetId);
  const posterId = slide.type === "video" && (mobile && slide.mobilePosterImageId || slide.posterImageId);
  return <section className="website-page-header-preview" data-placement={value.placement} aria-label={t("Page header preview")}>
    <div className="website-page-header-preview-frame" data-width={value.width} data-height={value.height} data-viewport={activeViewport}>
      {imageId && <HeaderPreviewImage id={imageId} scope={scope} refresh={imageRefresh} t={t} />}
      {posterId && <HeaderPreviewImage id={posterId} scope={scope} refresh={imageRefresh} t={t} />}
      {videoId && <HeaderVideoPreview id={videoId} scope={scope} refresh={assetRefresh} t={t} />}
      {slide.label && <p data-no-translate>{slide.label}</p>}
    </div>
    {(!viewport || value.slides.length > 1) && <div className="website-page-actions">
      {!viewport && <>
        <strong>{t("Page header preview")}</strong>
        <button type="button" aria-pressed={!mobile} onClick={() => setLocalViewport("desktop")}>{t("Desktop")}</button>
        <button type="button" aria-pressed={mobile} onClick={() => setLocalViewport("mobile")}>{t("Mobile")}</button>
      </>}
      {value.slides.length > 1 && <>
        <button type="button" disabled={index === 0} onClick={() => setActive(index - 1)}>{t("Previous slide")}</button>
        <span>{index + 1} / {value.slides.length}</span>
        <button type="button" disabled={index + 1 === value.slides.length} onClick={() => setActive(index + 1)}>{t("Next slide")}</button>
      </>}
    </div>}
  </section>;
}
