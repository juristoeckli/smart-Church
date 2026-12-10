import { useEffect, useRef, useState, type FormEvent } from "react";
import { translateModuleText, type ModuleContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import "./website-pages.css";

type Block = { type: "text"; text: string } | { type: "link"; label: string; href: string }
  | { type: "page"; label: string; pageId: string }
  | { type: "people"; label: string; sectionId: string };
type SectionChoice = { id: string; title: string };
type Content = {
  title: string; subtitle: string; layout: "standard" | "portal"; parentId: string | null;
  showInNavigation: boolean; navigationLabel: string; sortOrder: number; blocks: Block[];
};
type Page = { id: string; slug: string; revision: number; draft: Content; published: Content | null;
  publishedAt: string | null; publishedPath: string | null };
type Summary = Omit<Page, "draft" | "published"> & { draft: Omit<Content, "blocks">; published: Omit<Content, "blocks"> | null };
type Site = { siteId: string | null; title: string; enabled: boolean; homePageId: string | null; revision: number };
type List = { pages: Summary[]; nextOffset: number | null };
type Mutation = { method: "PUT" | "POST" | "DELETE"; body: object };
type Editor = { page: Page | null; slug: string; content: Content };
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
const emptyLink: Block = { type: "link", label: "", href: "" };
const emptyPage: Block = { type: "page", label: "", pageId: "" };
const emptyPeople: Block = { type: "people", label: "", sectionId: "" };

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

function BlocksEditor({ values, choices, people, onPeopleSearch, onChange, t }: {
  values: Block[]; choices: Summary[]; people: SectionChoice[]; onPeopleSearch: (query: string) => void;
  onChange: (value: Block[]) => void; t: Translate;
}) {
  const [peopleQuery, setPeopleQuery] = useState("");
  function update(index: number, value: Block) {
    onChange(values.map((block, position) => position === index ? value : block));
  }
  function move(index: number, direction: -1 | 1) {
    const next = [...values];
    [next[index], next[index + direction]] = [next[index + direction], next[index]];
    onChange(next);
  }
  return <section className="website-pages-block-form">
    <h3>{t("Page content")}</h3>
    {values.some(block => block.type === "people") && <div className="website-page-actions">
      <label>{t("Search People sections")}<input type="search" maxLength={120} value={peopleQuery}
        onChange={event => setPeopleQuery(event.target.value)} /></label>
      <button type="button" onClick={() => onPeopleSearch(peopleQuery.trim())}>{t("Search")}</button>
    </div>}
    {values.map((block, index) => <fieldset key={index}>
      <legend>{t(block.type === "text" ? "Text block" : block.type === "link" ? "Link block" : block.type === "people" ? "People section block" : "Page link block")}</legend>
      {block.type === "text" ? <label>{t("Text")}
        <textarea rows={4} value={block.text} maxLength={4000} onChange={event => update(index, { ...block, text: event.target.value })} />
      </label> : <>
        <label>{t(block.type === "people" ? "Section heading" : "Link label")}<input maxLength={120} value={block.label} onChange={event => update(index, { ...block, label: event.target.value })} /></label>
        {block.type === "link" ? <label>{t("HTTPS link address")}<input maxLength={2000} value={block.href}
          onChange={event => update(index, { ...block, href: event.target.value })} /></label>
          : block.type === "people" ? <label>{t("Published People section")}
            <select value={block.sectionId} onChange={event => update(index, { ...block, sectionId: event.target.value })}>
              <option value="">{t("Choose a People section")}</option>
              {block.sectionId && !people.some(section => section.id === block.sectionId) && <option value={block.sectionId}>{t("Unavailable People section")}</option>}
              {people.map(section => <option key={section.id} value={section.id} data-no-translate>{section.title}</option>)}
            </select></label>
          : <label>{t("Destination page")}<select value={block.pageId} onChange={event => update(index, { ...block, pageId: event.target.value })}>
            <option value="">{t("Choose a page")}</option>
            {block.pageId && !choices.some(page => page.id === block.pageId) && <option value={block.pageId}>{t("Selected page")}</option>}
            {choices.map(page => <option key={page.id} value={page.id} data-no-translate>{page.draft.title}</option>)}
          </select></label>}
      </>}
      <div className="website-page-actions">
        <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>{t("Move up")}</button>
        <button type="button" disabled={index + 1 === values.length} onClick={() => move(index, 1)}>{t("Move down")}</button>
        <button type="button" onClick={() => onChange(values.filter((_, position) => position !== index))}>{t("Remove block")}</button>
      </div>
    </fieldset>)}
    <div className="website-page-actions">
      <button type="button" disabled={values.length >= 60} onClick={() => onChange([...values, emptyText])}>{t("Add text")}</button>
      <button type="button" disabled={values.length >= 60} onClick={() => onChange([...values, emptyLink])}>{t("Add link")}</button>
      <button type="button" disabled={values.length >= 60} onClick={() => onChange([...values, emptyPage])}>{t("Link to a page")}</button>
      <button type="button" disabled={values.length >= 60 || !people.length} onClick={() => onChange([...values, emptyPeople])}>{t("Add People section")}</button>
    </div>
  </section>;
}

type PeoplePreview = { title: string; cards: Array<{ firstName: string; lastName: string; roleTitle: string; description: string;
  email: string | null; phone: string | null; portrait: { href: string; altText: string; credit: string } | null }> };
function PeopleBlockPreview({ sectionId, label, scope, t }: { sectionId: string; label: string; scope: Context; t: Translate }) {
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
    </article>)}
  </section>;
}

