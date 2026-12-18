import { useEffect, useRef, useState, type FormEvent } from "react";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget } from "@smart-church/contracts";
import { NativeDestination } from "./NativeDestination";
import "./website-site-layout.css";

type Tone = "canvas" | "panel" | "accent";
type LinkFields = { label: string; style: "link" | "button" };
type SiteLink = LinkFields & ({ kind: "page"; pageId: string } | { kind: "external"; href: string } | { kind: "native"; target: WebsiteNativeContentTarget | null });
type LinkList = "headerActions" | "footerLinks";
type SiteLayout = {
  revision: number; headerLayout: "stacked" | "inline" | "centered";
  headerTone: Tone; footerTone: Tone; stickyHeader: boolean; showHomeLink: boolean;
  showHeaderLogo: boolean; showFooterLogo: boolean; footerDisplay: "standard" | "expanded";
  footerText: string; backToTop: boolean; headerActions: SiteLink[]; footerLinks: SiteLink[];
};
type Pages = { pages: { id: string; draft: { title: string }; published: { title: string } | null }[]; nextOffset: number | null };
type Translate = (value: string) => string;
type Props = { departmentId: string; csrfToken: string; publicEnabled?: boolean; t: Translate; onChanged?: () => void };

const base = "/api/modules/website-pages";
const failedLoad = "Could not load website layout settings.";
const failedSave = "Could not save website layout settings.";
const failedPages = "Could not load website link destinations.";
const positions = { stacked: "Navigation below the site title", inline: "Navigation beside the site title", centered: "Centered header" } as const;
const tones = { canvas: "Page background", panel: "Card background", accent: "Accent colour" } as const;
const footerModes = { standard: "Standard", expanded: "Expanded footer" } as const;
const switches = {
  stickyHeader: "Keep the header visible while scrolling", showHomeLink: "Show a Home link in navigation",
  showHeaderLogo: "Show the header logo", showFooterLogo: "Show the footer logo", backToTop: "Show Back to top",
} as const;
const listConfig = { headerActions: { title: "Header actions", add: "Add header action", max: 4 },
  footerLinks: { title: "Footer links", add: "Add footer link", max: 12 } } as const;

async function call<T>(departmentId: string, path: string, signal: AbortSignal, fallback: string,
  mutation?: { csrfToken: string; value: SiteLayout }) {
  const body = mutation ? { ...mutation.value, revision: undefined, expectedRevision: mutation.value.revision } : null;
  const response = await fetch(base + path, { signal, cache: "no-store", headers: {
    "x-department-id": departmentId, ...(mutation && { "x-csrf-token": mutation.csrfToken, "content-type": "application/json" }),
  }, ...(mutation && { method: "PUT", body: JSON.stringify(body) }) });
  const data = await response.json().catch(() => null) as (T & { error?: string }) | null;
  if (!response.ok || !data) throw new Error(data?.error ?? fallback);
  return data;
}

function Choice<K extends string>({ label, value, options, onChange, t }: {
  label: string; value: K; options: Record<K, string>; onChange: (value: K) => void; t: Translate;
}) {
  return <label>{t(label)}
    <select value={value} onChange={event => onChange(event.target.value as K)}>
      {Object.entries<string>(options).map(([key, text]) => <option key={key} value={key}>{t(text)}</option>)}
    </select>
  </label>;
}

