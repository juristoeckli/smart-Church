import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WebsiteSidebarSelection } from "@smart-church/contracts";
import type { ModuleContext } from "../../module-registry";
import { WebsitePageHeaderFields, WebsitePageHeaderPreview, websitePageHeaderDraftComplete, type WebsitePageHeader } from "./WebsitePageHeaderFields";
import { WebsitePageSidebarFields, type SidebarLibraryData } from "./WebsiteSidebarLibrary";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Mutation = { method: "PUT" | "POST" | "DELETE"; body: object };
type Family = "calendar" | "groups" | "news";
type Kind = "calendar-imported" | "calendar-manual" | "group-linked" | "group-manual" | "news-imported" | "news-manual";
type Choice = { kind: Kind; id: string; title: string; unavailable?: true };
type Description<Block> = { mode: "append" | "replace"; blocks: Block[] };
type Presentation<Block> = { sidebar?: WebsiteSidebarSelection; header?: WebsitePageHeader; description?: Description<Block>; slug?: string };
type Row<Block> = { kind: Kind; id: string; revision: number; draft: Presentation<Block>; published: Presentation<Block> | null; publishedAt: string | null; available?: boolean };
type Editor<Block> = { choice: Choice; row: Row<Block>; draft: Presentation<Block> };
type Search = { q: string; offset: number; previous: number[] };
type List = { items: Choice[]; nextOffset: number | null };

const startSearch: Search = { q: "", offset: 0, previous: [] };
const families = { calendar: "Calendar", groups: "Groups", news: "News" } as const;
const kinds: Record<Kind, string> = {
  "calendar-imported": "Imported appointment", "calendar-manual": "Standalone appointment",
  "group-linked": "Linked group", "group-manual": "Standalone group",
  "news-imported": "Imported news item", "news-manual": "Standalone news article",
};

function equalPresentation<Block>(a: Presentation<Block>, b: Presentation<Block>) {
  return JSON.stringify(a.sidebar ?? null) === JSON.stringify(b.sidebar ?? null)
    && JSON.stringify(a.header ?? null) === JSON.stringify(b.header ?? null)
    && JSON.stringify(a.description ?? null) === JSON.stringify(b.description ?? null)
    && (a.slug ?? "") === (b.slug ?? "");
}

function validNativeSlug(value: string | undefined) {
  return !value || (value.length <= 80 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value));
}

function descriptionModeLabel(mode: "append" | "replace" | "source") {
  return mode === "append" ? "Append website content" : mode === "replace" ? "Replace source description" : "Use source description";
}

function summary<Block>(presentation: Presentation<Block>, t: Translate): ReactNode {
  const mode = presentation.sidebar?.mode ?? "inherit";
  return <>{t(mode === "inherit" ? "Use website default sidebar" : mode === "hidden" ? "Hide sidebar" : "Choose custom sidebar content")}
    {" · "}{presentation.header ? t("Page header slides") : t("No header slides")}
    {" · "}{t(descriptionModeLabel(presentation.description?.mode ?? "source"))}</>;
}

