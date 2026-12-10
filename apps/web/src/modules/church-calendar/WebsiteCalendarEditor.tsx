import { useEffect, useRef, useState, type FormEvent } from "react";
import { calendarAppointmentLinkFromHash, calendarAppointmentLinkPath } from "@smart-church/contracts";
import { translateModuleText, type ModuleSettingsContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import "./website-calendar-settings.css";
import "./website-calendar-editor.css";

type Props = ModuleSettingsContext & { importGeneration?: number };
type Customization = { previewTitle: string | null; previewText: string | null; hidden: boolean; revision: number };
type Occurrence = Customization & {
  appointmentId: string;
  originalStart: string;
  calendarId: string;
  calendarName: string;
  startsAt: string;
  sourceTitle: string;
  sourcePath: string;
};
type OccurrencePage = { occurrences: Occurrence[]; nextOffset: number | null };
type Search = { query: string; offset: number; refreshDraft?: boolean };
type Draft = {
  source: Occurrence;
  title: string;
  text: string;
  hidden: boolean;
  conflicted: boolean;
  reloaded: boolean;
};

const route = "/api/modules/church-calendar/website-calendar/editor-occurrences";
const translations = translationsForModule("church-calendar");
const titleLimit = 160;
const textLimit = 2_000;
const searchLimit = 120;
const noPage: OccurrencePage = { occurrences: [], nextOffset: null };
const missing = "An eligible imported occurrence was not found.";
const stale = "This occurrence customization changed. Reload before saving.";
const allowedErrors = new Set([
  missing,
  stale,
  "Site administrator access is required to edit Website Calendar occurrences.",
  "Website Calendar editing is temporarily unavailable.",
  "Calendar is disabled for this location.",
  "This location is read-only.",
  "Choose a valid original occurrence start.",
  "Enter valid plain text for the website preview.",
]);

function occurrenceKey({ appointmentId, originalStart }: Occurrence) {
  return `${appointmentId}/${originalStart}`;
}

function sameOccurrence(first: Occurrence, second: Occurrence) {
  return occurrenceKey(first) === occurrenceKey(second);
}

function draftFor(source: Occurrence): Draft {
  return { source, title: source.previewTitle ?? "", text: source.previewText ?? "", hidden: source.hidden, conflicted: false, reloaded: false };
}

function rebasedDraft(current: Draft, source: Occurrence): Draft {
  return {
    source,
    title: (current.title.trim() || null) === current.source.previewTitle ? source.previewTitle ?? "" : current.title,
    text: (current.text.trim() || null) === current.source.previewText ? source.previewText ?? "" : current.text,
    hidden: current.hidden === current.source.hidden ? source.hidden : current.hidden,
    conflicted: false,
    reloaded: true,
  };
}

function safeSourcePath(occurrence: Occurrence, departmentId: string) {
  if (!occurrence.sourcePath.startsWith("/#")) return null;
  const target = calendarAppointmentLinkFromHash(occurrence.sourcePath.slice(1));
  return target?.departmentId === departmentId.toLowerCase() && target.appointmentId === occurrence.appointmentId.toLowerCase()
    && target.originalStartAt === occurrence.originalStart && target.date === occurrence.startsAt.slice(0, 10)
    ? calendarAppointmentLinkPath(target)
    : null;
}

async function errorMessage(response: Response, fallback: string) {
  const result = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof result?.error === "string" && allowedErrors.has(result.error) ? result.error : fallback;
}

function WebsiteCalendarEditorLocation({ departmentId, language, csrfToken, importGeneration }: Props) {
  const t = (message: string) => translateModuleText(message, translations, language);
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState<Search>({ query: "", offset: 0 });
  const [previousOffsets, setPreviousOffsets] = useState<number[]>([]);
  const [page, setPage] = useState<OccurrencePage>(noPage);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");
  const [copyFallback, setCopyFallback] = useState<{ occurrence: string; url: string } | null>(null);
  const listRequest = useRef<AbortController | null>(null);
  const locationRequest = useRef<AbortController | null>(null);
  const pendingSave = useRef(false);
  const seenImport = useRef(importGeneration);

  useEffect(() => {
    const controller = new AbortController();
    locationRequest.current = controller;
    return () => controller.abort();
  }, [departmentId]);

  useEffect(() => {
    const controller = new AbortController();
    listRequest.current = controller;
    setLoading(true);
    setLoadError("");
    setCopyFallback(null);
    const params = new URLSearchParams({ q: search.query, offset: String(search.offset) });
    const fallback = "Could not load imported calendar occurrences.";
    void fetch(`${route}?${params}`, {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw new Error(await errorMessage(response, fallback));
      return await response.json() as OccurrencePage;
    }).then(data => {
      if (controller.signal.aborted) return;
      setPage(data);
      setDraft(current => {
        if (!current) return current;
        const fresh = data.occurrences.find(item => sameOccurrence(item, current.source));
        if (!fresh) return current;
        if (search.refreshDraft) return rebasedDraft(current, fresh);
        return fresh.revision === current.source.revision ? current : { ...current, conflicted: true };
      });
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return;
      setPage(noPage);
      setLoadError(reason instanceof Error && allowedErrors.has(reason.message) ? reason.message : fallback);
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, search]);

  useEffect(() => {
    if (saving || seenImport.current === importGeneration) return;
    seenImport.current = importGeneration;
    listRequest.current?.abort();
    setLoading(true);
    setPage(noPage);
    setSearch(current => ({ query: current.query, offset: current.offset }));
  }, [saving, importGeneration]);

  const title = draft?.title.trim() || null;
  const text = draft?.text.trim() || null;
  const overTitleLimit = Boolean(title && [...title].length > titleLimit);
  const overTextLimit = Boolean(text && [...text].length > textLimit);
  const dirty = Boolean(draft && (
    draft.source.previewTitle !== title || draft.source.previewText !== text || draft.source.hidden !== draft.hidden
  ));
  const busy = loading || saving;

  function browse(query: string, offset: number, refreshDraft = false) {
    listRequest.current?.abort();
    setLoading(true);
    setSaveError("");
    setNotice("");
    setPage(noPage);
    setSearch({ query, offset, refreshDraft });
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = searchInput.trim();
    if (saving || [...query].length > searchLimit) return;
    setPreviousOffsets([]);
    browse(query, 0);
  }

  function editOccurrence(occurrence: Occurrence) {
    if (draft && sameOccurrence(draft.source, occurrence)) return;
    if (!dirty || window.confirm(t("Discard unsaved changes to the other occurrence?"))) {
      setDraft(draftFor(occurrence));
      setSaveError("");
      setNotice("");
    }
  }

  function updateDraft(changes: Partial<Pick<Draft, "title" | "text" | "hidden">>) {
    setDraft(current => current && { ...current, ...changes });
    setNotice("");
  }

  async function saveCustomization(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = locationRequest.current;
    if (!draft || !dirty || draft.conflicted || overTitleLimit || overTextLimit || !controller || busy || pendingSave.current) return;
    if (controller.signal.aborted || !page.occurrences.some(item => sameOccurrence(item, draft.source))) return;

    const { source, hidden } = draft;
    pendingSave.current = true;
    setSaving(true);
    setSaveError("");
    setNotice("");
    try {
      const response = await fetch(`${route}/${encodeURIComponent(source.appointmentId)}/customization`, {
        method: "PUT", cache: "no-store", signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ originalStart: source.originalStart, expectedRevision: source.revision, previewTitle: title, previewText: text, hidden }),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await errorMessage(response, response.status === 409 ? stale : "Could not save the website preview.");
        if (controller.signal.aborted) return;
        if (message === missing) browse(search.query, search.offset);
        if (response.status === 409) setDraft(current => current && { ...current, conflicted: true, reloaded: false });
        setSaveError(message);
        return;
      }
      const customization = await response.json() as Customization;
      if (controller.signal.aborted) return;
      const updated = { ...source, ...customization };
      setPage(current => ({ ...current, occurrences: current.occurrences.map(item => sameOccurrence(item, source) ? { ...item, ...customization } : item) }));
      setDraft(draftFor(updated));
      setNotice("Website preview saved.");
    } catch {
      if (!controller.signal.aborted) setSaveError("Could not save the website preview.");
    } finally {
      pendingSave.current = false;
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  async function copySource(occurrence: Occurrence, path: string) {
    const controller = locationRequest.current;
    if (!controller || controller.signal.aborted) return;
    const url = window.location.origin + path;
    setCopyFallback(null);
    try {
      await navigator.clipboard.writeText(url);
      if (!controller.signal.aborted) setNotice("Source appointment link copied.");
    } catch {
      if (!controller.signal.aborted) setCopyFallback({ occurrence: occurrenceKey(occurrence), url });
    }
  }

  return <section className="website-calendar-settings website-calendar-editor" aria-label={t("Website Calendar editor")} aria-busy={busy}>
    <h3>{t("Website Calendar editor")}</h3>
    <p>{t("Edit what website visitors see for imported appointments.")}</p>
    <form onSubmit={submitSearch}>
      <label>{t("Search imported occurrences")}
        <input type="search" value={searchInput} maxLength={searchLimit * 2} disabled={saving}
          onChange={event => setSearchInput(event.target.value)} />
      </label>
      <div className="form-actions">
        <button className="button button-secondary" type="submit" disabled={saving || [...searchInput.trim()].length > searchLimit}>
          {t("Search occurrences")}
        </button>
      </div>
    </form>
    {loading && <p role="status">{t("Loading imported calendar occurrences…")}</p>}
    {loadError && <p role="alert">{t(loadError)}</p>}
    {saveError && <p role="alert">{t(saveError)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {loadError && <button className="button button-secondary" type="button" disabled={busy}
      onClick={() => browse(search.query, search.offset, search.refreshDraft)}>{t("Reload imported occurrences")}</button>}
    {!loading && !loadError && !page.occurrences.length && <p>{t("No eligible imported occurrences found.")}</p>}
    {page.occurrences.length > 0 && <ul>
      {page.occurrences.map(occurrence => {
        const path = safeSourcePath(occurrence, departmentId);
        const key = occurrenceKey(occurrence);
        const editing = draft && sameOccurrence(draft.source, occurrence) ? draft : null;
        const startsAt = new Date(occurrence.startsAt + "Z");
        return <li className="website-calendar-occurrence" key={key}>
          <div>
            <strong>{occurrence.sourceTitle}</strong>
            <p>{occurrence.calendarName} · <time dateTime={occurrence.startsAt}>{startsAt.toLocaleString(language, { timeZone: "UTC" })}</time></p>
            {occurrence.previewTitle && <p>{t("Website preview title")} · {occurrence.previewTitle}</p>}
            {occurrence.hidden && <p>{t("Hidden on the website")}</p>}
          </div>
          <div className="form-actions">
            <button className="button button-secondary" type="button" disabled={busy} aria-expanded={Boolean(editing)}
              aria-label={`${t("Edit website preview for")} ${occurrence.sourceTitle}`}
              onClick={() => editOccurrence(occurrence)}>{t("Edit website preview")}</button>
            {path && <>
              <a className="button button-secondary" href={path} target="_blank" rel="noopener noreferrer">{t("Open source appointment")}</a>
              <button className="button button-secondary" type="button" onClick={() => void copySource(occurrence, path)}>
                {t("Copy source appointment link")}
              </button>
            </>}
          </div>
          {copyFallback?.occurrence === key && <label>{t("Copy this link to the source appointment")}
            <input value={copyFallback.url} readOnly onFocus={event => event.currentTarget.select()} />
          </label>}
          {editing && <form className="website-calendar-occurrence-form" onSubmit={event => void saveCustomization(event)}>
            {editing.conflicted && <>
              <p role="status">{t("Reload the saved occurrence and review your draft before saving.")}</p>
              <button className="button button-secondary" type="button" disabled={busy}
                onClick={() => browse(search.query, search.offset, true)}>{t("Reload saved occurrence")}</button>
            </>}
            {editing.reloaded && <p role="status">{t("Saved occurrence reloaded. Review your draft before saving.")}</p>}
            <fieldset disabled={busy || editing.conflicted}>
              <legend>{t("Website preview")}</legend>
              <label>{t("Website preview title")}
                <input value={editing.title} maxLength={titleLimit * 2} placeholder={occurrence.sourceTitle}
                  onChange={event => updateDraft({ title: event.target.value })} />
              </label>
              {overTitleLimit && <p>{t("Use up to 160 characters for the website preview title.")}</p>}
              <label>{t("Website preview text")}
                <textarea value={editing.text} maxLength={textLimit * 2} rows={5}
                  onChange={event => updateDraft({ text: event.target.value })} />
              </label>
              {overTextLimit && <p>{t("Use up to 2,000 characters for the website preview text.")}</p>}
              <label className="website-calendar-publish">
                <input type="checkbox" checked={editing.hidden} onChange={event => updateDraft({ hidden: event.target.checked })} />
                <span>{t("Hide this occurrence on the website")}</span>
              </label>
            </fieldset>
            <div className="form-actions">
              <button className="button button-secondary" type="button" disabled={busy || editing.conflicted || (!title && !text && !editing.hidden)}
                onClick={() => updateDraft({ title: "", text: "", hidden: false })}>{t("Reset to source")}</button>
              <button className="button button-primary" type="submit" disabled={busy || editing.conflicted || !dirty || overTitleLimit || overTextLimit}>
                {t(saving ? "Saving…" : "Save website preview")}
              </button>
              <button className="button button-secondary" type="button" disabled={saving} onClick={() => {
                setDraft(null);
                setSaveError("");
                setNotice("");
              }}>{t("Cancel preview edit")}</button>
            </div>
          </form>}
        </li>;
      })}
    </ul>}
    {(previousOffsets.length > 0 || page.nextOffset !== null) && <div className="form-actions">
      <button className="button button-secondary" type="button" disabled={busy || !previousOffsets.length} onClick={() => {
        const previous = previousOffsets.at(-1);
        if (previous === undefined) return;
        setPreviousOffsets(current => current.slice(0, -1));
        browse(search.query, previous);
      }}>{t("Previous occurrence page")}</button>
      <button className="button button-secondary" type="button" disabled={busy || page.nextOffset === null} onClick={() => {
        if (page.nextOffset === null) return;
        setPreviousOffsets(current => [...current, search.offset]);
        browse(search.query, page.nextOffset);
      }}>{t("Next occurrence page")}</button>
    </div>}
  </section>;
}

export function WebsiteCalendarEditor(props: Props) {
  return <WebsiteCalendarEditorLocation key={props.departmentId} {...props} />;
}