function LinkEditor({ link, choices, departmentId, update, t }: {
  link: SiteLink; choices: Pages["pages"]; departmentId: string; update: (value: SiteLink) => void; t: Translate;
}) {
  return <>
    <label>{t("Link label")}<input required maxLength={120} value={link.label} onChange={event => update({ ...link, label: event.target.value })} /></label>
    <Choice label="Link destination type" value={link.kind} options={{ page: "Website page", native: "Native website content", external: "External HTTPS link" }} t={t}
      onChange={kind => update(kind === "page" ? { kind, label: link.label, style: link.style, pageId: "" }
        : kind === "native" ? { kind, label: link.label, style: link.style, target: null } : { kind, label: link.label, style: link.style, href: "" })} />
    {link.kind === "page" ? <label>{t("Destination page")}
      <select required value={link.pageId} onChange={event => update({ ...link, pageId: event.target.value })}>
        <option value="">{t("Choose a page")}</option>
        {link.pageId && !choices.some(page => page.id === link.pageId) && <option value={link.pageId}>{t("Selected page")}</option>}
        {choices.map(page => <option key={page.id} value={page.id} data-no-translate>
          {page.published?.title ?? page.draft.title}{page.published ? "" : " (" + t("Draft") + ")"}
        </option>)}
      </select>
    </label> : link.kind === "native" ? <NativeDestination departmentId={departmentId} target={link.target} t={t}
      select={target => update({ ...link, target })} /> : <label>{t("HTTPS destination")}<input type="url" required maxLength={2000} value={link.href}
      onChange={event => update({ ...link, href: event.target.value })} /></label>}
    <Choice label="Link style" value={link.style} options={{ link: "Text link", button: "Button" }} t={t}
      onChange={style => update({ ...link, style })} />
  </>;
}

