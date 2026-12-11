import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ModuleContext } from "../../module-registry";
import "./website-contact-form-library.css";

export type WebsiteContactFormConfiguration = {
  title: string; storeInbox: boolean; retentionDays: number; emailRecipients: string[]; emailSubject: string;
};
export type WebsiteContactForm = WebsiteContactFormConfiguration & {
  id: string; key: string; revision: number; archivedAt?: string;
};
export type WebsiteContactFormRow = WebsiteContactForm & { submissionCount: number };
type Page = { forms: WebsiteContactFormRow[]; nextOffset: number | null };
type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Props = Scope & { t: Translate; onChanged?: () => void; onOpenInbox?: (form: WebsiteContactForm) => void; refresh?: number };
type Search = { q: string; archived: boolean; offset: number; previous: number[] };
type Editor =
  | { mode: "create"; key: string; draft: WebsiteContactFormConfiguration }
  | { mode: "edit"; form: WebsiteContactForm; draft: WebsiteContactFormConfiguration }
  | { mode: "duplicate"; form: WebsiteContactForm; key: string; title: string };

const base = "/api/modules/website-pages/contact-forms";
const loadFailure = "Could not load the website contact form.";
const listFailure = "Could not load website contact forms.";
const saveFailure = "Could not save the website contact form.";
const archiveFailure = "Could not archive the website contact form.";
const maxRecipients = 20;
const firstSearch: Search = { q: "", archived: false, offset: 0, previous: [] };

function newConfiguration(): WebsiteContactFormConfiguration {
  return { title: "", storeInbox: true, retentionDays: 30, emailRecipients: [], emailSubject: "" };
}

async function request<T>(departmentId: string, suffix: string, signal: AbortSignal, fallback: string,
  mutation?: { method: "POST" | "PUT" | "DELETE"; body: object; csrfToken: string }) {
  const response = await fetch(base + suffix, { signal, cache: "no-store", headers: {
    "x-department-id": departmentId, ...(mutation && { "x-csrf-token": mutation.csrfToken, "content-type": "application/json" }),
  }, ...(mutation && { method: mutation.method, body: JSON.stringify(mutation.body) }) });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok || !data) throw new Error(response.status < 500 && typeof data?.error === "string" && data.error.length <= 180
    ? data.error : fallback);
  return data as T;
}

export function requestWebsiteContactForm(departmentId: string, id: string, signal: AbortSignal) {
  return request<WebsiteContactForm>(departmentId, "/" + encodeURIComponent(id), signal, loadFailure);
}

export function searchWebsiteContactForms(departmentId: string, q: string, archived: boolean, offset: number, signal: AbortSignal) {
  const params = new URLSearchParams({ q, archived: String(archived), offset: String(offset) });
  return request<Page>(departmentId, "?" + params, signal, listFailure);
}

function formConfiguration(form: WebsiteContactForm): WebsiteContactFormConfiguration {
  const { title, storeInbox, retentionDays, emailRecipients, emailSubject } = form;
  return { title, storeInbox, retentionDays, emailRecipients, emailSubject };
}

function normalized(draft: WebsiteContactFormConfiguration): WebsiteContactFormConfiguration {
  return { ...draft, title: draft.title.trim(), emailRecipients: draft.emailRecipients.map(email => email.trim()), emailSubject: draft.emailSubject.trim() };
}

function formStatus(form: WebsiteContactForm) {
  if (form.archivedAt) return "Archived";
  return form.storeInbox || form.emailRecipients.length ? "Ready to receive submissions" : "Delivery needs setup";
}

function KeyField({ value, change, t }: { value: string; change: (value: string) => void; t: Translate }) {
  return <label>{t("Form key")}
    <input required maxLength={64} pattern="[a-z0-9]+(?:-[a-z0-9]+)*" autoCapitalize="none" autoComplete="off"
      spellCheck={false} value={value} onChange={event => change(event.target.value.toLowerCase())} />
    <small>{t("Use lowercase letters, numbers, and single hyphens. The key stays fixed after creation.")}</small>
  </label>;
}

