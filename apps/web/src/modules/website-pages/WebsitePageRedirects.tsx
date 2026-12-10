import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import "./website-page-redirects.css";

type Props = { departmentId: string; csrfToken: string; t: (message: string) => string };
type Fields = { sourcePath: string; targetPageId: string; status: 301 | 302; enabled: boolean };
type Rule = Fields & { id: string; revision: number; targetPath: string | null; sourceIsLive: boolean };
type Target = { id: string; title: string; path: string };
type List = { redirects: Rule[]; nextOffset: number | null };
type Targets = { targets: Target[]; nextOffset: number | null };
type Search = { q: string; offset: number };
type Edit = { rule: Rule | null; fields: Fields; selectedPath: string | null };
type Mutation = { method: "POST" | "PUT" | "DELETE"; body: object };

const base = "/api/modules/website-pages/redirects";
const pageSize = 50;
const initialSearch: Search = { q: "", offset: 0 };
const initialEdit: Edit = { rule: null, fields: { sourcePath: "", targetPageId: "", status: 301, enabled: true }, selectedPath: null };
const loadError = "Could not load Website redirects.";
const targetError = "Could not load published redirect targets.";
const saveError = "Could not save the Website redirect.";
const deleteError = "Could not remove the Website redirect.";
const stale = "This Website redirect changed. Reload before saving.";
const notFound = "Website redirect not found.";

async function requestRedirect<T>(
  { departmentId, csrfToken }: Pick<Props, "departmentId" | "csrfToken">,
  path: string, signal: AbortSignal, fallback: string, mutation?: Mutation,
): Promise<T> {
  const response = await fetch(base + path, {
    signal, cache: "no-store",
    headers: { "x-department-id": departmentId, ...(mutation && { "x-csrf-token": csrfToken, "content-type": "application/json" }) },
    ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }),
  });
  if (response.status === 204) return undefined as T;
  const payload = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok || !payload) {
    const message = payload?.error;
    throw new Error(response.status < 500 && typeof message === "string" && message.length <= 180 ? message : fallback);
  }
  return payload as T;
}

function queryFor({ q, offset }: Search) {
  return "?" + new URLSearchParams({ q, offset: String(offset) });
}

function adopted(rule: Rule): Edit {
  const { sourcePath, targetPageId, status, enabled } = rule;
  return { rule, fields: { sourcePath, targetPageId, status, enabled }, selectedPath: rule.targetPath };
}

function Pager({ name, search, nextOffset, change, t }: {
  name: string; search: Search; nextOffset: number | null; change: (value: Search) => void; t: Props["t"];
}) {
  if (!search.offset && nextOffset === null) return null;
  return <nav aria-label={t(name)} className="website-redirects-actions">
    <button type="button" className="ghost-button" disabled={!search.offset}
      onClick={() => change({ ...search, offset: Math.max(0, search.offset - pageSize) })}>{t("Previous")}</button>
    <button type="button" className="ghost-button" disabled={nextOffset === null}
      onClick={() => { if (nextOffset !== null) change({ ...search, offset: nextOffset }); }}>{t("Next")}</button>
  </nav>;
}