export function WebsiteSiteLayout({ departmentId, csrfToken, publicEnabled, t, onChanged }: Props) {
  const [started, setStarted] = useState(false);
  const [reload, setReload] = useState(0);
  const [saved, setSaved] = useState<SiteLayout | null>(null);
  const [draft, setDraft] = useState<SiteLayout | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState({ query: "", offset: 0, previous: [] as number[] });
  const [query, setQuery] = useState("");
  const [pages, setPages] = useState<Pages | null>(null);
  const [pagesError, setPagesError] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const needsPages = Boolean(draft && [...draft.headerActions, ...draft.footerLinks].some(link => link.kind === "page"));

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setSaved(null); setDraft(null); setError(""); setNotice(""); setBusy(false);
    void call<SiteLayout>(departmentId, "/site-layout", controller.signal, failedLoad).then(value => {
      if (!controller.signal.aborted) { setSaved(value); setDraft(value); }
    }).catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : failedLoad); });
    return () => controller.abort();
  }, [departmentId, reload, started]);

  useEffect(() => {
    if (!needsPages) return;
    const controller = new AbortController();
    setPages(null); setPagesError(false);
    const args = new URLSearchParams({ q: search.query, offset: String(search.offset) });
    void call<Pages>(departmentId, "/pages?" + args, controller.signal, failedPages).then(value => {
      if (!controller.signal.aborted) setPages(value);
    }).catch(() => { if (!controller.signal.aborted) setPagesError(true); });
    return () => controller.abort();
  }, [departmentId, needsPages, search]);

  useEffect(() => () => pending.current?.abort(), [departmentId]);

  function update(patch: Partial<SiteLayout>) {
    setNotice("");
    setDraft(value => value ? { ...value, ...patch } : value);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || pending.current || [...draft.headerActions, ...draft.footerLinks].some(link => link.kind === "native" && !normalizeWebsiteNativeContentTarget(link.target))) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const value = await call<SiteLayout>(departmentId, "/site-layout", controller.signal, failedSave, { csrfToken, value: draft });
      if (!controller.signal.aborted) { setSaved(value); setDraft(value); setNotice("Website layout saved."); onChanged?.(); }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : failedSave);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function changeLink(list: LinkList, index: number, value: SiteLink) {
    if (draft) update({ [list]: draft[list].map((link, position) => position === index ? value : link) });
  }

  function move(list: LinkList, index: number, delta: -1 | 1) {
    if (!draft) return;
    const listValues = [...draft[list]];
    [listValues[index], listValues[index + delta]] = [listValues[index + delta]!, listValues[index]!];
    update({ [list]: listValues });
  }

  function findPages() { setSearch({ query: query.trim(), offset: 0, previous: [] }); }

  return <details className="module-card website-layout-settings" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{t("Website header and footer")}</summary>
    {started && !draft && !error && <p role="status">{t("Loading website layout…")}</p>}
    {error && <p role="alert">{t(error)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Reload layout settings")}</button></p>}
    {notice && <p role="status">{t(notice)}</p>}
    {draft && <form onSubmit={save}>
      <fieldset disabled={busy}>
        <div className="website-layout-options">
          <Choice label="Header layout" value={draft.headerLayout} options={positions} t={t} onChange={headerLayout => update({ headerLayout })} />
          <Choice label="Header colours" value={draft.headerTone} options={tones} t={t} onChange={headerTone => update({ headerTone })} />
          <Choice label="Footer colours" value={draft.footerTone} options={tones} t={t} onChange={footerTone => update({ footerTone })} />
          <Choice label="Footer display" value={draft.footerDisplay} options={footerModes} t={t} onChange={footerDisplay => update({ footerDisplay })} />
        </div>
        {Object.entries(switches).map(([key, label]) => <label key={key}><input type="checkbox"
          checked={draft[key as keyof typeof switches]} onChange={event => update({ [key]: event.target.checked })} /> {t(label)}</label>)}
        {draft.footerDisplay === "expanded" && <label>{t("Footer text")}
          <textarea rows={4} maxLength={4000} value={draft.footerText} onChange={event => update({ footerText: event.target.value })} />
        </label>}
        {needsPages && <div className="website-page-actions">
          <label>{t("Find website link destinations")}<input type="search" maxLength={120} value={query}
            onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); findPages(); } }} /></label>
          <button type="button" onClick={findPages}>{t("Search")}</button>
          {search.previous.length > 0 && <button type="button" onClick={() => setSearch({
            ...search, offset: search.previous.at(-1) ?? 0, previous: search.previous.slice(0, -1),
          })}>{t("Previous page")}</button>}
          {pages?.nextOffset != null && <button type="button" onClick={() => setSearch({
            ...search, offset: pages.nextOffset ?? 0, previous: [...search.previous, search.offset],
          })}>{t("Next page")}</button>}
          {pagesError && <span role="alert">{t(failedPages)}</span>}
        </div>}
        {(Object.keys(listConfig) as LinkList[]).map(list => <fieldset key={list}>
          <legend>{t(listConfig[list].title)}</legend>
          {draft[list].map((link, index) => <fieldset key={index} className="website-layout-link">
            <legend>{t(list === "headerActions" ? "Header action" : "Footer link")} {index + 1}</legend>
            <LinkEditor link={link} choices={pages?.pages ?? []} departmentId={departmentId} update={next => changeLink(list, index, next)} t={t} />
            <div className="website-page-actions">
              <button type="button" disabled={index === 0} onClick={() => move(list, index, -1)}>{t("Move up")}</button>
              <button type="button" disabled={index === draft[list].length - 1} onClick={() => move(list, index, 1)}>{t("Move down")}</button>
              <button type="button" onClick={() => update({ [list]: draft[list].filter((_, position) => position !== index) })}>{t("Remove link")}</button>
            </div>
          </fieldset>)}
          <button type="button" disabled={draft[list].length >= listConfig[list].max} onClick={() => update({ [list]: [
            ...draft[list], { kind: "page", pageId: "", label: "", style: list === "headerActions" ? "button" : "link" },
          ] })}>{t(listConfig[list].add)}</button>
        </fieldset>)}
        <div className="website-page-actions">
          <button type="submit" disabled={JSON.stringify(draft) === JSON.stringify(saved) || [...draft.headerActions, ...draft.footerLinks].some(link => link.kind === "native" && !normalizeWebsiteNativeContentTarget(link.target))}>{t("Save website layout")}</button>
          <span>{t(publicEnabled ? "Changes apply to the public website when saved." : "Changes apply when the public website is enabled.")}</span>
        </div>
      </fieldset>
    </form>}
  </details>;
}