function ContactFormConfigurationFields({ value, change, t }: {
  value: WebsiteContactFormConfiguration; change: (value: WebsiteContactFormConfiguration) => void; t: Translate;
}) {
  return <>
    <label>{t("Form title")}
      <input maxLength={120} required value={value.title} onChange={event => change({ ...value, title: event.target.value })} />
    </label>
    <label className="website-contact-form-checkbox">
      <input type="checkbox" checked={value.storeInbox} onChange={event => change({ ...value, storeInbox: event.target.checked })} />
      {t("Store submissions in the inbox")}
    </label>
    <label>{t("Inbox retention in days")}
      <input type="number" required min={1} max={365} step={1} value={value.retentionDays || ""}
        onChange={event => change({ ...value, retentionDays: Number(event.target.value) })} />
    </label>
    <fieldset className="website-contact-form-delivery">
      <legend>{t("Email delivery")}</legend>
      <ol>
        {value.emailRecipients.map((email, index) => <li key={index}>
          <label>{t("Recipient email") + " " + (index + 1)}
            <input type="email" required maxLength={254} value={email} autoCapitalize="none" spellCheck={false}
              onChange={event => change({ ...value, emailRecipients: value.emailRecipients.map((entry, position) => position === index ? event.target.value : entry) })} />
          </label>
          <button type="button" aria-label={t("Remove recipient") + " " + (index + 1)}
            onClick={() => change({ ...value, emailRecipients: value.emailRecipients.filter((_, position) => position !== index) })}>
            {t("Remove recipient")}
          </button>
        </li>)}
      </ol>
      <div className="website-page-actions"><button type="button" disabled={value.emailRecipients.length >= maxRecipients}
        onClick={() => change({ ...value, emailRecipients: [...value.emailRecipients, ""] })}>{t("Add recipient")}</button></div>
      <label>{t("Email subject")}
        <input maxLength={160} required={value.emailRecipients.length > 0} value={value.emailSubject}
          onChange={event => change({ ...value, emailSubject: event.target.value })} />
      </label>
      {!value.storeInbox && !value.emailRecipients.length && <p>{t("Choose inbox storage or email delivery to receive submissions.")}</p>}
    </fieldset>
  </>;
}

function ArchivedFormSummary({ form, t }: { form: WebsiteContactForm; t: Translate }) {
  return <dl className="website-contact-form-summary">
    <dt>{t("Form title")}</dt><dd data-no-translate>{form.title}</dd>
    <dt>{t("Inbox storage")}</dt><dd>{t(form.storeInbox ? "Enabled" : "Disabled")}</dd>
    <dt>{t("Inbox retention in days")}</dt><dd>{form.retentionDays}</dd>
    <dt>{t("Email recipients")}</dt><dd>{form.emailRecipients.length
      ? <ul>{form.emailRecipients.map(email => <li key={email} data-no-translate>{email}</li>)}</ul> : t("None")}</dd>
    {form.emailSubject && <><dt>{t("Email subject")}</dt><dd data-no-translate>{form.emailSubject}</dd></>}
  </dl>;
}

