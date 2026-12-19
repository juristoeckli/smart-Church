import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { translateModuleText, type ModuleSettingsContext } from "../../module-registry";
import { translationsForModule } from "../translations";
import { WebsiteCalendarEditor } from "./WebsiteCalendarEditor";
import { WebsiteCalendarManual } from "./WebsiteCalendarManual";
import "./website-calendar-settings.css";

type SettingsProps = ModuleSettingsContext & { onImportedContentChange?: () => void };
type CalendarChoice = { id: string; name: string };
type TopicChoice = { key: string; name: string };
type Page = {
  title: string;
  calendarIds: string[];
  horizonDays: number;
  displayLimit: number;
  enabled: boolean;
  showRegistrationLinks: boolean;
  showAppointmentImages: boolean;
  topicKeys: string[];
};
type Settings = Page & {
  pageId: string | null;
  revision: number;
  lastImportAt: string | null;
  nextImportAt: string | null;
  importComplete: boolean | null;
  occurrenceCount: number;
  calendars: CalendarChoice[];
  topics: TopicChoice[];
};
type Draft = Omit<Page, "horizonDays" | "displayLimit"> & { horizonDays: string; displayLimit: string };
type Operation = "save" | "import";

const route = "/api/modules/church-calendar/website-calendar";
const publicRoute = "/api/public/church-calendar/website-calendar";
const translations = translationsForModule("church-calendar");
const titleLimit = 120;
const calendarLimit = 100;
const topicLimit = 100;
const maxHorizon = 366;
const maxDisplay = 100;
const refreshInterval = 60_000;
const noDraft: Draft = {
  title: "", calendarIds: [], horizonDays: "", displayLimit: "", enabled: false, showRegistrationLinks: false, showAppointmentImages: false,
  topicKeys: [],
};
const loadFallback = "Could not load Website Calendar settings.";
const staleSettings = "Website Calendar settings changed. Reload before saving.";
const settingsErrors = new Set([
  staleSettings,
  "Site administrator access is required to manage Website Calendar.",
  "Calendar is disabled for this location.",
  "Website Calendar is temporarily unavailable.",
  "This location is read-only.",
  "Choose calendars with an active public feed at this location.",
  "Choose each public calendar only once.",
  "Choose valid Website Calendar topics.",
  "Choose each Website Calendar topic only once.",
  "Choose Website Calendar topics from this location.",
  "Enter a title for Website Calendar.",
  "Enable Website Calendar before importing appointments.",
]);

function draftFor({ title, calendarIds, horizonDays, displayLimit, enabled, showRegistrationLinks, showAppointmentImages, topicKeys }: Settings): Draft {
  return {
    title, calendarIds, horizonDays: String(horizonDays), displayLimit: String(displayLimit),
    enabled, showRegistrationLinks, showAppointmentImages, topicKeys,
  };
}

function importTime(value: string | null, language: ModuleSettingsContext["language"], fallback: string) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? <time dateTime={value}>{date.toLocaleString(language)}</time> : fallback;
}

async function errorMessage(response: Response, fallback: string) {
  const result = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof result?.error === "string" && settingsErrors.has(result.error) ? result.error : fallback;
}

async function readSettings(response: Response): Promise<Settings> {
  type CompatibleField = "showRegistrationLinks" | "showAppointmentImages" | "topicKeys" | "topics";
  const result = await response.json() as Omit<Settings, CompatibleField> & Partial<Pick<Settings, CompatibleField>>;
  return {
    ...result,
    showRegistrationLinks: result.showRegistrationLinks === true,
    showAppointmentImages: result.showAppointmentImages === true,
    topicKeys: result.topicKeys ?? [],
    topics: result.topics ?? [],
  };
}

async function fetchSettings(departmentId: string, signal: AbortSignal): Promise<Settings> {
  const response = await fetch(`${route}/settings`, {
    headers: { "x-department-id": departmentId }, signal, cache: "no-store",
  });
  if (!response.ok) throw new Error(await errorMessage(response, loadFallback));
  return readSettings(response);
}

