import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import type { WebsiteContactForm } from "./WebsiteContactFormLibrary";
import "./website-contact-form-inbox.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Props = Scope & {
  t: Translate; form?: WebsiteContactForm | null; onClearForm?: () => void; onChanged?: () => void; refresh?: number; openSignal?: number;
};
type SubmissionRow = {
  id: string; formId: string; formTitle: string; formKey: string; pageId: string;
  firstName: string; lastName: string; email: string; createdAt: string; expiresAt: string;
};
type Submission = SubmissionRow & { message: string };
type Page = { submissions: SubmissionRow[]; total: number; filteredTotal: number; nextOffset: number | null };
type Inputs = { q: string; from: string; to: string };
type Search = Inputs & { offset: number; previous: number[] };

const firstInputs: Inputs = { q: "", from: "", to: "" };
const firstSearch: Search = { ...firstInputs, offset: 0, previous: [] };
const base = "/api/modules/website-pages/contact-form-submissions";
const listError = "Could not load contact submissions.";
const detailError = "Could not load the contact submission.";
const deleteError = "Could not delete the selected submissions.";
const exportError = "Could not export contact submissions.";

function filters(search: Search, formId?: string) {
  const params = new URLSearchParams();
  if (formId) params.set("formId", formId);
  if (search.from) params.set("from", search.from);
  if (search.to) params.set("to", search.to);
  const headers = search.q ? { "x-website-contact-search": encodeURIComponent(search.q) } : undefined;
  return { params, headers };
}

async function responseError(response: Response, fallback: string) {
  const body = await response.json().catch(() => null) as { error?: unknown } | null;
  return new Error(response.status < 500 && typeof body?.error === "string" && body.error.length <= 180 ? body.error : fallback);
}

async function contactRequest(path: string, departmentId: string, signal: AbortSignal, fallback: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set("x-department-id", departmentId);
  const response = await fetch(base + path, { ...init, signal, cache: "no-store", headers });
  if (!response.ok) throw await responseError(response, fallback);
  return response;
}

async function fetchPage(departmentId: string, search: Search, formId: string | undefined, signal: AbortSignal): Promise<Page> {
  const { params, headers } = filters(search, formId);
  params.set("offset", String(search.offset));
  return (await contactRequest("?" + params, departmentId, signal, listError, { headers })).json() as Promise<Page>;
}