function ContactFormLibrary({ departmentId, csrfToken, language, t, onChanged, onOpenInbox, refresh: externalRefresh = 0 }: Props) {
  const [started, setStarted] = useState(false);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(firstSearch);
  const [result, setResult] = useState<{ search: Search; data: Page } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [listError, setListError] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null);
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const numbers = new Intl.NumberFormat(language);

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setListError("");
    void searchWebsiteContactForms(departmentId, search.q, search.archived, search.offset, controller.signal).then(data => {
      if (!controller.signal.aborted) setResult({ search, data });
    }).catch(reason => {
      if (!controller.signal.aborted) setListError(reason instanceof Error ? reason.message : listFailure);
    });
    return () => controller.abort();
  }, [departmentId, externalRefresh, refresh, search, started]);

  useEffect(() => () => pending.current?.abort(), []);

  async function operate<T>(call: (signal: AbortSignal) => Promise<T>, adopt: (data: T) => void, fallback: string) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true); setError(""); setNotice("");
    try {
      const value = await call(controller.signal);
      if (!controller.signal.aborted) adopt(value);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : fallback);
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function adopt(form: WebsiteContactForm) {
    setEditor({ mode: "edit", form, draft: formConfiguration(form) });
    setConfirmArchive(false);
  }

  function changed(message: string) {
    setNotice(message);
    setRefresh(value => value + 1);
    onChanged?.();
  }

  function openForm(id: string) {
    void operate(signal => requestWebsiteContactForm(departmentId, id, signal), adopt, loadFailure);
  }

  function showNewForm() {
    setEditor({ mode: "create", key: "", draft: newConfiguration() });
    setConfirmArchive(false); setError(""); setNotice("");
  }

  function find(newMode = search.archived) {
    setSearch({ ...firstSearch, q: query.trim(), archived: newMode });
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    if (editor.mode === "edit") {
      if (editor.form.archivedAt || confirmArchive) return;
      const { id, revision } = editor.form;
      void operate(signal => request<WebsiteContactForm>(departmentId, "/" + encodeURIComponent(id), signal, saveFailure, {
        method: "PUT", csrfToken, body: { ...normalized(editor.draft), expectedRevision: revision },
      }), form => { adopt(form); changed("Website contact form saved."); }, saveFailure);
      return;
    }

    const duplicate = editor.mode === "duplicate";
    const suffix = duplicate ? "/" + encodeURIComponent(editor.form.id) + "/duplicate" : "";
    const body = duplicate ? { key: editor.key.trim(), title: editor.title.trim(), expectedRevision: editor.form.revision }
      : { ...normalized(editor.draft), key: editor.key.trim() };
    void operate(signal => request<WebsiteContactForm>(departmentId, suffix, signal, saveFailure, { method: "POST", csrfToken, body }), form => {
      setQuery(""); setSearch({ ...firstSearch }); adopt(form);
      changed(duplicate ? "Website contact form duplicated." : "Website contact form created.");
    }, saveFailure);
  }

  function archive() {
    if (editor?.mode !== "edit" || !confirmArchive || editor.form.archivedAt) return;
    const { id, revision } = editor.form;
    void operate(signal => request<void>(departmentId, "/" + encodeURIComponent(id), signal, archiveFailure, {
      method: "DELETE", csrfToken, body: { expectedRevision: revision },
    }), () => {
      setEditor(null); setConfirmArchive(false);
      setResult(page => page && { ...page, data: { ...page.data, forms: page.data.forms.filter(form => form.id !== id) } });
      changed("Website contact form archived.");
    }, archiveFailure);
  }

  const current = result?.search === search ? result.data : null;
  const previous = search.previous.at(-1);
  const next = current?.nextOffset ?? null;
  const selected = editor && editor.mode !== "create" ? editor.form : null;
  const editing = editor?.mode === "edit";
  const archived = Boolean(editing && selected?.archivedAt);
  const heading = editor?.mode === "create" ? "Create contact form" : editor?.mode === "duplicate" ? "Duplicate contact form" : "Contact form settings";

  return <details className="module-card website-contact-form-library" onToggle={event => { if (event.currentTarget.open) setStarted(true); }}>
    <summary>{t("Website contact forms")}</summary>
    {started && <>
      <form className="website-page-actions" onSubmit={event => { event.preventDefault(); find(); }}>
        <label>{t("Search contact forms")}<input type="search" maxLength={120} value={query} onChange={event => setQuery(event.target.value)} /></label>
        <button type="submit">{t("Search")}</button>
        <button type="button" disabled={busy} onClick={showNewForm}>{t("Create contact form")}</button>
      </form>
      <div className="website-page-actions" role="group" aria-label={t("Contact form status")}>
        <button type="button" aria-pressed={!search.archived} onClick={() => find(false)}>{t("Active forms")}</button>
        <button type="button" aria-pressed={search.archived} onClick={() => find(true)}>{t("Archived forms")}</button>
      </div>
      {listError && <p role="alert">{t(listError)} <button type="button" onClick={() => setRefresh(value => value + 1)}>{t("Retry")}</button></p>}
      {error && <p role="alert">{t(error)}</p>}
      {notice && <p role="status">{t(notice)}</p>}
      <div className="website-contact-form-library-grid">
        <section aria-label={t("Contact forms")}>
          {!current && !listError && <p role="status">{t("Loading contact forms…")}</p>}
          {current?.forms.length === 0 && <p>{t("No contact forms match this search.")}</p>}
          {!!current?.forms.length && <ul className="website-contact-form-list">
            {current.forms.map(form => <li key={form.id}>
              <button type="button" aria-pressed={selected?.id === form.id} disabled={busy} onClick={() => openForm(form.id)}>
                <strong data-no-translate>{form.title}</strong>
                <small data-no-translate>{form.key}</small>
                <small>{t(formStatus(form))}</small>
                <small>{t("Inbox submissions")} · {numbers.format(form.submissionCount)}</small>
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
        </section>
        {editor && <section className="website-contact-form-editor" aria-label={t(heading)}>
          <h3>{t(heading)}</h3>
          {selected && editing && <p>{t("Form key")} <strong data-no-translate>{selected.key}</strong> · {t(formStatus(selected))}</p>}
          {archived && selected ? <ArchivedFormSummary form={selected} t={t} /> : <form onSubmit={save}>
            <fieldset disabled={busy || confirmArchive}>
              {editor.mode !== "edit" && <KeyField value={editor.key} change={key => setEditor({ ...editor, key })} t={t} />}
              {editor.mode === "duplicate" ? <label>{t("Form title")}
                <input required maxLength={120} value={editor.title} onChange={event => setEditor({ ...editor, title: event.target.value })} />
              </label> : <ContactFormConfigurationFields value={editor.draft} change={draft => setEditor({ ...editor, draft })} t={t} />}
              <div className="website-page-actions">
                <button type="submit" className="button button-primary" disabled={editor.mode === "edit"
                  && JSON.stringify(normalized(editor.draft)) === JSON.stringify(formConfiguration(editor.form))}>
                  {t(editor.mode === "duplicate" ? "Duplicate contact form" : "Save contact form")}
                </button>
              </div>
            </fieldset>
          </form>}
          <div className="website-page-actions">
            {editing && selected && <>
              <button type="button" disabled={busy || confirmArchive} onClick={() => openForm(selected.id)}>{t("Reload form details")}</button>
              <button type="button" disabled={busy || confirmArchive} onClick={() => {
                setError(""); setNotice(""); setEditor({ mode: "duplicate", form: selected, key: "", title: selected.title });
              }}>{t("Duplicate contact form")}</button>
              {onOpenInbox && <button type="button" disabled={busy || confirmArchive} onClick={() => onOpenInbox(selected)}>{t("View form inbox")}</button>}
              {!archived && <button type="button" disabled={busy || confirmArchive} onClick={() => setConfirmArchive(true)}>{t("Archive contact form")}</button>}
            </>}
            <button type="button" disabled={busy || confirmArchive} onClick={() => {
              if (editor.mode === "duplicate") adopt(editor.form); else setEditor(null);
              setError(""); setNotice("");
            }}>{t(editor.mode === "duplicate" ? "Cancel" : "Close")}</button>
          </div>
          {confirmArchive && <div className="website-contact-form-archive" role="group" aria-label={t("Confirm contact form archive")}>
            <p>{t("Archiving stops new submissions. Existing inbox submissions remain until they expire or are deleted.")}</p>
            <div className="website-page-actions">
              <button type="button" disabled={busy} onClick={() => setConfirmArchive(false)}>{t("Cancel")}</button>
              <button type="button" className="button button-danger" disabled={busy} onClick={archive}>{t("Archive form permanently")}</button>
            </div>
          </div>}
        </section>}
      </div>
    </>}
  </details>;
}

export function WebsiteContactFormLibrary(props: Props) {
  return <ContactFormLibrary key={props.departmentId} {...props} />;
}
