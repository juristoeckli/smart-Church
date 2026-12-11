import { useEffect, useState } from "react";
import type { ModuleContext } from "../../module-registry";
import { requestWebsiteContactForm, searchWebsiteContactForms, type WebsiteContactForm, type WebsiteContactFormRow } from "./WebsiteContactFormLibrary";
import { WebsitePageImageBlockFields, WebsitePageImageBlockPreview } from "./WebsitePageImageBlocks";
import "./website-contact-form-block.css";

export type WebsiteContactFormBlock = {
  type: "contact-form"; formId: string; label: string; description: string; imageId: string | null;
  layout: "stacked" | "split"; opensAt: string | null; closesAt: string | null;
};
type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Props = { block: WebsiteContactFormBlock; scope: Scope; t: Translate; refresh?: number; imageRefresh?: number };
type Search = { q: string; offset: number; previous: number[] };

export const emptyWebsiteContactFormBlock: WebsiteContactFormBlock = {
  type: "contact-form", formId: "", label: "", description: "", imageId: null, layout: "stacked", opensAt: null, closesAt: null,
};

const firstSearch: Search = { q: "", offset: 0, previous: [] };
const unavailable = "The selected contact form is unavailable.";

function validInstant(value: string | null) {
  return value === null || (/^[0-9]{4}-/.test(value) && !value.startsWith("0000-") && Number.isFinite(Date.parse(value)));
}

export function websiteContactFormBlockReady(block: WebsiteContactFormBlock) {
  return Boolean(block.formId && validInstant(block.opensAt) && validInstant(block.closesAt)
    && (!block.opensAt || !block.closesAt || Date.parse(block.opensAt) < Date.parse(block.closesAt)));
}

function instant(localInput: string) {
  if (!localInput) return null;
  const value = new Date(localInput + "Z");
  return Number.isFinite(value.getTime()) ? value.toISOString() : localInput + "Z";
}

function useContactForm(departmentId: string, id: string, refresh: number) {
  const key = departmentId + ":" + id + ":" + refresh;
  const [result, setResult] = useState<{ key: string; form: WebsiteContactForm | null } | null>(null);
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    void requestWebsiteContactForm(departmentId, id, controller.signal).then(form => {
      if (!controller.signal.aborted) setResult({ key, form });
    }).catch(() => {
      if (!controller.signal.aborted) setResult({ key, form: null });
    });
    return () => controller.abort();
  }, [departmentId, id, key]);
  return id && result?.key === key ? result : null;
}

function stateName(form: WebsiteContactForm) {
  if (form.archivedAt) return "Archived";
  return form.storeInbox || form.emailRecipients.length ? "Ready to receive submissions" : "Delivery needs setup";
}

