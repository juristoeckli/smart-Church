import { useEffect, useRef, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "../../module-registry";
import { translationsForModule } from "../translations";
import { validPeopleSectionSelection, WebsitePeopleSectionChoices, type PeopleSectionSelection } from "./WebsitePeopleSectionChoices";
import "./website-people-import.css";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage };
type Fields = { title: string; maxCards: number; showEmail: boolean; showPhone: boolean; showPortraits: boolean; hideContact?: boolean; selection: PeopleSectionSelection };
type Section = Fields & { id: string; revision: number; publishedAt: string | null };
type Draft = Fields & { id?: string; revision?: number };
type Change = { method: "POST" | "PUT" | "DELETE"; body: object };

const endpoint = "/api/modules/people-records/website-people/sections";
const publicEndpoint = "/api/public/people-records/website-people/sections/";
const translations = translationsForModule("people-records");
const newSection: Draft = {
  title: "", maxCards: 12, showEmail: false, showPhone: false, showPortraits: false, hideContact: false, selection: { mode: "cards", cardIds: [] },
};

async function request<T>({ departmentId, csrfToken }: Props, path: string, signal: AbortSignal, change?: Change) {
  const response = await fetch(endpoint + path, {
    signal, cache: "no-store",
    headers: { "x-department-id": departmentId, ...(change && { "x-csrf-token": csrfToken, "content-type": "application/json" }) },
    ...(change && { method: change.method, body: JSON.stringify(change.body) }),
  });
  if (response.status === 204) return undefined as T;
  const data = await response.json().catch(() => null) as (T & { error?: unknown }) | null;
  if (!response.ok) {
    const error = data?.error;
    throw new Error(response.status < 500 && typeof error === "string" && error.length <= 180
      ? error : "Could not update Website People sections.");
  }
  return data as T;
}

function SectionPanel(props: Props) {
  const { departmentId, csrfToken, language } = props;
  const t = (value: string) => translateModuleText(value, translations, language);
  const [sections, setSections] = useState<Section[] | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [revision, setRevision] = useState(0);
  const [remove, setRemove] = useState<Section | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const mutation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void request<{ sections: Section[] }>({ departmentId, csrfToken, language }, "", controller.signal)
      .then(data => { if (!controller.signal.aborted) setSections(data.sections); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load Website People sections."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, revision]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function change(path: string, payload: Change, message: string) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true);
    setStatus("");
    setError("");
    try {
      await request<Section>(props, path, controller.signal, payload);
      if (!controller.signal.aborted) {
        setDraft(null);
        setRemove(null);
        setStatus(message);
        setRevision(value => value + 1);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update Website People sections.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save() {
    if (!draft || !draft.title.trim() || !validPeopleSectionSelection(draft.selection)) return;
    const { title, maxCards, showEmail, showPhone, showPortraits, hideContact, selection, id } = draft;
    const fields: Fields = { title: title.trim(), maxCards, showEmail, showPhone, showPortraits, hideContact, selection };
    void change(id ? "/" + id : "", {
      method: id ? "PUT" : "POST",
      body: id ? { ...fields, expectedRevision: draft.revision } : fields,
    }, "Website People section saved.");
  }

  const disabled = loading || busy;
  const canSave = draft && draft.title.trim().length > 0 && Number.isInteger(draft.maxCards)
    && draft.maxCards >= 1 && draft.maxCards <= 100 && validPeopleSectionSelection(draft.selection);
  return <section aria-label={t("Website People sections")} aria-busy={disabled}>
    {error && <div><p role="alert">{t(error)}</p><button type="button" disabled={disabled} onClick={() => {
      setDraft(null); setRemove(null); setError(""); setRevision(value => value + 1);
    }}>{t("Reload People sections")}</button></div>}
    {status && <p role="status">{t(status)}</p>}
    {loading && <p role="status">{t("Loading Website People sections…")}</p>}
    <button type="button" className="button button-secondary" disabled={disabled || Boolean(draft) || Boolean(remove)}
      onClick={() => setDraft(newSection)}>{t("Create People section")}</button>
    {sections && (sections.length ? <ul>{sections.map(section => <li key={section.id}>
      <strong data-no-translate>{section.title}</strong>{" · "}{t(section.publishedAt ? "Published" : "Draft")}
      <div className="community-inline-actions">
        {section.publishedAt && <a href={publicEndpoint + section.id} target="_blank" rel="noopener noreferrer">{t("Open People section")}</a>}
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setDraft(section)}>{t("Edit People section")}</button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => {
          const action = section.publishedAt ? "withdraw" : "publish";
          void change("/" + section.id + "/" + action, { method: "POST", body: { expectedRevision: section.revision } },
            action === "publish" ? "Website People section published." : "Website People section withdrawn.");
        }}>{t(section.publishedAt ? "Withdraw People section" : "Publish People section")}</button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setRemove(section)}>{t("Delete People section")}</button>
      </div>
    </li>)}</ul> : <p>{t("No People sections created.")}</p>)}
    {draft && <fieldset disabled={disabled}>
      <legend>{t(draft.id ? "Edit People section" : "Create People section")}</legend>
      <label>{t("People section title")}<input maxLength={120} value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <label>{t("Maximum person cards")}<input type="number" min={1} max={100} value={draft.maxCards}
        onChange={event => setDraft({ ...draft, maxCards: Number(event.target.value) })} /></label>
      <WebsitePeopleSectionChoices departmentId={departmentId} selection={draft.selection}
        onChange={selection => setDraft(current => current && ({ ...current, selection }))} t={t} />
      <label><input type="checkbox" checked={draft.showEmail} onChange={event => setDraft({ ...draft, showEmail: event.target.checked })} /> {t("Allow email in this section")}</label>
      <label><input type="checkbox" checked={draft.showPhone} onChange={event => setDraft({ ...draft, showPhone: event.target.checked })} /> {t("Allow phone in this section")}</label>
      <label><input type="checkbox" checked={Boolean(draft.hideContact)} onChange={event => setDraft({ ...draft, hideContact: event.target.checked })} /> {t("Hide Contact buttons in this People section")}</label>
      <label><input type="checkbox" checked={draft.showPortraits} onChange={event => setDraft({ ...draft, showPortraits: event.target.checked })} /> {t("Allow portraits in this section")}</label>
      <div className="community-inline-actions">
        <button className="button button-primary" type="button" disabled={!canSave} onClick={save}>{t("Save People section")}</button>
        <button type="button" onClick={() => setDraft(null)}>{t("Cancel")}</button>
      </div>
    </fieldset>}
    {remove && <section className="module-card" aria-label={t("Confirm People section deletion")}>
      <h4>{t("Delete People section")}</h4>
      <p data-no-translate>{remove.title}</p>
      <button type="button" disabled={disabled} onClick={() => void change("/" + remove.id,
        { method: "DELETE", body: { expectedRevision: remove.revision } }, "Website People section deleted.")}>{t("Confirm")}</button>{" "}
      <button type="button" disabled={disabled} onClick={() => setRemove(null)}>{t("Cancel")}</button>
    </section>}
  </section>;
}

export function WebsitePeopleSections(props: Props) {
  return <WebsitePeopleSectionsLocation key={props.departmentId} {...props} />;
}

function WebsitePeopleSectionsLocation(props: Props) {
  const [started, setStarted] = useState(false);
  return <details className="group-tag-controls website-people-import" onToggle={event => {
    if (event.currentTarget.open) setStarted(true);
  }}>
    <summary>{translateModuleText("Website People sections", translations, props.language)}</summary>
    {started && <SectionPanel {...props} />}
  </details>;
}
