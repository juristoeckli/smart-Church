import { useEffect, useState } from "react";
import type { ModuleContext } from "../../module-registry";
import { WebsitePageImageBlockFields, WebsitePageImageBlockPreview } from "./WebsitePageImageBlocks";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget, type WebsiteVisibility } from "@smart-church/contracts";
import { NativeDestination } from "./NativeDestination";
import { WebsiteVisibilityFields, websiteVisibilityReady } from "./WebsiteVisibilityFields";
import "./website-editorial-blocks.css";

type EditorialLink = { type: "page"; pageId: string } | { type: "external"; href: string } | { type: "native"; target: WebsiteNativeContentTarget | null };
type EditorialAction = { label: string; link: EditorialLink };
type EditorialCard = { title: string; text: string; imageId: string | null; action: EditorialAction | null; visibility?: WebsiteVisibility };
type EditorialButton = EditorialAction & { type: "button"; style: "filled" | "outline" };
type TeaserRow = { type: "teaser"; label: string; cards: EditorialCard[] };
type EditorialSlider = { type: "slider"; label: string; autoplaySeconds: number | null; slides: EditorialCard[] };
export type WebsiteEditorialBlock = EditorialButton | TeaserRow | EditorialSlider;

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Props = { block: WebsiteEditorialBlock; scope: Scope; t: Translate; imageRefresh?: number };
type PageChoice = { id: string; draft: { title: string }; published: { title: string } | null };
type PageList = { pages: PageChoice[]; nextOffset: number | null };
type Search = { q: string; offset: number; previous: number[] };

const maxCards = 6;
const maxSlides = 12;
const minSeconds = 3;
const maxSeconds = 30;
const firstSearch: Search = { q: "", offset: 0, previous: [] };

function emptyCard(): EditorialCard {
  return { title: "", text: "", imageId: null, action: null };
}

function emptyAction(): EditorialAction {
  return { label: "", link: { type: "page", pageId: "" } };
}

export const emptyWebsiteButtonBlock: EditorialButton = { type: "button", style: "filled", ...emptyAction() };
export const emptyWebsiteTeaserBlock: TeaserRow = { type: "teaser", label: "", cards: [emptyCard()] };
export const emptyWebsiteSliderBlock: EditorialSlider = { type: "slider", label: "", autoplaySeconds: null, slides: [emptyCard()] };

function actionReady(action: EditorialAction) {
  if (!action.label.trim()) return false;
  if (action.link.type === "page") return Boolean(action.link.pageId);
  if (action.link.type === "native") return Boolean(normalizeWebsiteNativeContentTarget(action.link.target));
  try { return new URL(action.link.href.trim()).protocol === "https:"; }
  catch { return false; }
}

export function websiteEditorialBlockReady(block: WebsiteEditorialBlock) {
  if (block.type === "button") return actionReady(block);
  const entries = block.type === "teaser" ? block.cards : block.slides;
  if (!entries.length) return false;
  if (block.type === "slider" && block.autoplaySeconds !== null &&
    (!Number.isInteger(block.autoplaySeconds) || block.autoplaySeconds < minSeconds || block.autoplaySeconds > maxSeconds)) return false;
  return entries.every(card => (block.type === "teaser" ? Boolean(card.title.trim()) : Boolean(card.title.trim() || card.text.trim() || card.imageId))
    && websiteVisibilityReady(card.visibility) && (!card.action || actionReady(card.action)));
}

async function readPages<T>(departmentId: string, path: string, signal: AbortSignal) {
  const response = await fetch("/api/modules/website-pages/pages" + path, {
    signal, cache: "no-store", headers: { "x-department-id": departmentId },
  });
  if (!response.ok) throw new Error("Could not load website link destinations.");
  return response.json() as Promise<T>;
}