const exportFormats = {
  csv: { filename: "website-contact-submissions.csv", contentType: "text/csv" },
  xlsx: { filename: "website-contact-submissions.xlsx", contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" },
} as const;

function startDownload(blob: Blob, filename: string) {
  const href = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.download = filename;
  anchor.hidden = true;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}

function fullName(submission: SubmissionRow) { return submission.firstName + " " + submission.lastName; }

function Inbox({ departmentId, csrfToken, language, t, form, onClearForm, onChanged, refresh = 0, openSignal, initiallyOpen, onOpenChanged }: Props
  & { initiallyOpen: boolean; onOpenChanged: (value: boolean) => void }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [started, setStarted] = useState(initiallyOpen);
  const [inputs, setInputs] = useState(firstInputs);
  const [search, setSearch] = useState(firstSearch);
  const [result, setResult] = useState<{ search: Search; data: Page } | null>(null);
  const [reload, setReload] = useState(0);
  const [resultError, setResultError] = useState("");
  const [detail, setDetail] = useState<Submission | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [confirmation, setConfirmation] = useState<string[] | null>(null);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const detailRef = useRef<HTMLElement | null>(null);
  const time = new Intl.DateTimeFormat(language, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  const numbers = new Intl.NumberFormat(language);
  const formId = form?.id;

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setResultError("");
    void fetchPage(departmentId, search, formId, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ search, data });
    }).catch(reason => {
      if (!controller.signal.aborted) setResultError(reason instanceof Error ? reason.message : listError);
    });
    return () => controller.abort();
  }, [departmentId, formId, refresh, reload, search, started]);

  useEffect(() => {
    if (openSignal) { setOpen(true); setStarted(true); }
  }, [openSignal]);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => { if (detail) detailRef.current?.focus(); }, [detail]);

  async function operate<T>(action: (signal: AbortSignal) => Promise<T>, accept: (value: T) => void, fallback: string) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const data = await action(controller.signal);
      if (!controller.signal.aborted) accept(data);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const current = result?.search === search ? result.data : null;
  const next = current?.nextOffset ?? null;
  const previous = search.previous.at(-1);
  const visibleIds = current?.submissions.map(row => row.id) ?? [];
  const selected = visibleIds.filter(id => selection.includes(id));
  const allSelected = selected.length > 0 && selected.length === visibleIds.length;
  const canApply = Boolean(!inputs.from || !inputs.to || inputs.from <= inputs.to);

  function changeSearch(nextSearch: Search) {
    setSearch(nextSearch); setSelection([]); setDetail(null); setConfirmation(null);
    setError(""); setNotice("");
  }

  function searchInbox(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canApply) changeSearch({ ...firstSearch, ...inputs, q: inputs.q.trim() });
  }

  function openDetail(id: string) {
    void operate(async signal => (await contactRequest("/" + encodeURIComponent(id), departmentId, signal, detailError)).json() as Promise<Submission>,
      setDetail, detailError);
  }

  function download(format: keyof typeof exportFormats) {
    const { params, headers } = filters(search, formId);
    const { filename, contentType } = exportFormats[format];
    params.set("format", format);
    void operate(async signal => {
      const response = await contactRequest("/export?" + params, departmentId, signal, exportError, { headers });
      if (response.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase() !== contentType) throw new Error(exportError);
      return response.blob();
    }, blob => startDownload(blob, filename), exportError);
  }

  function deleteSelected() {
    if (!confirmation?.length) return;
    const ids = confirmation;
    void operate(async signal => (await contactRequest("", departmentId, signal, deleteError, {
      method: "DELETE", headers: { "x-csrf-token": csrfToken, "content-type": "application/json" }, body: JSON.stringify({ ids }),
    })).json() as Promise<{ deletedCount: number }>, ({ deletedCount }) => {
      if (detail && ids.includes(detail.id)) setDetail(null);
      setConfirmation(null); setSelection([]);
      if (previous !== undefined && current?.submissions.every(row => ids.includes(row.id))) {
        setSearch({ ...search, offset: previous, previous: search.previous.slice(0, -1) });
      }
      setResult(page => page && { ...page, data: {
        ...page.data, total: Math.max(0, page.data.total - deletedCount), filteredTotal: Math.max(0, page.data.filteredTotal - deletedCount),
        submissions: page.data.submissions.filter(row => !ids.includes(row.id)),
      } });
      setReload(value => value + 1);
      setNotice("Contact submissions deleted.");
      onChanged?.();
    }, deleteError);
  }

  function toggle(id: string) {
    setSelection(all => all.includes(id) ? all.filter(value => value !== id) : [...all, id]);
  }

  return <details className="module-card website-contact-inbox" open={open} onToggle={event => {
    const next = event.currentTarget.open;
    setOpen(next); onOpenChanged(next);
    if (next) setStarted(true);
    else { setDetail(null); setConfirmation(null); setSelection([]); }
  }}>
    <summary>{t("Website contact inbox")}</summary>
    {started && <>
      {form && <div className="website-page-actions">
        <p>{t("Contact form")} <strong data-no-translate>{form.title}</strong> · <span data-no-translate>{form.key}</span></p>
        {onClearForm && <button type="button" disabled={busy} onClick={onClearForm}>{t("Show all forms")}</button>}
      </div>}
      <form onSubmit={searchInbox}>
        <fieldset className="website-contact-inbox-filters" disabled={busy || Boolean(confirmation)}>
          <label>{t("Search contact submissions")}
            <input type="search" maxLength={160} value={inputs.q} onChange={event => setInputs({ ...inputs, q: event.target.value })} />
          </label>
          <label>{t("Submitted from (UTC)")}
            <input type="date" value={inputs.from} max={inputs.to || undefined} onChange={event => setInputs({ ...inputs, from: event.target.value })} />
          </label>
          <label>{t("Submitted through (UTC)")}
            <input type="date" value={inputs.to} min={inputs.from || undefined} onChange={event => setInputs({ ...inputs, to: event.target.value })} />
          </label>
          <div className="website-page-actions">
            <button type="submit" disabled={!canApply}>{t("Search")}</button>
            <button type="button" onClick={() => { setInputs(firstInputs); changeSearch({ ...firstSearch }); }}>{t("Clear filters")}</button>
          </div>
        </fieldset>
      </form>
      <div className="website-page-actions">
        <button type="button" disabled={busy || Boolean(confirmation) || !current?.filteredTotal} onClick={() => download("csv")}>{t("Export CSV")}</button>
        <button type="button" disabled={busy || Boolean(confirmation) || !current?.filteredTotal} onClick={() => download("xlsx")}>{t("Export Excel")}</button>
        <button type="button" disabled={busy || Boolean(confirmation) || !selected.length} onClick={() => setConfirmation(selected)}>
          {t("Delete selected submissions")}{selected.length > 0 && " (" + numbers.format(selected.length) + ")"}
        </button>
      </div>
      {resultError && <p role="alert">{t(resultError)} <button type="button" onClick={() => setReload(value => value + 1)}>{t("Retry")}</button></p>}
      {error && <p role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      {confirmation && <div className="website-contact-inbox-confirm" role="group" aria-label={t("Confirm submission deletion")}>
        <p>{t("Deleted submissions cannot be recovered.")}</p>
        <div className="website-page-actions">
          <button type="button" disabled={busy} onClick={() => setConfirmation(null)}>{t("Cancel")}</button>
          <button type="button" className="button button-danger" disabled={busy} onClick={deleteSelected}>{t("Delete submissions permanently")}</button>
        </div>
      </div>}
      {!current && !resultError && <p role="status">{t("Loading contact submissions…")}</p>}
      {current && <dl className="website-contact-inbox-counts">
        <dt>{t("Matching submissions")}</dt><dd>{numbers.format(current.filteredTotal)}</dd>
        <dt>{t("Total inbox submissions")}</dt><dd>{numbers.format(current.total)}</dd>
      </dl>}
      {current?.submissions.length === 0 && <p>{t("No contact submissions match these filters.")}</p>}
      {!!current?.submissions.length && <div className="website-contact-inbox-table" role="region" tabIndex={0} aria-label={t("Contact submissions")}>
        <table>
          <thead><tr>
            <th scope="col"><input type="checkbox" checked={allSelected} aria-label={t("Select submissions on this page")}
              disabled={busy || Boolean(confirmation)} onChange={event => setSelection(event.target.checked ? visibleIds : [])} /></th>
            <th scope="col">{t("Sender")}</th><th scope="col">{t("Contact form")}</th><th scope="col">{t("Submitted at (UTC)")}</th>
            <th scope="col">{t("Retained until (UTC)")}</th>
          </tr></thead>
          <tbody>{current.submissions.map(row => <tr key={row.id}>
            <td><input type="checkbox" checked={selected.includes(row.id)} disabled={busy || Boolean(confirmation)}
              aria-label={t("Select submission from") + " " + fullName(row) + " (" + row.email + ")"} onChange={() => toggle(row.id)} /></td>
            <td><button type="button" disabled={busy || Boolean(confirmation)} aria-pressed={detail?.id === row.id} onClick={() => openDetail(row.id)}>
              <strong data-no-translate>{fullName(row)}</strong><small data-no-translate>{row.email}</small>
            </button></td>
            <td data-no-translate>{row.formTitle}<small>{row.formKey}</small></td>
            <td><time dateTime={row.createdAt}>{time.format(new Date(row.createdAt))}</time></td>
            <td><time dateTime={row.expiresAt}>{time.format(new Date(row.expiresAt))}</time></td>
          </tr>)}</tbody>
        </table>
      </div>}
      {(previous !== undefined || next !== null) && <div className="website-page-actions">
        <button type="button" disabled={busy || Boolean(confirmation) || previous === undefined} onClick={() => changeSearch({
          ...search, offset: previous ?? 0, previous: search.previous.slice(0, -1),
        })}>{t("Previous page")}</button>
        <button type="button" disabled={busy || Boolean(confirmation) || next === null} onClick={() => changeSearch({
          ...search, offset: next ?? 0, previous: [...search.previous, search.offset],
        })}>{t("Next page")}</button>
      </div>}
      {detail && <section className="website-contact-inbox-detail" ref={detailRef} tabIndex={-1} aria-label={t("Contact submission details")}>
        <h3 data-no-translate>{fullName(detail)}</h3>
        <p data-no-translate>{detail.email} · {detail.formTitle}</p>
        <h4>{t("Message")}</h4>
        <p className="website-contact-inbox-message" data-no-translate>{detail.message}</p>
        <div className="website-page-actions">
          <button type="button" disabled={busy || Boolean(confirmation)} onClick={() => setConfirmation([detail.id])}>{t("Delete submission")}</button>
          <button type="button" disabled={busy || Boolean(confirmation)} onClick={() => setDetail(null)}>{t("Close")}</button>
        </div>
      </section>}
    </>}
  </details>;
}

function InboxLocation(props: Props) {
  const [recentlyOpen, setRecentlyOpen] = useState(false);
  return <Inbox key={props.form?.id ?? ""} {...props} initiallyOpen={recentlyOpen || Boolean(props.form)} onOpenChanged={setRecentlyOpen} />;
}

export function WebsiteContactFormInbox(props: Props) {
  return <InboxLocation key={props.departmentId} {...props} />;
}
