import { useEffect, useRef, useState, type ReactNode } from "react";
import type { WebsiteSidebarEntry, WebsiteSidebarSelection } from "@smart-church/contracts";
import type { ModuleContext } from "../../module-registry";
import "./website-sidebars.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Mutation = { method: "POST" | "PUT" | "DELETE"; body: object };
type ElementContent<Block> = { title: string; slug: string; block: Block };
type GroupContent = { title: string; slug: string; entries: string[] };
type Row<T> = { id: string; revision: number; draft: T; published: T | null; publishedAt: string | null };
export type SidebarLibraryData<Block> = {
  elements: Row<ElementContent<Block>>[];
  groups: Row<GroupContent>[];
  defaults: { revision: number; entries: WebsiteSidebarEntry[] };
};
type Edit<Block> = { kind: "element"; row: Row<ElementContent<Block>> | null; draft: { title: string; slug: string; block: Block | null } }
  | { kind: "group"; row: Row<GroupContent> | null; draft: GroupContent };
type Choice = { entry: WebsiteSidebarEntry; title: string; published: boolean };
const maxEntries = 12;

function entryKey(entry: WebsiteSidebarEntry) { return entry.kind + ":" + entry.id; }
function options<Block>(data: SidebarLibraryData<Block>, elementsOnly: boolean): Choice[] {
  return [
    ...data.elements.map(row => ({ entry: { kind: "element" as const, id: row.id }, title: row.draft.title, published: Boolean(row.published) })),
    ...(elementsOnly ? [] : data.groups.map(row => ({ entry: { kind: "group" as const, id: row.id }, title: row.draft.title, published: Boolean(row.published) }))),
  ];
}

function SidebarEntries<Block>({ data, value, onChange, t, elementsOnly = false }: {
  data: SidebarLibraryData<Block>; value: WebsiteSidebarEntry[]; onChange: (entries: WebsiteSidebarEntry[]) => void; t: Translate; elementsOnly?: boolean;
}) {
  const choices = options(data, elementsOnly);
  const [selected, setSelected] = useState("");
  const available = choices.filter(choice => !value.some(item => entryKey(item) === entryKey(choice.entry)));
  function move(index: number, delta: number) {
    const next = [...value];
    [next[index], next[index + delta]] = [next[index + delta]!, next[index]!];
    onChange(next);
  }
  function add() {
    const choice = available.find(item => entryKey(item.entry) === selected);
    if (!choice || value.length >= maxEntries) return;
    onChange([...value, choice.entry]);
    setSelected("");
  }
  return <div className="website-sidebar-selection">
    <ol>
      {value.map((entry, index) => {
        const choice = choices.find(item => entryKey(item.entry) === entryKey(entry));
        return <li key={entryKey(entry)}>
          <span>{choice ? <><span data-no-translate>{choice.title}</span> · {t(entry.kind === "element" ? "Sidebar element" : "Sidebar grouping")} · {t(choice.published ? "Published" : "Draft")}</> : t("Unavailable selection")}</span>
          <div className="website-page-actions">
            <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>{t("Move up")}</button>
            <button type="button" disabled={index + 1 === value.length} onClick={() => move(index, 1)}>{t("Move down")}</button>
            <button type="button" onClick={() => onChange(value.filter((_, i) => i !== index))}>{t("Remove")}</button>
          </div>
        </li>;
      })}
    </ol>
    <div className="website-page-actions">
      <label>{t("Choose sidebar content")}<select value={available.some(item => entryKey(item.entry) === selected) ? selected : ""} onChange={event => setSelected(event.target.value)}>
        <option value="">{t("Choose sidebar content")}</option>
        {available.map(choice => <option key={entryKey(choice.entry)} value={entryKey(choice.entry)}>{choice.title} · {t(choice.entry.kind === "element" ? "Sidebar element" : "Sidebar grouping")} · {t(choice.published ? "Published" : "Draft")}</option>)}
      </select></label>
      <button type="button" disabled={!available.some(item => entryKey(item.entry) === selected) || value.length >= maxEntries} onClick={add}>{t("Add sidebar content")}</button>
    </div>
  </div>;
}

export function WebsitePageSidebarFields<Block>({ data, value, onChange, t }: {
  data: SidebarLibraryData<Block> | null; value: WebsiteSidebarSelection | undefined; onChange: (value: WebsiteSidebarSelection | undefined) => void; t: Translate;
}) {
  const mode = value?.mode ?? "inherit";
  return <fieldset className="website-sidebar-fields">
    <legend>{t("Page sidebar")}</legend>
    <label>{t("Sidebar visibility")}<select value={mode} onChange={event => {
      const next = event.target.value;
      onChange(next === "hidden" ? { mode: "hidden", entries: [] } : next === "custom" ? { mode: "custom", entries: [] } : undefined);
    }}>
      <option value="inherit">{t("Use website default sidebar")}</option>
      <option value="hidden">{t("Hide sidebar")}</option>
      <option value="custom">{t("Choose custom sidebar content")}</option>
    </select></label>
    {mode === "custom" && (data && value ? <SidebarEntries data={data} value={value.entries} t={t}
      onChange={entries => onChange({ mode: "custom", entries })} /> : <p>{t("Sidebar library unavailable")}</p>)}
    {mode === "custom" && !value?.entries.length && <p>{t("Choose at least one sidebar item.")}</p>}
    {mode === "inherit" && data && <p>{data.defaults.entries.length ? t("The published default sidebar appears on this page.") : t("No default sidebar content is selected.")}</p>}
  </fieldset>;
}