export function PageDestination({ departmentId, pageId, select, t }: {
  departmentId: string; pageId: string; select: (id: string) => void; t: Translate;
}) {
  const [open, setOpen] = useState(!pageId);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(firstSearch);
  const [list, setList] = useState<{ departmentId: string; search: Search; data: PageList | null } | null>(null);
  const [picked, setPicked] = useState<{ key: string; data: PageChoice | null } | null>(null);
  const pickedKey = departmentId + ":" + pageId;
  useEffect(() => {
    if (!pageId) return;
    const controller = new AbortController();
    void readPages<PageChoice>(departmentId, "/" + encodeURIComponent(pageId), controller.signal).then(data => {
      if (!controller.signal.aborted) setPicked({ key: pickedKey, data });
    }).catch(() => {
      if (!controller.signal.aborted) setPicked({ key: pickedKey, data: null });
    });
    return () => controller.abort();
  }, [departmentId, pageId, pickedKey]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void readPages<PageList>(departmentId, "?" + params, controller.signal).then(data => {
      if (!controller.signal.aborted) setList({ departmentId, search, data });
    }).catch(() => {
      if (!controller.signal.aborted) setList({ departmentId, search, data: null });
    });
    return () => controller.abort();
  }, [departmentId, open, search]);

  function find() { setSearch({ ...firstSearch, q: query.trim() }); }
  const current = list?.departmentId === departmentId && list.search === search ? list : null;
  const selected = picked?.key === pickedKey ? picked : null;
  const previous = search.previous.at(-1);
  const next = current?.data?.nextOffset ?? null;

  return <div className="website-editorial-destination">
    {pageId && <p>{selected?.data ? <><strong data-no-translate>{selected.data.published?.title ?? selected.data.draft.title}</strong>
      {!selected.data.published && <> · {t("Draft")}</>}</> : t(selected ? "The selected destination page is unavailable." : "Loading destination page…")}</p>}
    <details open={open} onToggle={event => setOpen(event.currentTarget.open)}>
      <summary>{t("Choose a page")}</summary>
      {open && <>
        <div className="website-page-actions">
          <label>{t("Search website pages")}<input type="search" maxLength={120} value={query}
            onChange={event => setQuery(event.target.value)} onKeyDown={event => {
              if (event.key === "Enter") { event.preventDefault(); find(); }
            }} /></label>
          <button type="button" onClick={find}>{t("Search")}</button>
        </div>
        {!current && <p role="status">{t("Loading choices…")}</p>}
        {current && !current.data && <p role="alert">{t("Could not load website link destinations.")} <button type="button" onClick={find}>{t("Retry")}</button></p>}
        {current?.data?.pages.length === 0 && <p>{t("No website pages match this search.")}</p>}
        {!!current?.data?.pages.length && <ul className="website-editorial-destination-list" aria-label={t("Website pages")}>
          {current.data.pages.map(page => <li key={page.id}>
            <button type="button" aria-pressed={pageId === page.id} disabled={pageId === page.id}
              onClick={() => { select(page.id); setOpen(false); }}>
              <span data-no-translate>{page.published?.title ?? page.draft.title}</span>{!page.published && <small>{t("Draft")}</small>}
            </button>
          </li>)}
        </ul>}
        {(previous !== undefined || next !== null) && <div className="website-page-actions">
          <button type="button" disabled={previous === undefined} onClick={() => setSearch({
            ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1),
          })}>{t("Previous page")}</button>
          <button type="button" disabled={next === null} onClick={() => setSearch({
            ...search, offset: next ?? 0, previous: [...search.previous, search.offset],
          })}>{t("Next page")}</button>
        </div>}
      </>}
    </details>
  </div>;
}

function ActionFields({ value, departmentId, t, change }: {
  value: EditorialAction; departmentId: string; t: Translate; change: (value: EditorialAction) => void;
}) {
  return <>
    <label>{t("Button label")}
      <input maxLength={120} required value={value.label} onChange={event => change({ ...value, label: event.target.value })} />
    </label>
    <label>{t("Link destination type")}
      <select value={value.link.type} onChange={event => change({ ...value, link: event.target.value === "page"
        ? { type: "page", pageId: "" } : event.target.value === "native" ? { type: "native", target: null } : { type: "external", href: "" } })}>
        <option value="page">{t("Website page")}</option><option value="native">{t("Native website content")}</option><option value="external">{t("External HTTPS link")}</option>
      </select>
    </label>
    {value.link.type === "page"
      ? <PageDestination departmentId={departmentId} pageId={value.link.pageId} t={t}
        select={pageId => change({ ...value, link: { type: "page", pageId } })} />
      : value.link.type === "native" ? <NativeDestination departmentId={departmentId} target={value.link.target} t={t}
        select={target => change({ ...value, link: { type: "native", target } })} />
      : <label>{t("HTTPS destination")}
        <input type="url" required pattern="[Hh][Tt][Tt][Pp][Ss]://.+" maxLength={2000} value={value.link.href}
          onChange={event => change({ ...value, link: { type: "external", href: event.target.value } })} />
      </label>}
  </>;
}

