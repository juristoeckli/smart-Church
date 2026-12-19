import { useEffect, useRef, useState, type FormEvent } from "react";
import { translateModuleText, type ModuleSettingsContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import "./website-calendar-editor.css";

type Props = Pick<ModuleSettingsContext, "departmentId" | "csrfToken" | "language">;
type Fields = { title: string; description: string; place: string; url: string | null; allDay: boolean;
  startsAt: string; endsAt: string; topicKeys: string[]; groupId: string | null; eventId: string | null };
type Appointment = Fields & { id: string; revision: number; publishedAt: string | null };
type Draft = Fields & { id?: string; revision?: number };
type Page = { appointments: Appointment[]; nextOffset: number | null; timeZone: string };
type Choice = { id: string; name: string };
type Choices = { topics: { key: string; name: string }[]; groups: Choice[]; events: Choice[] };
type RequestChange = { method: "POST" | "PUT" | "DELETE"; body: object };
type T = (message: string) => string;
const endpoint = "/api/modules/church-calendar/website-calendar/manual-appointments";
const translations = translationsForModule("church-calendar");
const fresh: Draft = {
  title: "", description: "", place: "", url: null, allDay: false, startsAt: "", endsAt: "", topicKeys: [], groupId: null, eventId: null,
};

async function request<Result>({ departmentId, csrfToken }: Props, path: string, signal: AbortSignal, change?: RequestChange) {
  const response = await fetch(endpoint + path, {
    cache: "no-store", signal,
    headers: { "x-department-id": departmentId, ...(change && { "x-csrf-token": csrfToken, "content-type": "application/json" }) },
    ...(change && { method: change.method, body: JSON.stringify(change.body) }),
  });
  if (response.status === 204) return undefined as Result;
  const data = await response.json().catch(() => null) as (Result & { error?: unknown }) | null;
  if (!response.ok) {
    const error = data?.error;
    throw new Error(response.status < 500 && typeof error === "string" && error.length <= 180
      ? error : "Could not update the standalone website appointment.");
  }
  return data as Result;
}

function SignupSelect({ label, choices, chosen, onChange, t }: {
  label: string; choices: Choice[]; chosen: string | null; onChange: (value: string | null) => void; t: T;
}) {
  return <label>{label}
    <select value={chosen ?? ""} onChange={e => onChange(e.target.value || null)}>
      <option value="">{t("None")}</option>
      {chosen && !choices.some(choice => choice.id === chosen) && <option value={chosen}>{t("Selected registration source")}</option>}
      {choices.map(choice => <option key={choice.id} value={choice.id} data-no-translate>{choice.name}</option>)}
    </select>
  </label>;
}

function ManualAppointmentEditor({ props, timeZone, draft, disabled, change, save, close, t }: {
  props: Props; timeZone: string; draft: Draft; disabled: boolean; change: (value: Partial<Draft>) => void;
  save: () => void; close: () => void; t: T;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [choices, setChoices] = useState<Choices | null>(null);
  const [choiceError, setChoiceError] = useState(false);
  const { departmentId, csrfToken, language } = props;
  useEffect(() => {
    const controller = new AbortController();
    setChoiceError(false);
    void request<Choices>({ departmentId, csrfToken, language }, "/choices?" + new URLSearchParams({ q: search }), controller.signal)
      .then(data => { if (!controller.signal.aborted) setChoices(data); })
      .catch(() => { if (!controller.signal.aborted) setChoiceError(true); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, search]);
  const knownTopicKeys = new Set(choices?.topics.map(topic => topic.key));
  const topics = [...(choices?.topics ?? []), ...draft.topicKeys.filter(key => !knownTopicKeys.has(key)).map(key =>
    ({ key, name: t("Selected website topic") }))];
  const wallTime = (value: string) => value.length === 16 ? value + ":00" : value;
  const validSchedule = Boolean(draft.startsAt && draft.endsAt && wallTime(draft.startsAt) < wallTime(draft.endsAt));
  return <fieldset disabled={disabled}>
    <legend>{t(draft.id ? "Edit standalone website appointment" : "Create standalone website appointment")}</legend>
    <label>{t("Website appointment title")}<input maxLength={160} value={draft.title} onChange={e => change({ title: e.target.value })} /></label>
    <label>{t("Website appointment description")}<textarea maxLength={2000} rows={4} value={draft.description}
      onChange={e => change({ description: e.target.value })} /></label>
    <label>{t("Website appointment place")}<input maxLength={200} value={draft.place} onChange={e => change({ place: e.target.value })} /></label>
    <label>{t("Website appointment link")}<input type="url" maxLength={2000} value={draft.url ?? ""} onChange={e => change({ url: e.target.value || null })} /></label>
    <label><input type="checkbox" checked={draft.allDay} onChange={e => {
      const allDay = e.target.checked;
      const adjust = (value: string) => !value ? "" : allDay ? value.slice(0, 10) : value + "T09:00";
      change({ allDay, startsAt: adjust(draft.startsAt), endsAt: adjust(draft.endsAt) });
    }} /> {t("All day")}</label>
    <p>{t("Location time zone")} <span data-no-translate>{timeZone}</span></p>
    <label>{t("Website appointment starts")}
      <input type={draft.allDay ? "date" : "datetime-local"} step={draft.allDay ? undefined : 1} value={draft.startsAt}
        onChange={e => change({ startsAt: e.target.value })} />
    </label>
    <label>{t(draft.allDay ? "First day after the appointment" : "Website appointment ends")}
      <input type={draft.allDay ? "date" : "datetime-local"} step={draft.allDay ? undefined : 1} value={draft.endsAt}
        onChange={e => change({ endsAt: e.target.value })} />
    </label>
    {draft.startsAt && draft.endsAt && !validSchedule && <p>{t("The appointment must end after it starts.")}</p>}
    <form className="community-inline-actions" onSubmit={event => { event.preventDefault(); setSearch(query.trim()); }}>
      <label>{t("Search website topics and registration sources")}
        <input type="search" maxLength={120} value={query} onChange={e => setQuery(e.target.value)} />
      </label>
      <button type="submit">{t("Search")}</button>
    </form>
    {choiceError && <p role="alert">{t("Could not load website appointment choices.")}</p>}
    {topics.length > 0 && <fieldset><legend>{t("Website appointment topics")}</legend>
      {topics.map(topic => <label key={topic.key}>
        <input type="checkbox" checked={draft.topicKeys.includes(topic.key)} disabled={draft.topicKeys.length >= 100 && !draft.topicKeys.includes(topic.key)}
          onChange={e => change({ topicKeys: e.target.checked ? [...draft.topicKeys, topic.key] : draft.topicKeys.filter(key => key !== topic.key) })} />
        <span data-no-translate>{topic.name}</span>
      </label>)}
    </fieldset>}
    <SignupSelect label={t("Public group signup")} choices={choices?.groups ?? []} chosen={draft.groupId} onChange={groupId => change({ groupId })} t={t} />
    <SignupSelect label={t("Public service registration")} choices={choices?.events ?? []} chosen={draft.eventId} onChange={eventId => change({ eventId })} t={t} />
    <div className="community-inline-actions">
      <button className="button button-primary" type="button" disabled={!validSchedule} onClick={save}>{t("Save standalone website appointment")}</button>
      <button className="button button-secondary" type="button" onClick={close}>{t("Cancel")}</button>
    </div>
  </fieldset>;
}

function AppointmentPanel(props: Props) {
  const { departmentId, csrfToken, language } = props;
  const t = (value: string) => translateModuleText(value, translations, language);
  const [page, setPage] = useState<Page | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [remove, setRemove] = useState<Appointment | null>(null);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState({ q: "", offset: 0 });
  const [reload, setReload] = useState(0);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const mutation = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    const params = new URLSearchParams({ q: search.q, offset: String(search.offset) });
    void request<Page>({ departmentId, csrfToken, language }, "?" + params, controller.signal)
      .then(data => { if (!controller.signal.aborted) setPage(data); })
      .catch(() => { if (!controller.signal.aborted) setError("Could not load standalone website appointments."); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, csrfToken, language, search, reload]);

  useEffect(() => () => mutation.current?.abort(), []);

  async function mutate(path: string, values: RequestChange, message: string) {
    if (mutation.current) return;
    const controller = new AbortController();
    mutation.current = controller;
    setBusy(true); setStatus(""); setError("");
    try {
      await request<Appointment>(props, path, controller.signal, values);
      if (!controller.signal.aborted) {
        setDraft(null); setRemove(null); setStatus(message); setReload(count => count + 1);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not update the standalone website appointment.");
    } finally {
      if (mutation.current === controller) mutation.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function save() {
    if (!draft) return;
    const { id, revision, title, description, place, url, allDay, startsAt, endsAt, topicKeys, groupId, eventId } = draft;
    const fields = { title: title.trim(), description: description.trim(), place: place.trim(), url: url?.trim() || null,
      allDay, startsAt, endsAt, topicKeys, groupId, eventId };
    void mutate(id ? "/" + id : "", { method: id ? "PUT" : "POST", body: id ? { ...fields, expectedRevision: revision } : fields },
      "Standalone website appointment saved.");
  }

  function act(appointment: Appointment, action: "publish" | "withdraw" | "duplicate" | "delete") {
    const path = "/" + appointment.id;
    const messages = { publish: "Standalone website appointment published.", withdraw: "Standalone website appointment withdrawn.",
      duplicate: "Standalone website appointment duplicated as a draft.", delete: "Standalone website appointment deleted." };
    void mutate(action === "delete" ? path : path + "/" + action, {
      method: action === "delete" ? "DELETE" : "POST", body: { expectedRevision: appointment.revision },
    }, messages[action]);
  }

  const disabled = busy || loading;
  const next = page?.nextOffset;
  return <section aria-label={t("Standalone website appointments")} aria-busy={disabled}>
    {status && <p role="status">{t(status)}</p>}
    {error && <><p role="alert">{t(error)}</p><button type="button" disabled={disabled} onClick={() => {
      setError(""); setDraft(null); setRemove(null); setReload(count => count + 1);
    }}>{t("Reload standalone website appointments")}</button></>}
    <form className="community-inline-actions" onSubmit={(event: FormEvent<HTMLFormElement>) => {
      event.preventDefault(); setSearch({ q: query.trim(), offset: 0 });
    }}>
      <label>{t("Search standalone website appointments")}<input type="search" value={query} maxLength={120} onChange={e => setQuery(e.target.value)} /></label>
      <button type="submit" disabled={disabled}>{t("Search")}</button>
      <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setDraft(fresh)}>
        {t("Create standalone website appointment")}
      </button>
    </form>
    {loading && <p role="status">{t("Loading standalone website appointments…")}</p>}
    {page && (page.appointments.length ? <ul>{page.appointments.map(appointment => <li key={appointment.id}>
      <strong data-no-translate>{appointment.title || t("Untitled appointment")}</strong>{" · "}
      <time dateTime={appointment.startsAt}>{appointment.startsAt.replace("T", " ")}</time>{" · "}{t(appointment.publishedAt ? "Published" : "Draft")}
      <div className="community-inline-actions">
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setDraft(appointment)}>
          {t("Edit standalone website appointment")}
        </button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => act(appointment, appointment.publishedAt ? "withdraw" : "publish")}>
          {t(appointment.publishedAt ? "Withdraw website appointment" : "Publish website appointment")}
        </button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => act(appointment, "duplicate")}>{t("Duplicate website appointment")}</button>
        <button type="button" disabled={disabled || Boolean(draft) || Boolean(remove)} onClick={() => setRemove(appointment)}>{t("Delete website appointment")}</button>
      </div>
    </li>)}</ul> : <p>{t("No standalone website appointments found.")}</p>)}
    <div className="community-inline-actions">
      {search.offset > 0 && <button type="button" onClick={() => setSearch({ ...search, offset: Math.max(0, search.offset - 50) })}>{t("Previous page")}</button>}
      {next != null && <button type="button" onClick={() => setSearch({ ...search, offset: next })}>{t("Next page")}</button>}
    </div>
    {draft && <ManualAppointmentEditor props={props} timeZone={page?.timeZone ?? "UTC"} draft={draft} t={t} disabled={disabled}
      change={patch => setDraft(current => current && ({ ...current, ...patch }))} save={save} close={() => setDraft(null)} />}
    {remove && <section aria-label={t("Confirm website appointment deletion")}>
      <h4>{t("Delete website appointment")}</h4>
      <p data-no-translate>{remove.title || t("Untitled appointment")}</p>
      <button type="button" disabled={disabled} onClick={() => act(remove, "delete")}>{t("Confirm")}</button>{" "}
      <button type="button" disabled={disabled} onClick={() => setRemove(null)}>{t("Cancel")}</button>
    </section>}
  </section>;
}

export function WebsiteCalendarManual(props: Props) {
  return <WebsiteCalendarManualLocation key={props.departmentId} {...props} />;
}

function WebsiteCalendarManualLocation(props: Props) {
  const [opened, setOpened] = useState(false);
  return <details className="module-card website-calendar-editor" onToggle={event => {
    if (event.currentTarget.open) setOpened(true);
  }}>
    <summary>{translateModuleText("Standalone website appointments", translations, props.language)}</summary>
    {opened && <AppointmentPanel {...props} />}
  </details>;
}