export function resolveSidebarPreview<Block>(data: SidebarLibraryData<Block> | null, value: WebsiteSidebarSelection | undefined, count: (block: Block) => number, prune: (block: Block) => Block | undefined): Block[] {
  if (!data || value?.mode === "hidden") return [];
  const selection = value?.entries ?? data.defaults.entries;
  const ids = selection.flatMap(entry => entry.kind === "element" ? [entry.id] : data.groups.find(row => row.id === entry.id)?.published?.entries ?? []);
  const result: Block[] = [];
  let total = 0;
  for (const id of ids) {
    const authored = data.elements.find(row => row.id === id)?.published?.block;
    const block = authored ? prune(authored) : undefined;
    if (!block) continue;
    const size = count(block);
    if (total + size > 60) break;
    result.push(block);
    total += size;
  }
  return result;
}

export function WebsiteSidebarLibrary<Block>({ scope, data, onData, request, renderEditor, renderPreview, blockReady, t }: {
  scope: Scope; data: SidebarLibraryData<Block> | null; onData: (data: SidebarLibraryData<Block> | null) => void;
  request: <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
  renderEditor: (block: Block | null, onChange: (block: Block | null) => void) => ReactNode;
  renderPreview: (block: Block) => ReactNode; blockReady: (block: Block) => boolean; t: Translate;
}) {
  const [edit, setEdit] = useState<Edit<Block> | null>(null);
  const [defaults, setDefaults] = useState<WebsiteSidebarEntry[] | null>(null);
  const [defaultRevision, setDefaultRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const active = useRef<AbortController | null>(null);

  const { departmentId, csrfToken, language } = scope;
  useEffect(() => {
    const controller = new AbortController();
    void request<SidebarLibraryData<Block>>({ departmentId, csrfToken, language }, "/sidebar-library", controller.signal)
      .then(result => { if (!controller.signal.aborted) onData(result); })
      .catch(reason => { if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Sidebar library unavailable"); });
    return () => { controller.abort(); active.current?.abort(); };
  }, [departmentId, csrfToken, language, request, onData]);

  function adopt(next: SidebarLibraryData<Block>, kind: Edit<Block>["kind"], id: string) {
    if (kind === "element") {
      const row = next.elements.find(item => item.id === id);
      setEdit(row ? { kind, row, draft: row.draft } : null);
    } else {
      const row = next.groups.find(item => item.id === id);
      setEdit(row ? { kind, row, draft: row.draft } : null);
    }
  }
  function open(kind: Edit<Block>["kind"], id: string) {
    if (!data) return;
    setConfirmDelete(false);
    setStatus("");
    adopt(data, kind, id);
  }
  async function run<Result>(path: string, mutation: Mutation | undefined, complete: (result: Result, next: SidebarLibraryData<Block>) => void) {
    if (active.current) return;
    const controller = new AbortController(); active.current = controller;
    setBusy(true); setError(""); setStatus("");
    try {
      const result = await request<Result>(scope, path, controller.signal, mutation);
      const next = mutation ? await request<SidebarLibraryData<Block>>(scope, "/sidebar-library", controller.signal) : result as SidebarLibraryData<Block>;
      if (!controller.signal.aborted) { onData(next); complete(result, next); }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website Pages.");
    } finally {
      if (active.current === controller) active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const dirty = Boolean(edit && (!edit.row || JSON.stringify(edit.draft) !== JSON.stringify(edit.row.draft)));
  const ready = Boolean(edit?.draft.title.trim() && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(edit.draft.slug)
    && (edit.kind === "group" ? edit.draft.entries.length > 0 : edit.draft.block && blockReady(edit.draft.block)));
  function save() {
    if (!edit || !ready) return;
    const { row, kind, draft } = edit;
    const path = kind === "element" ? "/sidebar-elements" : "/sidebar-groups";
    void run<{ id: string }>(row ? path + "/" + row.id : path, {
      method: row ? "PUT" : "POST", body: { draft, ...(row && { expectedRevision: row.revision }) },
    }, (result, next) => { adopt(next, kind, result.id); setStatus("Sidebar draft saved."); });
  }
  function publish(action: "publish" | "withdraw" | "delete") {
    if (!edit?.row) return;
    const { kind, row } = edit;
    const path = (kind === "element" ? "/sidebar-elements/" : "/sidebar-groups/") + row.id;
    void run(path + (action === "delete" ? "" : "/" + action), {
      method: action === "delete" ? "DELETE" : "POST", body: { expectedRevision: row.revision },
    }, (_, next) => {
      if (action === "delete") setEdit(null);
      else adopt(next, kind, row.id);
      setConfirmDelete(false);
      setStatus(action === "publish" ? "Sidebar content published." : action === "withdraw" ? "Sidebar content withdrawn." : "Sidebar content deleted.");
    });
  }
  const selection = defaults ?? data?.defaults.entries ?? [];
  return <details className="module-card website-sidebar-library">
    <summary>{t("Website sidebar library")}</summary>
    {status && <p role="status">{t(status)}</p>}
    {error && <p role="alert" className="module-error">{t(error)}</p>}
    <button type="button" disabled={busy} onClick={() => void run<SidebarLibraryData<Block>>("/sidebar-library", undefined, (_, next) => {
      if (edit?.row) adopt(next, edit.kind, edit.row.id);
      setDefaults(null);
    })}>{t("Reload sidebar library")}</button>
    {data && <fieldset disabled={busy}>
      <legend>{t("Default website sidebar")}</legend>
      <SidebarEntries data={data} t={t} value={selection} onChange={entries => {
        if (defaults === null) setDefaultRevision(data.defaults.revision);
        setDefaults(entries);
      }} />
      <button type="button" className="button button-primary" disabled={defaults === null || JSON.stringify(defaults) === JSON.stringify(data.defaults.entries)}
        onClick={() => void run("/sidebar-defaults", { method: "PUT", body: { expectedRevision: defaultRevision, entries: selection } },
          () => { setDefaults(null); setStatus("Default sidebar saved."); })}>{t("Save default sidebar")}</button>
      <div className="website-sidebar-library-grid">
        <section><h3>{t("Sidebar elements")}</h3>
          <button type="button" onClick={() => { setEdit({ kind: "element", row: null, draft: { title: "", slug: "", block: null } }); setConfirmDelete(false); }}>{t("Create sidebar element")}</button>
          <ul>{data.elements.map(row => <li key={row.id}><button type="button" aria-pressed={edit?.kind === "element" && edit.row?.id === row.id}
            onClick={() => open("element", row.id)}><span data-no-translate>{row.draft.title}</span> · {t(row.published ? "Published" : "Draft")}</button></li>)}</ul>
        </section>
        <section><h3>{t("Sidebar groupings")}</h3>
          <button type="button" onClick={() => { setEdit({ kind: "group", row: null, draft: { title: "", slug: "", entries: [] } }); setConfirmDelete(false); }}>{t("Create sidebar grouping")}</button>
          <ul>{data.groups.map(row => <li key={row.id}><button type="button" aria-pressed={edit?.kind === "group" && edit.row?.id === row.id}
            onClick={() => open("group", row.id)}><span data-no-translate>{row.draft.title}</span> · {t(row.published ? "Published" : "Draft")}</button></li>)}</ul>
        </section>
      </div>
      {edit && <fieldset>
        <legend>{t(edit.kind === "element" ? "Sidebar element draft" : "Sidebar grouping draft")}</legend>
        {edit.row?.published && JSON.stringify(edit.row.draft) !== JSON.stringify(edit.row.published) && <p>{t("Saved draft differs from the published content.")}</p>}
        <label>{t("Title")}<input value={edit.draft.title} maxLength={120} onChange={event => setEdit({ ...edit, draft: { ...edit.draft, title: event.target.value } } as Edit<Block>)} /></label>
        <label>{t("Page link suffix")}<input value={edit.draft.slug} maxLength={80} pattern="[a-z0-9]+(-[a-z0-9]+)*"
          onChange={event => setEdit({ ...edit, draft: { ...edit.draft, slug: event.target.value } } as Edit<Block>)} /></label>
        {edit.kind === "element" ? <>
          {renderEditor(edit.draft.block, block => setEdit({ ...edit, draft: { ...edit.draft, block } }))}
          {edit.draft.block && renderPreview(edit.draft.block)}
        </> : <SidebarEntries data={data} elementsOnly value={edit.draft.entries.map(id => ({ kind: "element", id }))} t={t}
          onChange={entries => setEdit({ ...edit, draft: { ...edit.draft, entries: entries.map(entry => entry.id) } })} />}
        <div className="website-page-actions">
          <button type="button" className="button button-primary" disabled={!dirty || !ready} onClick={save}>{t("Save sidebar draft")}</button>
          {edit.row && <>
            <button type="button" disabled={dirty} onClick={() => publish("publish")}>{t("Publish saved draft")}</button>
            {edit.row.published && <button type="button" onClick={() => publish("withdraw")}>{t("Withdraw sidebar content")}</button>}
            <button type="button" onClick={() => setConfirmDelete(true)}>{t("Delete sidebar content")}</button>
            {confirmDelete && <><button type="button" onClick={() => publish("delete")}>{t("Confirm sidebar deletion")}</button><button type="button" onClick={() => setConfirmDelete(false)}>{t("Cancel")}</button></>}
          </>}
        </div>
      </fieldset>}
    </fieldset>}
  </details>;
}