function CardFields({ card, teaser, scope, imageRefresh, t, change }: {
  card: EditorialCard; teaser: boolean; scope: Scope; imageRefresh: number; t: Translate; change: (value: EditorialCard) => void;
}) {
  const [imageOpen, setImageOpen] = useState(false);
  return <div className="website-editorial-card-fields">
    <label>{t(teaser ? "Card title" : "Slide title")}
      <input maxLength={120} required={teaser} value={card.title} onChange={event => change({ ...card, title: event.target.value })} />
    </label>
    <label>{t(teaser ? "Card text" : "Slide text")}
      <textarea rows={4} maxLength={4000} value={card.text} onChange={event => change({ ...card, text: event.target.value })} />
    </label>
    <WebsiteVisibilityFields value={card.visibility} t={t} onChange={visibility => change({ ...card, visibility })} />
    <details onToggle={event => setImageOpen(event.currentTarget.open)}>
      <summary>{t(teaser ? "Card image" : "Slide image")} · {t("Optional")}</summary>
      {imageOpen && <>
        <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: card.imageId ?? "" }} scope={scope} t={t}
          refresh={imageRefresh} onChange={block => { if (block.type === "image") change({ ...card, imageId: block.imageId || null }); }} />
        {card.imageId && <button type="button" onClick={() => change({ ...card, imageId: null })}>{t("Clear image")}</button>}
      </>}
    </details>
    <label className="website-editorial-toggle">
      <input type="checkbox" checked={Boolean(card.action)} onChange={event => change({ ...card, action: event.target.checked ? emptyAction() : null })} />
      {t("Show a link button")}
    </label>
    {card.action && <ActionFields value={card.action} departmentId={scope.departmentId} t={t}
      change={action => change({ ...card, action })} />}
  </div>;
}

function DeckFields({ block, scope, imageRefresh, t, onChange }: {
  block: TeaserRow | EditorialSlider; scope: Scope; imageRefresh: number; t: Translate; onChange: (value: WebsiteEditorialBlock) => void;
}) {
  const [active, setActive] = useState(0);
  const teaser = block.type === "teaser";
  const cards = teaser ? block.cards : block.slides;
  const selected = Math.min(active, cards.length - 1);
  const card = cards[selected];
  const max = teaser ? maxCards : maxSlides;
  const itemName = teaser ? "Card" : "Slide";

  function update(next: EditorialCard[]) {
    onChange(teaser ? { ...block, cards: next } : { ...block, slides: next });
  }

  function add() {
    if (cards.length >= max) return;
    setActive(cards.length);
    update([...cards, emptyCard()]);
  }

  function remove(index: number) {
    if (cards.length === 1) return;
    setActive(index < selected ? selected - 1 : Math.min(selected, cards.length - 2));
    update(cards.filter((_, position) => position !== index));
  }

  function move(index: number, direction: -1 | 1) {
    const target = index + direction;
    const next = [...cards];
    if (!next[index] || !next[target]) return;
    [next[index], next[target]] = [next[target], next[index]];
    setActive(selected === index ? target : selected === target ? index : selected);
    update(next);
  }

  return <>
    <label>{t("Section heading")}
      <input maxLength={120} value={block.label} onChange={event => onChange({ ...block, label: event.target.value })} />
    </label>
    {block.type === "slider" && <>
      <label className="website-editorial-toggle">
        <input type="checkbox" checked={block.autoplaySeconds !== null}
          onChange={event => onChange({ ...block, autoplaySeconds: event.target.checked ? 8 : null })} />
        {t("Rotate slides automatically")}
      </label>
      {block.autoplaySeconds !== null && <label>{t("Seconds between slides")}
        <input type="number" min={minSeconds} max={maxSeconds} step={1} required value={block.autoplaySeconds || ""}
          onChange={event => onChange({ ...block, autoplaySeconds: Number(event.target.value) })} />
      </label>}
    </>}
    <ol className="website-editorial-card-order" aria-label={t(teaser ? "Teaser card order" : "Content slide order")}>
      {cards.map((item, index) => <li key={index}>
        <button type="button" aria-pressed={selected === index} onClick={() => setActive(index)}>
          {t(itemName)} {index + 1}{item.title && <span data-no-translate> · {item.title}</span>}
        </button>
        <div className="website-page-actions">
          <button type="button" disabled={index === 0} aria-label={t("Move up") + " " + t(itemName) + " " + (index + 1)} onClick={() => move(index, -1)}>{t("Move up")}</button>
          <button type="button" disabled={index + 1 === cards.length} aria-label={t("Move down") + " " + t(itemName) + " " + (index + 1)} onClick={() => move(index, 1)}>{t("Move down")}</button>
          <button type="button" disabled={cards.length >= max} onClick={() => { setActive(index + 1); update([...cards.slice(0, index + 1), structuredClone(item), ...cards.slice(index + 1)]); }}>{t("Duplicate element")}</button>
          <button type="button" disabled={cards.length === 1} aria-label={t("Remove") + " " + t(itemName) + " " + (index + 1)}
            onClick={() => remove(index)}>{t("Remove")}</button>
        </div>
      </li>)}
    </ol>
    <button type="button" disabled={cards.length >= max} onClick={add}>{t(teaser ? "Add teaser card" : "Add content slide")}</button>
    {card && <CardFields key={selected} card={card} teaser={teaser} scope={scope} imageRefresh={imageRefresh} t={t}
      change={next => update(cards.map((item, index) => selected === index ? next : item))} />}
    {!websiteEditorialBlockReady(block) && <p role="status">{t(teaser
      ? "Provide a title for every card and complete each button destination."
      : "Add content to every slide and complete each button destination before saving.")}</p>}
  </>;
}