function RedirectsCard({ departmentId, csrfToken, t }: Props) {
  const deleteTitle = useId(), details = useId();
  const [open, setOpen] = useState(false);
  const [listQuery, setListQuery] = useState("");
  const [search, setSearch] = useState<Search>(initialSearch);
  const [listing, setListing] = useState<{ search: Search; data: List } | null>(null);
  const [reload, setReload] = useState(0);
  const [listError, setListError] = useState("");
  const [targetQuery, setTargetQuery] = useState("");
  const [targetSearch, setTargetSearch] = useState<Search>(initialSearch);
  const [targetListing, setTargetListing] = useState<{ search: Search; data: Targets } | null>(null);
  const [targetLoadError, setTargetLoadError] = useState("");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const inFlight = useRef<AbortController | null>(null);
  const confirmationCancel = useRef<HTMLButtonElement>(null);
  const editing = edit !== null;
  const list = listing?.search === search ? listing.data : null;
  const targets = targetListing?.search === targetSearch ? targetListing.data : null;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setListError("");
    void requestRedirect<List>({ departmentId, csrfToken }, queryFor(search), controller.signal, loadError)
      .then(data => { if (!controller.signal.aborted) setListing({ search, data }); })
      .catch(reason => { if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : loadError); });
    return () => controller.abort();
  }, [open, departmentId, csrfToken, search, reload]);

  useEffect(() => {
    if (!open || !editing) return;
    const controller = new AbortController();
    setTargetLoadError("");
    void requestRedirect<Targets>({ departmentId, csrfToken }, "/targets" + queryFor(targetSearch), controller.signal, targetError)
      .then(data => { if (!controller.signal.aborted) setTargetListing({ search: targetSearch, data }); })
      .catch(reason => { if (!controller.signal.aborted) setTargetLoadError(reason instanceof Error ? reason.message : targetError); });
    return () => controller.abort();
  }, [open, editing, departmentId, csrfToken, targetSearch, reload]);

  useEffect(() => () => inFlight.current?.abort(), []);
  useEffect(() => { if (confirm) confirmationCancel.current?.focus(); }, [confirm]);

  async function run<T>(path: string, fallback: string, applied: (value: T) => void, mutation?: Mutation) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const value = await requestRedirect<T>({ departmentId, csrfToken }, path, controller.signal, fallback, mutation);
      if (!controller.signal.aborted) applied(value);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (inFlight.current === controller) inFlight.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function switchEditor(next: Edit | null) {
    setEdit(next);
    setConfirm(false);
    setError("");
    setStatus("");
    setTargetQuery("");
    setTargetSearch(initialSearch);
  }

  function updateFields(next: Partial<Fields>) {
    setEdit(current => current ? { ...current, fields: { ...current.fields, ...next } } : current);
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!edit) return;
    const { rule, fields } = edit;
    const exact = { ...fields, sourcePath: fields.sourcePath.trim() };
    void run<Rule>(rule ? "/" + rule.id : "", saveError, value => {
      setEdit(adopted(value));
      setConfirm(false);
      setReload(old => old + 1);
      setStatus("Website redirect saved.");
    }, rule ? { method: "PUT", body: { ...exact, expectedRevision: rule.revision } } : { method: "POST", body: exact });
  }

  function reloadRule(rule: Rule) {
    void run<Rule>("/" + rule.id, loadError, updated => {
      switchEditor(adopted(updated));
      setReload(old => old + 1);
      setStatus("Website redirect reloaded.");
    });
  }

  function remove(rule: Rule) {
    void run<void>("/" + rule.id, deleteError, () => {
      switchEditor(null);
      if (search.offset && list?.redirects.length === 1) setSearch({ ...search, offset: Math.max(0, search.offset - pageSize) });
      setReload(old => old + 1);
      setStatus("Website redirect removed.");
    }, { method: "DELETE", body: { expectedRevision: rule.revision } });
  }

  const choice = targets?.targets.find(target => target.id === edit?.fields.targetPageId);
  return <details className="card website-redirects" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Website redirects")}</summary>
    <div className="website-redirects-layout">
      <div>
        <div className="website-redirects-actions">
          <button type="button" disabled={busy} onClick={() => switchEditor(initialEdit)}>{t("Add redirect")}</button>
        </div>
        <form className="website-redirects-search" onSubmit={event => { event.preventDefault(); setSearch({ q: listQuery.trim(), offset: 0 }); }}>
          <label>{t("Search redirect paths")}<input type="search" value={listQuery} maxLength={120} onChange={event => setListQuery(event.target.value)} /></label>
          <button type="submit" className="ghost-button">{t("Search")}</button>
        </form>
        {listError ? <p role="alert">{t(listError)}</p> : !list ? <p role="status">{t("Loading redirects…")}</p>
          : list.redirects.length ? <ul className="website-redirects-list">{list.redirects.map(rule =>
            <li key={rule.id}><button type="button" className="ghost-button" disabled={busy}
              aria-pressed={edit?.rule?.id === rule.id} onClick={() => switchEditor(adopted(rule))}>
              <code>{rule.sourcePath}</code>
              <span>{rule.sourceIsLive ? t("Live page takes priority") : rule.targetPath ?? t("Target unavailable")}</span>
              <small>{t(rule.enabled ? "Enabled" : "Disabled")} · {rule.status}</small>
            </button></li>)}</ul> : <p>{t("No redirects match.")}</p>}
        {list && <Pager name="Redirect results" search={search} nextOffset={list.nextOffset} change={setSearch} t={t} />}
      </div>
      <div>
        {error && <p role="alert">{t(error)}</p>}
        {status && <p role="status">{t(status)}</p>}
        {edit && <>
          <h3>{t(edit.rule ? "Edit redirect" : "New redirect")}</h3>
          <form className="website-redirects-editor" onSubmit={save}>
            <label>{t("Old path")}
              <input required maxLength={1297} value={edit.fields.sourcePath} placeholder="/old-page.html"
                aria-describedby={details} onChange={event => updateFields({ sourcePath: event.target.value })} />
            </label>
            <p id={details}>{t("Enter the path after your website address, such as /old-page.html.")}</p>
            <div className="website-redirects-search">
              <label>{t("Find published pages")}<input type="search" value={targetQuery} maxLength={120}
                onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); setTargetSearch({ q: targetQuery.trim(), offset: 0 }); } }}
                onChange={event => setTargetQuery(event.target.value)} /></label>
              <button type="button" className="ghost-button" onClick={() => setTargetSearch({ q: targetQuery.trim(), offset: 0 })}>{t("Search")}</button>
            </div>
            <label>{t("Published destination")}
              <select required value={edit.fields.targetPageId} onChange={event => {
                const target = targets?.targets.find(item => item.id === event.target.value);
                if (target) setEdit({ ...edit, selectedPath: target.path, fields: { ...edit.fields, targetPageId: target.id } });
                else setEdit({ ...edit, selectedPath: null, fields: { ...edit.fields, targetPageId: "" } });
              }}>
                <option value="">{t("Choose a published page")}</option>
                {edit.fields.targetPageId && !choice && <option value={edit.fields.targetPageId}>{edit.selectedPath ?? t("Target unavailable")}</option>}
                {targets?.targets.map(target => <option key={target.id} value={target.id}>{target.title} ({target.path})</option>)}
              </select>
            </label>
            {targetLoadError ? <p role="alert">{t(targetLoadError)}</p>
              : !targets ? <p role="status">{t("Loading published pages…")}</p>
              : !targets.targets.length ? <p>{t("No published pages match.")}</p> : null}
            {targets && <Pager name="Destination results" search={targetSearch} nextOffset={targets.nextOffset} change={setTargetSearch} t={t} />}
            <label>{t("Redirect type")}
              <select value={edit.fields.status} onChange={event => updateFields({ status: event.target.value === "302" ? 302 : 301 })}>
                <option value={301}>{t("Permanent (301)")}</option>
                <option value={302}>{t("Temporary (302)")}</option>
              </select>
            </label>
            <label className="website-redirects-checkbox">
              <input type="checkbox" checked={edit.fields.enabled} onChange={event => updateFields({ enabled: event.target.checked })} />
              {t("Enable redirect")}
            </label>
            <div className="website-redirects-actions">
              <button type="submit" disabled={busy || error === stale || error === notFound}>{t("Save redirect")}</button>
              <button type="button" className="ghost-button" disabled={busy} onClick={() => switchEditor(null)}>{t("Cancel")}</button>
              {edit.rule && !confirm && <button type="button" className="ghost-button" disabled={busy || error === stale || error === notFound}
                onClick={() => setConfirm(true)}>{t("Remove redirect")}</button>}
              {edit.rule && error === stale && <button type="button" className="ghost-button" disabled={busy}
                onClick={() => reloadRule(edit.rule!)}>{t("Reload current redirect")}</button>}
              {error === notFound && <button type="button" className="ghost-button" onClick={() => {
                switchEditor(null); setReload(old => old + 1);
              }}>{t("Refresh redirects")}</button>}
            </div>
          </form>
          {edit.rule && confirm && <section role="alertdialog" aria-labelledby={deleteTitle} className="website-redirects-confirm">
            <h4 id={deleteTitle}>{t("Remove this redirect?")}</h4>
            <p><code>{edit.rule.sourcePath}</code></p>
            <div className="website-redirects-actions">
              <button type="button" disabled={busy || error === stale || error === notFound} onClick={() => remove(edit.rule!)}>{t("Remove redirect")}</button>
              <button ref={confirmationCancel} type="button" className="ghost-button" disabled={busy} onClick={() => setConfirm(false)}>{t("Cancel")}</button>
            </div>
          </section>}
        </>}
      </div>
    </div>
  </details>;
}

export function WebsitePageRedirects(props: Props) {
  return <RedirectsCard key={props.departmentId} {...props} />;
}