export function WebsiteNativeContentPresentation<Block>({ scope, data, imageRefresh, assetRefresh, request, t, siteId, publicEnabled, blocksReady, renderDescriptionEditor, renderDescriptionPreview }: {
  scope: Scope; data: SidebarLibraryData<Block> | null; imageRefresh: number; assetRefresh: number; t: Translate;
  siteId?: string | null; publicEnabled?: boolean;
  request: <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
  blocksReady: (blocks: Block[]) => boolean;
  renderDescriptionEditor: (blocks: Block[], update: (blocks: Block[]) => void) => ReactNode;
  renderDescriptionPreview: (blocks: Block[]) => ReactNode;
}) {
  const { departmentId, csrfToken, language } = scope;
  const [open, setOpen] = useState(false);
  const [family, setFamily] = useState<Family>("calendar");
  const [query, setQuery] = useState("");
  const [savedOnly, setSavedOnly] = useState(false);
  const [search, setSearch] = useState<Search>(startSearch);
  const [list, setList] = useState<List | null>(null);
  const [listError, setListError] = useState("");
  const [reload, setReload] = useState(0);
  const [editor, setEditor] = useState<Editor<Block> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const active = useRef<AbortController | null>(null);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setList(null); setListError("");
    const params = new URLSearchParams({ family, offset: String(search.offset), ...(!savedOnly && { q: search.q }) });
    void request<List>({ departmentId, csrfToken, language }, "/native-content" + (savedOnly ? "/saved" : "") + "?" + params, controller.signal)
      .then(result => { if (!controller.signal.aborted) setList(result); })
      .catch(reason => {
        if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : "Could not load website content.");
      });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, open, family, savedOnly, search, reload, request]);
  useEffect(() => () => active.current?.abort(), []);

  const dirty = Boolean(editor && !equalPresentation(editor.draft, editor.row.draft));
  const ready = Boolean(editor && (editor.draft.sidebar?.mode !== "custom" || editor.draft.sidebar.entries.length > 0)
    && validNativeSlug(editor.draft.slug)
    && websitePageHeaderDraftComplete(editor.draft.header)
    && (!editor.draft.description || blocksReady(editor.draft.description.blocks)));
  async function operate(choice: Choice, action?: "save" | "publish" | "withdraw" | "delete") {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(""); setStatus("");
    try {
      const path = "/native-content/" + choice.kind + "/" + choice.id;
      const mutation: Mutation | undefined = action && editor
        ? { method: action === "save" ? "PUT" : action === "delete" ? "DELETE" : "POST", body: { expectedRevision: editor.row.revision,
          ...(action === "save" ? { draft: editor.draft } : {}) } } : undefined;
      const row = await request<Row<Block>>(scope, path + (action === "publish" || action === "withdraw" ? "/" + action : ""), controller.signal, mutation);
      if (!controller.signal.aborted) {
        if (action === "delete") {
          setEditor(null); setStatus("Content presentation reset."); setReload(value => value + 1);
        } else {
          setEditor({ choice: { ...choice, unavailable: row.available === false ? true : undefined }, row, draft: row.draft });
          if (action) {
            setStatus(action === "save" ? "Content presentation draft saved." : action === "publish" ? "Content presentation published." : "Content presentation withdrawn.");
            if (savedOnly) setReload(value => value + 1);
          }
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update content presentation.");
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function choose(choice: Choice) {
    if (dirty && !window.confirm(t("Discard unsaved presentation changes?"))) return;
    void operate(choice);
  }
  function update(changes: Partial<Presentation<Block>>) {
    setEditor(value => value && ({ ...value, draft: { ...value.draft, ...changes } }));
  }
  const previous = search.previous.at(-1);
  return <details className="module-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Content presentation")}</summary>
    {open && <>
      <form className="website-page-actions" onSubmit={event => { event.preventDefault(); setSearch({ q: query.trim(), offset: 0, previous: [] }); }}>
        <label>{t("Content type")}<select value={family} onChange={event => {
          setFamily(event.target.value as Family); setQuery(""); setSearch(startSearch);
        }}>{Object.entries(families).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
        <label className="website-page-people-contact-toggle"><input type="checkbox" checked={savedOnly} onChange={event => {
          setSavedOnly(event.target.checked); setQuery(""); setSearch(startSearch);
        }} />{t("Saved presentations only")}</label>
        {!savedOnly && <><label>{t("Search website content")}<input type="search" value={query} maxLength={120} onChange={event => setQuery(event.target.value)} /></label>
          <button type="submit">{t("Search")}</button></>}
      </form>
      {listError && <><p role="alert" className="module-error">{t(listError)}</p><button type="button" onClick={() => setReload(value => value + 1)}>{t("Reload")}</button></>}
      {!listError && !list && <p role="status">{t("Loading website content…")}</p>}
      {list && <>
        {list.items.length ? <aside aria-label={t("Website content")}><ul>{list.items.map(choice =>
          <li key={choice.kind + choice.id}><button type="button" disabled={busy} aria-pressed={editor?.choice.kind === choice.kind && editor.choice.id === choice.id}
            onClick={() => choose(choice)}><span data-no-translate>{choice.title}</span> · {t(kinds[choice.kind])}{choice.unavailable && " · " + t("Unavailable content")}</button></li>)}</ul></aside>
          : <p>{t("No website content matches this search.")}</p>}
        <div className="website-page-actions">
          <button type="button" disabled={previous === undefined} onClick={() => previous !== undefined && setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) })}>{t("Previous")}</button>
          <button type="button" disabled={list.nextOffset === null} onClick={() => list.nextOffset !== null && setSearch({ ...search, offset: list.nextOffset, previous: [...search.previous, search.offset] })}>{t("Next")}</button>
        </div>
      </>}
      {error && <p role="alert" className="module-error">{t(error)}</p>}
      {status && <p role="status">{t(status)}</p>}
      {editor && <section className="website-pages-edit-region" aria-label={t("Edit content presentation")} key={editor.choice.kind + editor.choice.id}>
        <h3 data-no-translate>{editor.choice.title}</h3>
        <p>{t(kinds[editor.choice.kind])}</p>
        <p><strong>{t("Published presentation")}</strong>{" · "}{editor.row.published ? summary(editor.row.published, t) : t("Website default presentation")}</p>
        <p><strong>{t("Saved draft")}</strong>{" · "}{summary(editor.row.draft, t)}</p>
        <p><strong>{t("Saved draft URL suffix")}</strong>{" · "}{editor.row.draft.slug ? <span data-no-translate>{editor.row.draft.slug}</span> : t("Default content URL")}</p>
        <p><strong>{t("Published URL suffix")}</strong>{" · "}{editor.row.published?.slug ? <span data-no-translate>{editor.row.published.slug}</span> : t("Default content URL")}</p>
        {siteId && editor.row.published?.slug && <p>
          {editor.choice.kind === "calendar-imported" ? <>
            <code data-no-translate>{"/api/public/website-content/" + siteId + "/" + editor.row.published.slug}</code>
            {" · "}{t("Appointment links also include the selected occurrence.")}
          </> : publicEnabled && !editor.choice.unavailable ? <a href={"/api/public/website-content/" + siteId + "/" + editor.row.published.slug} target="_blank" rel="noopener noreferrer">{t("Open published content URL")}</a> : <code data-no-translate>{"/api/public/website-content/" + siteId + "/" + editor.row.published.slug}</code>}
        </p>}
        {editor.choice.unavailable && <p>{t("This content is no longer available. You can reset its saved presentation.")}</p>}
        {!editor.choice.unavailable && <form onSubmit={event => { event.preventDefault(); if (dirty && ready) void operate(editor.choice, "save"); }}>
          <fieldset disabled={busy}>
            <section className="website-pages-block-form" aria-label={t("Content URL")}>
              <h3>{t("Content URL")}</h3>
              <label>{t("URL suffix")}<input value={editor.draft.slug ?? ""} maxLength={80} placeholder="example-content"
                onChange={event => update({ slug: event.target.value || undefined })} aria-invalid={!validNativeSlug(editor.draft.slug)} /></label>
              <p>{t("Use up to 80 lowercase letters, numbers and hyphens. Leave blank to use the default content URL.")}</p>
              {!validNativeSlug(editor.draft.slug) && <p role="status">{t("Enter a valid URL suffix.")}</p>}
              <p>{t("The URL suffix takes effect when you publish. Previous published URLs redirect to the current URL while the content remains available.")}</p>
            </section>
            <section className="website-pages-block-form" aria-label={t("Content description")}>
              <h3>{t("Content description")}</h3>
              <label>{t("Description mode")}<select value={editor.draft.description?.mode ?? "source"} onChange={event => {
                const mode = event.target.value as "append" | "replace" | "source";
                update({ description: mode === "source" ? undefined : { mode, blocks: editor.draft.description?.blocks ?? [] } });
              }}>
                <option value="source">{t(descriptionModeLabel("source"))}</option>
                <option value="append">{t(descriptionModeLabel("append"))}</option>
                <option value="replace">{t(descriptionModeLabel("replace"))}</option>
              </select></label>
              <p>{t(editor.draft.description?.mode === "replace" ? "The published source description will be hidden, even when no website elements are added." : "The published source description is displayed on the public detail page.")}</p>
              {editor.draft.description && <>
                {renderDescriptionEditor(editor.draft.description.blocks, blocks => update({ description: { mode: editor.draft.description!.mode, blocks } }))}
                {!blocksReady(editor.draft.description.blocks) && <p role="status">{t("Complete or remove invalid description elements before saving.")}</p>}
                <p>{t("The preview shows authored website elements only.")}</p>
                {renderDescriptionPreview(editor.draft.description.blocks)}
              </>}
            </section>
            <WebsitePageSidebarFields data={data} value={editor.draft.sidebar} onChange={sidebar => update({ sidebar })} t={t} />
            <WebsitePageHeaderFields value={editor.draft.header ?? null} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh}
              onChange={header => update({ header: header ?? undefined })} t={t} />
            <WebsitePageHeaderPreview value={editor.draft.header ?? null} scope={scope} imageRefresh={imageRefresh} assetRefresh={assetRefresh} t={t} />
            <div className="website-page-actions">
              <button type="submit" className="button button-primary" disabled={!dirty || !ready}>{t("Save presentation draft")}</button>
              <button type="button" disabled={!dirty} onClick={() => setEditor({ ...editor, draft: editor.row.draft })}>{t("Discard changes")}</button>
              <button type="button" disabled={dirty || editor.row.revision === 0 || Boolean(editor.row.published && equalPresentation(editor.row.draft, editor.row.published))}
                onClick={() => void operate(editor.choice, "publish")}>{t("Publish presentation")}</button>
              <button type="button" disabled={dirty || editor.row.published === null} onClick={() => void operate(editor.choice, "withdraw")}>{t("Withdraw presentation")}</button>
              <button type="button" onClick={() => choose(editor.choice)}>{t("Reload presentation")}</button>
            </div>
          </fieldset>
        </form>}
        {(Object.keys(editor.row.draft).length > 0 || editor.row.published !== null) && <div className="website-page-actions"><button type="button" disabled={busy || dirty} onClick={() => {
          if (window.confirm(t("Reset this content presentation to the website defaults?"))) void operate(editor.choice, "delete");
        }}>{t("Reset saved presentation")}</button></div>}
      </section>}
    </>}
  </details>;
}