export function WebsiteEditorialBlockFields({ block, scope, imageRefresh = 0, t, onChange }: Props & { onChange: (value: WebsiteEditorialBlock) => void }) {
  return <div className="website-editorial-fields">
    {block.type === "button" ? <>
      <ActionFields value={block} departmentId={scope.departmentId} t={t} change={action => onChange({ ...block, ...action })} />
      <label>{t("Button style")}
        <select value={block.style} onChange={event => onChange({ ...block, style: event.target.value === "outline" ? "outline" : "filled" })}>
          <option value="filled">{t("Filled button")}</option><option value="outline">{t("Outlined button")}</option>
        </select>
      </label>
      {!websiteEditorialBlockReady(block) && <p role="status">{t("Enter a button label and choose a destination.")}</p>}
    </> : <DeckFields block={block} scope={scope} imageRefresh={imageRefresh} t={t} onChange={onChange} />}
  </div>;
}

function ButtonPreview({ label, style = "filled" }: { label: string; style?: EditorialButton["style"] }) {
  return label.trim() && <span className="website-editorial-button-preview" data-style={style} data-no-translate>{label}</span>;
}

function CardPreview({ card, scope, refresh, slider = false, t }: {
  card: EditorialCard; scope: Scope; refresh: number; slider?: boolean; t: Translate;
}) {
  const body = card.title || card.text || card.action?.label;
  return <article className="website-editorial-card-preview" data-columns={slider && card.imageId && body ? "split" : "single"}>
    {card.imageId && <WebsitePageImageBlockPreview block={{ type: "image", label: "", imageId: card.imageId }}
      scope={scope} t={t} refresh={refresh} />}
    {body && <div className="website-editorial-card-copy">
      {card.title && <h4 data-no-translate>{card.title}</h4>}
      {card.text && <p data-no-translate>{card.text}</p>}
      {card.action && <ButtonPreview label={card.action.label} style="outline" />}
    </div>}
  </article>;
}

function SliderPreview({ block, scope, imageRefresh, t }: {
  block: EditorialSlider; scope: Scope; imageRefresh: number; t: Translate;
}) {
  const [active, setActive] = useState(0);
  const index = Math.min(active, block.slides.length - 1);
  const slide = block.slides[index];
  if (!slide) return null;
  return <section className="block website-editorial-slider-preview" aria-label={t("Content slider")}>
    {block.label && <h3 data-no-translate>{block.label}</h3>}
    <CardPreview key={index} card={slide} scope={scope} refresh={imageRefresh} t={t} slider />
    {block.slides.length > 1 && <div className="website-page-actions">
      <button type="button" disabled={index === 0} onClick={() => setActive(index - 1)}>{t("Previous slide")}</button>
      <span role="status">{index + 1} / {block.slides.length}</span>
      <button type="button" disabled={index + 1 === block.slides.length} onClick={() => setActive(index + 1)}>{t("Next slide")}</button>
    </div>}
  </section>;
}

export function WebsiteEditorialBlockPreview({ block, scope, imageRefresh = 0, t }: Props) {
  if (block.type === "button") return <p className="block"><ButtonPreview label={block.label} style={block.style} /></p>;
  if (block.type === "slider") return <SliderPreview block={block} scope={scope} imageRefresh={imageRefresh} t={t} />;
  return <section className="block website-editorial-teaser-preview" aria-label={t("Teaser card row")}>
    {block.label && <h3 data-no-translate>{block.label}</h3>}
    <div className="website-editorial-teaser-cards">
      {block.cards.map((card, index) => <CardPreview key={index} card={card} scope={scope} refresh={imageRefresh} t={t} />)}
    </div>
  </section>;
}