function FormPicker({ departmentId, selected, t, refresh, select }: {
  departmentId: string; selected: string; t: Translate; refresh: number; select: (id: string) => void;
}) {
  const [open, setOpen] = useState(!selected);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(firstSearch);
  const [listed, setListed] = useState<{ key: string; search: Search; rows: WebsiteContactFormRow[] | null; nextOffset: number | null } | null>(null);
  const key = departmentId + ":" + refresh;
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void searchWebsiteContactForms(departmentId, search.q, false, search.offset, controller.signal).then(page => {
      if (!controller.signal.aborted) setListed({ key, search, rows: page.forms, nextOffset: page.nextOffset });
    }).catch(() => {
      if (!controller.signal.aborted) setListed({ key, search, rows: null, nextOffset: null });
    });
    return () => controller.abort();
  }, [departmentId, key, open, search]);

  function find() { setSearch({ ...firstSearch, q: query.trim() }); }
  const page = listed?.key === key && listed.search === search ? listed : null;
  const previous = search.previous.at(-1);
  const next = page?.nextOffset ?? null;
  return <details className="website-contact-block-picker" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Choose a contact form")}</summary>
    {open && <>
      <div className="website-page-actions">
        <label>{t("Search contact forms")}<input type="search" maxLength={120} value={query}
          onChange={event => setQuery(event.target.value)} onKeyDown={event => {
            if (event.key === "Enter") { event.preventDefault(); find(); }
          }} /></label>
        <button type="button" onClick={find}>{t("Search")}</button>
      </div>
      {!page && <p role="status">{t("Loading contact forms…")}</p>}
      {page && !page.rows && <p role="alert">{t("Could not load website contact forms.")} <button type="button" onClick={find}>{t("Retry")}</button></p>}
      {page?.rows?.length === 0 && <p>{t("No contact forms match this search.")}</p>}
      {!!page?.rows?.length && <ul className="website-contact-block-results">
        {page.rows.map(form => <li key={form.id}><button type="button" disabled={selected === form.id} aria-pressed={selected === form.id}
          onClick={() => { select(form.id); setOpen(false); }}>
          <strong data-no-translate>{form.title}</strong><small data-no-translate>{form.key}</small><small>{t(stateName(form))}</small>
        </button></li>)}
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
  </details>;
}

export function WebsiteContactFormBlockFields({ block, scope, t, refresh = 0, imageRefresh = 0, onChange }: Props
  & { onChange: (value: WebsiteContactFormBlock) => void }) {
  const current = useContactForm(scope.departmentId, block.formId, refresh);
  const form = current?.form;
  const [imagesOpen, setImagesOpen] = useState(false);
  return <div className="website-contact-block-fields">
    {block.formId && <p>{form ? <><strong data-no-translate>{form.title}</strong> · {t(stateName(form))}</>
      : t(current ? unavailable : "Loading contact form details…")}</p>}
    <FormPicker departmentId={scope.departmentId} selected={block.formId} t={t} refresh={refresh} select={formId => onChange({ ...block, formId })} />
    <label>{t("Contact form heading")}
      <input maxLength={120} value={block.label} placeholder={form?.title} onChange={event => onChange({ ...block, label: event.target.value })} />
    </label>
    <label>{t("Contact form description")}
      <textarea maxLength={4000} rows={4} value={block.description} onChange={event => onChange({ ...block, description: event.target.value })} />
    </label>
    <label>{t("Contact form layout")}
      <select value={block.layout} onChange={event => onChange({ ...block, layout: event.target.value === "split" ? "split" : "stacked" })}>
        <option value="stacked">{t("Stacked layout")}</option><option value="split">{t("Side-by-side layout")}</option>
      </select>
    </label>
    <details className="website-contact-block-picker" onToggle={event => setImagesOpen(event.currentTarget.open)}>
      <summary>{t("Contact form image")} · {t("Optional")}</summary>
      {imagesOpen && <>
        <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: block.imageId ?? "" }} scope={scope} t={t} refresh={imageRefresh}
          onChange={image => { if (image.type === "image") onChange({ ...block, imageId: image.imageId || null }); }} />
        {block.imageId && <button type="button" onClick={() => onChange({ ...block, imageId: null })}>{t("Clear image")}</button>}
      </>}
    </details>
    <div className="website-contact-block-schedule">
      <label>{t("Opens at (UTC)")}
        <input type="datetime-local" step=".001" value={block.opensAt?.slice(0, -1) ?? ""} onChange={event => onChange({
          ...block, opensAt: instant(event.target.value),
        })} />
      </label>
      <label>{t("Closes at (UTC)")}
        <input type="datetime-local" step=".001" value={block.closesAt?.slice(0, -1) ?? ""} onChange={event => onChange({
          ...block, closesAt: instant(event.target.value),
        })} />
      </label>
    </div>
    <p>{t("Leave either date blank for an open-ended schedule.")}</p>
    {!block.formId && <p role="status">{t("Choose a contact form before saving.")}</p>}
    {block.formId && !websiteContactFormBlockReady(block) && <p role="status">{t("Use valid dates and set the closing time after the opening time.")}</p>}
  </div>;
}

function ContactFormPreviewFields({ t }: { t: Translate }) {
  return <fieldset disabled className="website-contact-block-preview-fields" aria-label={t("Contact form submission preview")}>
    <label>{t("First name")}<input /></label>
    <label>{t("Last name")}<input /></label>
    <label>{t("Email")}<input type="email" /></label>
    <label>{t("Message")}<textarea rows={3} /></label>
    <button type="button">{t("Send message")}</button>
  </fieldset>;
}

export function WebsiteContactFormBlockPreview({ block, scope, t, refresh = 0, imageRefresh = 0 }: Props) {
  const current = useContactForm(scope.departmentId, block.formId, refresh);
  const form = current?.form;
  const time = new Intl.DateTimeFormat(scope.language, { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" });
  const now = Date.now();
  const inSchedule = (!block.opensAt || Date.parse(block.opensAt) <= now) && (!block.closesAt || now < Date.parse(block.closesAt));
  const ready = Boolean(form && !form.archivedAt && (form.storeInbox || form.emailRecipients.length));
  return <section className="block website-contact-block-preview" data-layout={block.layout}>
    <div>
      <h3 data-no-translate>{block.label || form?.title || t("Contact form")}</h3>
      {block.description && <p className="website-contact-block-description" data-no-translate>{block.description}</p>}
      {block.imageId && <WebsitePageImageBlockPreview block={{ type: "image", label: "", imageId: block.imageId }}
        scope={scope} t={t} refresh={imageRefresh} />}
      {block.opensAt && validInstant(block.opensAt) && <p>{t("Opens at (UTC)")} <time dateTime={block.opensAt}>{time.format(new Date(block.opensAt))}</time></p>}
      {block.closesAt && validInstant(block.closesAt) && <p>{t("Closes at (UTC)")} <time dateTime={block.closesAt}>{time.format(new Date(block.closesAt))}</time></p>}
    </div>
    {ready && inSchedule ? <ContactFormPreviewFields t={t} />
      : <p role="status">{t(!block.formId ? "Choose a contact form before saving." : !current ? "Loading contact form details…"
        : !form || form.archivedAt ? unavailable : !ready ? "Delivery needs setup" : "The contact form is closed at this time.")}</p>}
  </section>;
}