function LocationWebsiteCalendarSettings({ departmentId, csrfToken, language, onImportedContentChange }: SettingsProps) {
  const t = (message: string) => translateModuleText(message, translations, language);
  const registrationDescription = useId();
  const imagesDescription = useId();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft>(noDraft);
  const [calendarChoice, setCalendarChoice] = useState("");
  const [topicChoice, setTopicChoice] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const requestScope = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const observedContent = useRef<string | null>(null);
  const availableIds = new Set(settings?.calendars.map(calendar => calendar.id));
  const contentKey = settings ? JSON.stringify([
    settings.lastImportAt, settings.horizonDays, settings.calendarIds.filter(id => availableIds.has(id)),
  ]) : null;

  useEffect(() => {
    if (contentKey === observedContent.current) return;
    observedContent.current = contentKey;
    if (contentKey !== null) onImportedContentChange?.();
  }, [contentKey, onImportedContentChange]);

  useEffect(() => {
    const controller = new AbortController();
    requestScope.current = controller;
    setLoading(true);
    setError("");
    setNotice("");
    void fetchSettings(departmentId, controller.signal)
      .then(data => {
        if (controller.signal.aborted) return;
        setSettings(data);
        setDraft(draftFor(data));
        setCalendarChoice("");
        setTopicChoice("");
        setConflict(false);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) {
          setError(reason instanceof Error && settingsErrors.has(reason.message) ? reason.message : loadFallback);
        }
      })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, reload]);

  const published = Boolean(settings?.pageId && settings.enabled);
  const savedRevision = settings?.revision;
  useEffect(() => {
    if (!published || loading || operation || conflict) return;
    const controller = new AbortController();
    let timer: number;

    function schedule() {
      timer = window.setTimeout(() => void refresh(), refreshInterval);
    }

    async function refresh() {
      if (controller.signal.aborted || pending.current) return;
      try {
        const data = await fetchSettings(departmentId, controller.signal);
        if (controller.signal.aborted || pending.current) return;
        if (data.revision !== savedRevision) {
          setConflict(true);
          setError(staleSettings);
          return;
        }
        setSettings(current => current && {
          ...current,
          lastImportAt: data.lastImportAt,
          nextImportAt: data.nextImportAt,
          importComplete: data.importComplete,
          occurrenceCount: data.occurrenceCount,
          calendars: data.calendars,
          topics: data.topics,
        });
      } catch {
        if (controller.signal.aborted) return;
      }
      schedule();
    }

    schedule();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [departmentId, published, savedRevision, loading, operation, conflict, reload]);

  const title = draft.title.trim();
  const titleLength = [...title].length;
  const horizonDays = Number(draft.horizonDays);
  const displayLimit = Number(draft.displayLimit);
  const valid = titleLength > 0 && titleLength <= titleLimit
    && Number.isInteger(horizonDays) && horizonDays >= 1 && horizonDays <= maxHorizon
    && Number.isInteger(displayLimit) && displayLimit >= 1 && displayLimit <= maxDisplay;
  const dirty = Boolean(settings && (
    settings.title !== title || settings.horizonDays !== horizonDays || settings.displayLimit !== displayLimit
    || settings.enabled !== draft.enabled || settings.showRegistrationLinks !== draft.showRegistrationLinks
    || settings.showAppointmentImages !== draft.showAppointmentImages
    || settings.calendarIds.length !== draft.calendarIds.length
    || draft.calendarIds.some(id => !settings.calendarIds.includes(id))
    || settings.topicKeys.length !== draft.topicKeys.length
    || draft.topicKeys.some((key, index) => key !== settings.topicKeys[index])
  ));
  const busy = loading || operation !== null;
  const calendarNames = new Map(settings?.calendars.map(calendar => [calendar.id, calendar.name]));
  const available = settings?.calendars.filter(calendar => !draft.calendarIds.includes(calendar.id)) ?? [];
  const canApprove = draft.calendarIds.length < calendarLimit && available.some(calendar => calendar.id === calendarChoice);
  const topicNames = new Map(settings?.topics.map(topic => [topic.key, topic.name]));
  const availableTopics = settings?.topics.filter(topic => !draft.topicKeys.includes(topic.key)) ?? [];
  const canApproveTopic = draft.topicKeys.length < topicLimit && availableTopics.some(topic => topic.key === topicChoice);
  const canImport = published && !dirty;

  async function run(action: Operation) {
    const controller = requestScope.current;
    if (!settings || busy || conflict || pending.current || !controller || controller.signal.aborted) return;
    if (action === "save" ? !dirty || !valid : !canImport) return;

    pending.current = true;
    setOperation(action);
    setError("");
    setNotice("");
    const fallback = action === "save" ? "Could not save Website Calendar settings." : "Could not import Website Calendar appointments.";
    const body = action === "save"
      ? {
        expectedRevision: settings.revision, title, calendarIds: draft.calendarIds, horizonDays, displayLimit,
        enabled: draft.enabled, showRegistrationLinks: draft.showRegistrationLinks, showAppointmentImages: draft.showAppointmentImages,
        topicKeys: draft.topicKeys,
      }
      : { expectedRevision: settings.revision };
    try {
      const response = await fetch(`${route}/${action === "save" ? "settings" : "import"}`, {
        method: action === "save" ? "PUT" : "POST", signal: controller.signal, cache: "no-store",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await errorMessage(response, response.status === 409 ? staleSettings : fallback);
        if (controller.signal.aborted) return;
        if (response.status === 409) setConflict(true);
        setError(message);
        return;
      }
      const updated = await readSettings(response);
      if (controller.signal.aborted) return;
      setSettings(updated);
      setDraft(draftFor(updated));
      setCalendarChoice("");
      setTopicChoice("");
      setNotice(action === "save" ? "Website Calendar settings saved." : "Website Calendar import finished.");
    } catch {
      if (!controller.signal.aborted) setError(fallback);
    } finally {
      pending.current = false;
      if (!controller.signal.aborted) setOperation(null);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void run("save");
  }

  function edit(changes: Partial<Draft>) {
    setDraft(current => ({ ...current, ...changes }));
    setNotice("");
  }

  return <section className="website-calendar-settings" aria-label={t("Website Calendar")} aria-busy={busy}>
    <h3>{t("Website Calendar")}</h3>
    <p>{t("Publish appointments from approved public calendars on a website calendar page.")}</p>
    {loading && <p role="status">{t("Loading Website Calendar settings…")}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {error && <button className="button button-secondary" type="button" disabled={busy}
      onClick={() => setReload(value => value + 1)}>{t("Reload saved Calendar page settings")}</button>}
    {settings && <>
      <form onSubmit={save}>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Calendar page settings")}</legend>
          <label>{t("Calendar page title")}
            <input value={draft.title} required maxLength={titleLimit * 2} onChange={event => edit({ title: event.target.value })} />
          </label>
          {titleLength > titleLimit && <p>{t("Use up to 120 characters for the Calendar page title.")}</p>}
          <label>{t("Days ahead to import")}
            <input type="number" min={1} max={maxHorizon} step={1} value={draft.horizonDays} required
              onChange={event => edit({ horizonDays: event.target.value })} />
          </label>
          <label>{t("Maximum calendar entries to display")}
            <input type="number" min={1} max={maxDisplay} step={1} value={draft.displayLimit} required
              onChange={event => edit({ displayLimit: event.target.value })} />
          </label>
          <label className="website-calendar-publish">
            <input type="checkbox" checked={draft.enabled} onChange={event => edit({ enabled: event.target.checked })} />
            <span>{t("Publish the Calendar page")}</span>
          </label>
          <label className="website-calendar-publish">
            <input type="checkbox" checked={draft.showRegistrationLinks} aria-describedby={registrationDescription}
              onChange={event => edit({ showRegistrationLinks: event.target.checked })} />
            <span>{t("Show public registration links")}</span>
          </label>
          <p id={registrationDescription}>{t("The website links to existing public registration forms while registration is open.")}</p>
          <label className="website-calendar-publish">
            <input type="checkbox" checked={draft.showAppointmentImages} aria-describedby={imagesDescription}
              onChange={event => edit({ showAppointmentImages: event.target.checked })} />
            <span>{t("Show appointment images")}</span>
          </label>
          <p id={imagesDescription}>{t("Show images attached to approved public occurrences.")}</p>
        </fieldset>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Approved calendars")}</legend>
          {draft.calendarIds.length ? <ul>
            {draft.calendarIds.map(id => {
              const name = calendarNames.get(id) ?? t("Unavailable calendar");
              return <li key={id}><strong>{name}</strong>
                <button className="button button-secondary" type="button" aria-label={`${t("Remove approval for")} ${name}`}
                  onClick={() => edit({ calendarIds: draft.calendarIds.filter(calendarId => calendarId !== id) })}>
                  {t("Remove approval")}
                </button>
              </li>;
            })}
          </ul> : <p>{t("No calendars are approved for import.")}</p>}
          <label>{t("Calendar to approve")}
            <select value={calendarChoice} disabled={draft.calendarIds.length >= calendarLimit || !available.length}
              onChange={event => setCalendarChoice(event.target.value)}>
              <option value="">{t(available.length ? "Choose a public calendar" : "No other public calendars available")}</option>
              {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button className="button button-secondary" type="button" disabled={!canApprove} onClick={() => {
            edit({ calendarIds: [...draft.calendarIds, calendarChoice] });
            setCalendarChoice("");
          }}>{t("Approve calendar")}</button>
          {draft.calendarIds.length >= calendarLimit && <p>{t("You can approve up to 100 calendars.")}</p>}
        </fieldset>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Approved appointment topics")}</legend>
          <p>{t("Visitors can filter by approved appointment topics in addition to calendars.")}</p>
          {draft.topicKeys.length ? <ul>
            {draft.topicKeys.map(key => {
              const name = topicNames.get(key) ?? t("Unavailable topic");
              return <li key={key}><strong>{name}</strong>
                <button className="button button-secondary" type="button" aria-label={`${t("Remove topic approval for")} ${name}`}
                  onClick={() => edit({ topicKeys: draft.topicKeys.filter(topicKey => topicKey !== key) })}>
                  {t("Remove topic approval")}
                </button>
              </li>;
            })}
          </ul> : <p>{t("No appointment topics are approved.")}</p>}
          <label>{t("Appointment topic to approve")}
            <select value={topicChoice} disabled={draft.topicKeys.length >= topicLimit || !availableTopics.length}
              onChange={event => setTopicChoice(event.target.value)}>
              <option value="">{t(availableTopics.length ? "Choose an appointment topic" : "No other appointment topics available")}</option>
              {availableTopics.map(({ key, name }) => <option key={key} value={key}>{name}</option>)}
            </select>
          </label>
          <button className="button button-secondary" type="button" disabled={!canApproveTopic} onClick={() => {
            edit({ topicKeys: [...draft.topicKeys, topicChoice] });
            setTopicChoice("");
          }}>{t("Approve topic")}</button>
          {draft.topicKeys.length >= topicLimit && <p>{t("You can approve up to 100 appointment topics.")}</p>}
        </fieldset>
        <div className="form-actions">
          <button className="button button-primary" type="submit" disabled={busy || conflict || !dirty || !valid}>
            {t(operation === "save" ? "Saving…" : "Save Calendar page settings")}
          </button>
          {!conflict && settings.pageId && settings.enabled && <a className="button button-secondary"
            target="_blank" rel="noopener noreferrer" href={`${publicRoute}/${encodeURIComponent(settings.pageId)}`}>
            {t("Open Calendar page")}
          </a>}
        </div>
      </form>
      <section aria-label={t("Website Calendar import status")}>
        <h4>{t("Website Calendar import status")}</h4>
        <dl>
          <dt>{t("Last import")}</dt>
          <dd>{importTime(settings.lastImportAt, language, t("No imports yet"))}</dd>
          <dt>{t("Next scheduled import")}</dt>
          <dd>{importTime(settings.nextImportAt, language, t("Not scheduled"))}</dd>
          <dt>{t("Imported calendar entries")}</dt>
          <dd>{settings.occurrenceCount}</dd>
        </dl>
        {settings.importComplete === false && <p role="status">{t("The import is partial. Some appointments may be missing.")}</p>}
        <button className="button button-secondary" type="button" disabled={busy || conflict || !canImport}
          onClick={() => void run("import")}>{t(operation === "import" ? "Importing…" : "Import now")}</button>
      </section>
    </>}
  </section>;
}

export function WebsiteCalendarSettings(props: SettingsProps) {
  return <LocationWebsiteCalendarSettings key={props.departmentId} {...props} />;
}

export function WebsiteCalendarModuleSettings(props: ModuleSettingsContext) {
  const [importGeneration, setImportGeneration] = useState(0);
  return <>
    <WebsiteCalendarSettings {...props} onImportedContentChange={() => setImportGeneration(current => current + 1)} />
    <WebsiteCalendarEditor {...props} importGeneration={importGeneration} />
    <WebsiteCalendarManual {...props} />
  </>;
}