function Preview({ content, scope, t }: { content: Content; scope: Context; t: Translate }) {
  const [viewport, setViewport] = useState("desktop");
  return <section className="website-pages-preview" aria-label={t("Live draft preview")}>
    <header><h3>{t("Live draft preview")}</h3><label>{t("Preview width")}
      <select value={viewport} onChange={event => setViewport(event.target.value)}>
        <option value="desktop">{t("Desktop")}</option><option value="tablet">{t("Tablet")}</option><option value="mobile">{t("Mobile")}</option>
      </select>
    </label></header>
    <article className={"website-pages-preview-frame " + viewport}>
      <h2 data-no-translate>{content.title || t("Untitled page")}</h2>
      {content.subtitle && <p data-no-translate>{content.subtitle}</p>}
      <div className={"website-page-blocks " + content.layout}>
        {content.blocks.map((block, index) => {
          if (block.type === "text") return <p key={index} data-no-translate>{block.text}</p>;
          if (block.type === "people") return <PeopleBlockPreview key={index} sectionId={block.sectionId} label={block.label} scope={scope} t={t} />;
          const href = block.type === "link" ? freezeLink(block.href) : null;
          return href ? <a key={index} href={href} target="_blank" rel="noopener noreferrer" data-no-translate>{block.label}</a>
            : <span key={index} data-no-translate>{block.label}</span>;
        })}
      </div>
    </article>
  </section>;
}

function WebsitePagesLocation(scope: Context) {
  const { departmentId, csrfToken, language } = scope;
  const t = (value: string) => translateModuleText(value, translation, language);
  const [site, setSite] = useState<Site | null>(null);
  const [settings, setSettings] = useState<Site | null>(null);
  const [pages, setPages] = useState<List | null>(null);
  const [people, setPeople] = useState<SectionChoice[]>([]);
  const [peopleQuery, setPeopleQuery] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copySlug, setCopySlug] = useState<string | null>(null);
  const [search, setSearch] = useState({ q: "", offset: 0, previous: [] as number[] });
  const [query, setQuery] = useState("");
  const [reload, setReload] = useState(0);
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
    if (!editor) return;
    const { page, content, slug } = editor;
    const draft = { ...content, title: content.title.trim(), subtitle: content.subtitle.trim(), navigationLabel: content.navigationLabel.trim() };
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
  const dirty = Boolean(current && (!page || JSON.stringify(current) !== JSON.stringify(page.draft)));
  const pagesForLinks = known.filter(item => item.id !== page?.id);
  const next = pages?.nextOffset;
  const previous = search.previous.at(-1);
  const liveHref = site?.siteId && site.enabled && page?.publishedPath ? publicBase + site.siteId + page.publishedPath : null;

  function edit(changes: Partial<Content>) {
    setEditor(value => value && ({ ...value, content: { ...value.content, ...changes } }));
  }

  return <main className="module-page website-pages">
    <header className="module-header"><div><h1>{t("Website Pages")}</h1></div></header>
    {status && <p role="status">{t(status)}</p>}
    {error && <div><p className="module-error" role="alert">{t(error)}</p>
      <button type="button" disabled={busy} onClick={() => {
        setSettings(null); setEditor(null); setCopySlug(null); setDeleting(false); setError(""); setReload(value => value + 1);
      }}>{t("Reload Website Pages")}</button>
    </div>}
    {settings && site && <details className="module-card">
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
            <label>{t("Page layout")}<select value={current.layout} onChange={event => edit({ layout: event.target.value === "portal" ? "portal" : "standard" })}>
              <option value="standard">{t("Standard page")}</option><option value="portal">{t("Portal page")}</option>
            </select></label>
            <label>{t("Parent page")}<select value={current.parentId ?? ""} onChange={event => edit({ parentId: event.target.value || null })}>
              <option value="">{t("No parent page")}</option>
              {current.parentId && !pagesForLinks.some(item => item.id === current.parentId) && <option value={current.parentId}>{t("Selected page")}</option>}
              {pagesForLinks.map(item => <option key={item.id} value={item.id} data-no-translate>{item.draft.title}</option>)}
            </select></label>
            <label><input type="checkbox" checked={current.showInNavigation} onChange={event => edit({ showInNavigation: event.target.checked })} /> {t("Show in navigation")}</label>
            <label>{t("Navigation label")}<input maxLength={100} value={current.navigationLabel} onChange={event => edit({ navigationLabel: event.target.value })} /></label>
            <label>{t("Navigation order")}<input type="number" min={0} max={10_000} value={current.sortOrder}
              onChange={event => edit({ sortOrder: Number(event.target.value) })} /></label>
            <BlocksEditor values={current.blocks} choices={pagesForLinks} people={people} onPeopleSearch={setPeopleQuery} onChange={blocks => edit({ blocks })} t={t} />
            <button className="button button-primary" type="submit" disabled={!dirty}>{t("Save page draft")}</button>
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
        <Preview content={current} scope={scope} t={t} />
      </section>}
    </div>
  </main>;
}

export function WebsitePagesModule(context: ModuleContext) {
  return <WebsitePagesLocation key={context.departmentId + ":" + context.accountId} {...context} />;
}
