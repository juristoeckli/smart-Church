import { useEffect, useRef, useState, type FormEvent } from "react";
import "./community-feed-details.css";
import "./website-news-settings.css";
import { WebsiteImportedNewsImages } from "./WebsiteImportedNewsImages";

type Props = {
  departmentId: string;
  csrfToken: string;
  t: (message: string) => string;
  sourceGeneration?: number;
  onImportChange?: () => void;
};
type GroupTag = { id: string; name: string; count: number };
type NewsPage = { title: string; displayLimit: number; groupIds: string[]; enabled: boolean };
type Settings = NewsPage & {
  pageId: string | null;
  revision: number;
  sourceEnabled: boolean;
  lastImportAt: string | null;
  nextImportAt: string | null;
  importComplete: boolean | null;
  postCount: number;
  groups: GroupTag[];
};
type Draft = Omit<NewsPage, "displayLimit"> & { displayLimit: string };
type Operation = "save" | "import";

const route = "/api/modules/community-feed/website-news";
const publicRoute = "/api/public/community-feed/website-news";
const titleLimit = 120;
const groupLimit = 100;
const maxDisplayLimit = 50;
const statusPollInterval = 60_000;
const emptyDraft: Draft = { title: "", displayLimit: "", groupIds: [], enabled: false };
const loadFallback = "Could not load Website News settings.";
const sourceUnavailable = "Enable the Website post import source before importing news.";
const staleSettings = "Website News settings changed. Reload before saving.";
const websiteNewsErrors = new Set([
  "Site administrator access is required to manage Website News.",
  "Website News is temporarily unavailable.",
  "Community Feed is disabled for this location.",
  staleSettings,
  "Choose public groups approved by the Website import source.",
  sourceUnavailable,
  "Enable Website News before importing posts.",
  "This location is read-only.",
  "Enter a title for Website News.",
  "Choose each public group only once.",
]);

async function errorMessage(response: Response, fallback: string) {
  const payload = await response.json().catch(() => null) as { error?: unknown } | null;
  const message = payload?.error;
  return typeof message === "string" && websiteNewsErrors.has(message) ? message : fallback;
}

async function fetchSettings(departmentId: string, signal: AbortSignal): Promise<Settings> {
  const response = await fetch(`${route}/settings`, {
    headers: { "x-department-id": departmentId },
    cache: "no-store",
    signal,
  });
  if (!response.ok) throw new Error(await errorMessage(response, loadFallback));
  return await response.json() as Settings;
}

function loadError(reason: unknown) {
  return reason instanceof Error && websiteNewsErrors.has(reason.message) ? reason.message : loadFallback;
}

function draftFor({ title, displayLimit, groupIds, enabled }: Settings): Draft {
  return { title, displayLimit: String(displayLimit), groupIds, enabled };
}

function ImportTime({ value, fallback }: { value: string | null; fallback: string }) {
  if (!value) return <>{fallback}</>;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? <time dateTime={value}>{date.toLocaleString()}</time> : <>{fallback}</>;
}

function LocationWebsiteNewsSettings({ departmentId, csrfToken, t, sourceGeneration, onImportChange }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [groupChoice, setGroupChoice] = useState("");
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const requestScope = useRef<AbortController | null>(null);
  const pending = useRef(false);
  const observedSourceGeneration = useRef(sourceGeneration);
  const observedImport = useRef<string | null>(null);
  const importTimestamp = settings?.lastImportAt ?? null;

  useEffect(() => {
    if (importTimestamp === observedImport.current) return;
    observedImport.current = importTimestamp;
    if (importTimestamp) onImportChange?.();
  }, [importTimestamp, onImportChange]);

  useEffect(() => {
    const controller = new AbortController();
    requestScope.current = controller;
    setLoading(true);
    setError("");
    setNotice("");

    void fetchSettings(departmentId, controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setSettings(data);
      setDraft(draftFor(data));
      setGroupChoice("");
      setConflict(false);
    }).catch((reason: unknown) => {
      if (!controller.signal.aborted) setError(loadError(reason));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [departmentId, reload]);

  const hasSettings = settings !== null;
  const pageEnabled = settings?.enabled === true;
  useEffect(() => {
    if (!hasSettings || loading || conflict || operation) return;
    const sourceChanged = observedSourceGeneration.current !== sourceGeneration;
    if (!sourceChanged && !pageEnabled) return;
    const controller = new AbortController();
    let timer: number | undefined;

    function schedule() {
      timer = window.setTimeout(() => void refresh(), statusPollInterval);
    }

    async function refresh() {
      if (controller.signal.aborted || pending.current) return;
      const isSourceRefresh = observedSourceGeneration.current !== sourceGeneration;
      try {
        const data = await fetchSettings(departmentId, controller.signal);
        if (controller.signal.aborted || pending.current) return;
        observedSourceGeneration.current = sourceGeneration;
        // Status reads leave the draft and saved revision intact for the next write.
        setSettings(current => current && {
          ...current,
          sourceEnabled: data.sourceEnabled,
          lastImportAt: data.lastImportAt,
          nextImportAt: data.nextImportAt,
          importComplete: data.importComplete,
          postCount: data.postCount,
          groups: data.groups,
        });
      } catch (reason) {
        if (controller.signal.aborted || pending.current) return;
        observedSourceGeneration.current = sourceGeneration;
        if (isSourceRefresh) setError(loadError(reason));
      }
      if (pageEnabled) schedule();
    }

    if (sourceChanged) void refresh();
    else schedule();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [departmentId, sourceGeneration, hasSettings, pageEnabled, loading, conflict, operation, reload]);

  const title = draft.title.trim();
  const displayLimit = Number(draft.displayLimit);
  const valid = title.length > 0 && [...title].length <= titleLimit && Number.isInteger(displayLimit)
    && displayLimit >= 1 && displayLimit <= maxDisplayLimit;
  const dirty = Boolean(settings && (
    settings.title !== title || settings.displayLimit !== displayLimit || settings.enabled !== draft.enabled
    || settings.groupIds.length !== draft.groupIds.length || draft.groupIds.some(id => !settings.groupIds.includes(id))
  ));
  const busy = loading || operation !== null;
  const groupTags = new Map(settings?.groups.map(group => [group.id, group]));
  const available = settings?.groups.filter(group => !draft.groupIds.includes(group.id)) ?? [];
  const canAddGroup = draft.groupIds.length < groupLimit && available.some(group => group.id === groupChoice);
  const canImport = Boolean(settings?.pageId && settings.enabled && settings.sourceEnabled && !dirty);

  async function run(action: Operation) {
    const controller = requestScope.current;
    if (!settings || busy || conflict || pending.current || !controller || controller.signal.aborted) return;
    if (action === "save" ? !dirty || !valid : !canImport) return;

    pending.current = true;
    setOperation(action);
    setError("");
    setNotice("");
    const fallback = action === "save" ? "Could not save Website News settings." : "Could not import Website News posts.";
    const body = action === "save"
      ? { expectedRevision: settings.revision, title, displayLimit, groupIds: draft.groupIds, enabled: draft.enabled }
      : { expectedRevision: settings.revision };

    try {
      const response = await fetch(`${route}/${action === "save" ? "settings" : "import"}`, {
        method: action === "save" ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        cache: "no-store",
        signal: controller.signal,
        body: JSON.stringify(body),
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        const message = await errorMessage(response, response.status === 409 ? staleSettings : fallback);
        if (controller.signal.aborted) return;
        if (response.status === 409) setConflict(true);
        if (message === sourceUnavailable) setSettings(current => current && { ...current, sourceEnabled: false });
        setError(message);
        return;
      }
      const data = await response.json() as Settings;
      if (controller.signal.aborted) return;
      setSettings(data);
      setDraft(draftFor(data));
      setGroupChoice("");
      setNotice(action === "save" ? "Website News settings saved." : "Website News import finished.");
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

  function edit(values: Partial<Draft>) {
    setDraft(current => ({ ...current, ...values }));
    setNotice("");
  }

  return <section className="community-feed-edit-settings website-news-settings" aria-label={t("Website News")} aria-busy={busy}>
    <h3>{t("Website News")}</h3>
    <p>{t("Publish a news page for posts shared through Website post import.")}</p>
    {loading && <p role="status">{t("Loading Website News settings…")}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {(conflict || error) && <button className="button button-secondary" type="button" disabled={busy}
      onClick={() => setReload(value => value + 1)}>{t("Reload saved News page settings")}</button>}
    {settings && <>
      <form className="community-post-edit-form" onSubmit={save}>
        <fieldset disabled={busy || conflict}>
          <legend>{t("News page settings")}</legend>
          <label>{t("News page title")}
            <input value={draft.title} required maxLength={titleLimit * 2} onChange={event => edit({ title: event.target.value })} />
          </label>
          <label>{t("Maximum posts on the News page")}
            <input type="number" min={1} max={maxDisplayLimit} step={1} value={draft.displayLimit} required
              onChange={event => edit({ displayLimit: event.target.value })} />
          </label>
          <label>
            <span className="website-news-publish"><input type="checkbox" checked={draft.enabled}
              onChange={event => edit({ enabled: event.target.checked })} />
              {" "}{t("Publish the News page")}</span>
          </label>
        </fieldset>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Group tags shown on the News page")}</legend>
          {draft.groupIds.length ? <ul className="community-upcoming-list">
            {draft.groupIds.map(id => {
              const tag = groupTags.get(id);
              const name = tag?.name ?? t("Unavailable group tag");
              return <li className="community-upcoming-item" key={id}>
                <div>
                  <strong>{name}</strong>
                  {tag && <p>{t("Imported posts")} · {tag.count}</p>}
                </div>
                <button className="button button-secondary" type="button" aria-label={`${t("Remove group tag for")} ${name}`}
                  onClick={() => edit({ groupIds: draft.groupIds.filter(groupId => groupId !== id) })}>{t("Remove group tag")}</button>
              </li>;
            })}
          </ul> : <p>{t("All imported group tags will be shown.")}</p>}
          <label>{t("Group tag to display")}
            <select value={groupChoice} disabled={draft.groupIds.length >= groupLimit || !available.length}
              onChange={event => setGroupChoice(event.target.value)}>
              <option value="">{t(available.length ? "Choose an imported group tag" : "No other group tags available")}</option>
              {available.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
            </select>
          </label>
          <button className="button button-secondary" type="button" disabled={!canAddGroup} onClick={() => {
            edit({ groupIds: [...draft.groupIds, groupChoice] });
            setGroupChoice("");
          }}>{t("Add group tag")}</button>
          {draft.groupIds.length >= groupLimit && <p>{t("You can select up to 100 group tags.")}</p>}
        </fieldset>
        <div className="form-actions">
          <button className="button button-primary" type="submit" disabled={busy || conflict || !dirty || !valid}>
            {t(operation === "save" ? "Saving…" : "Save News page settings")}
          </button>
          {!conflict && settings.pageId && settings.enabled && <a className="button button-secondary"
            target="_blank" rel="noopener noreferrer"
            href={`${publicRoute}/${encodeURIComponent(settings.pageId)}`}>{t("Open News page")}</a>}
        </div>
      </form>
      <section aria-label={t("Website News import status")}>
        <h4>{t("Website News import status")}</h4>
        <dl>
          <dt>{t("Source publication")}</dt>
          <dd>{t(settings.sourceEnabled ? "Active" : "Inactive")}</dd>
          <dt>{t("Last import")}</dt>
          <dd><ImportTime value={settings.lastImportAt} fallback={t("No imports yet")} /></dd>
          <dt>{t("Next scheduled import")}</dt>
          <dd><ImportTime value={settings.nextImportAt} fallback={t("Not scheduled")} /></dd>
          <dt>{t("Imported posts")}</dt>
          <dd>{settings.postCount}</dd>
        </dl>
        {settings.importComplete === false && <p role="status">{t("The source returned a partial collection. Some posts may be missing.")}</p>}
        <button className="button button-secondary" type="button" disabled={busy || conflict || !canImport}
          onClick={() => void run("import")}>{t(operation === "import" ? "Importing…" : "Import now")}</button>
      </section>
      <WebsiteImportedNewsImages departmentId={departmentId} csrfToken={csrfToken} t={t} sourceGeneration={sourceGeneration} />
    </>}
  </section>;
}

export function WebsiteNewsSettings(props: Props) {
  return <LocationWebsiteNewsSettings key={props.departmentId} {...props} />;
}
