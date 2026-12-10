import { useEffect, useRef, useState, type FormEvent } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { translateModuleText } from "./module-registry";
import { translationsForModule } from "./modules/translations";
import "./website-groups-settings.css";

type Props = { departmentId: string; csrfToken: string; language: UserLanguage };
type Choice = { id: string; name: string };
type Layout = "cards" | "list";
type Page = {
  title: string;
  layout: Layout;
  displayLimit: number;
  categoryIds: string[];
  targetGroupIds: string[];
  ageGroupIds: string[];
  enabled: boolean;
};
type Settings = Page & {
  pageId: string | null;
  revision: number;
  lastImportAt: string | null;
  nextImportAt: string | null;
  groupCount: number;
  categories: Choice[];
  targetGroups: Choice[];
  ageGroups: Choice[];
};
type Draft = Omit<Page, "displayLimit"> & { displayLimit: string };
type Operation = "save" | "import";

const route = "/api/modules/community/website-groups";
const publicRoute = "/api/public/community/website-groups";
const translations = translationsForModule("core-groups");
const titleLimit = 120;
const facetLimit = 100;
const maxDisplay = 100;
const refreshInterval = 60_000;
const noDraft: Draft = { title: "", layout: "cards", displayLimit: "", categoryIds: [], targetGroupIds: [], ageGroupIds: [], enabled: false };
const loadFallback = "Could not load Website Groups settings.";
const staleSettings = "Website Groups settings changed. Reload before saving.";
const settingsErrors = new Set([
  staleSettings,
  "Site administrator access is required to manage Website Groups.",
  "Website Groups is temporarily unavailable.",
  "This location is read-only.",
  "Choose each Website Groups filter once.",
  "Choose Website Groups filters from this location.",
  "Enter a title for Website Groups.",
  "Enable Website Groups before importing groups.",
]);
const facets = [
  {
    selection: "categoryIds", choices: "categories", title: "Approved group categories", select: "Group category to approve",
    add: "Approve group category", remove: "Remove category approval for", empty: "No group categories are approved.",
    unavailable: "Unavailable group category",
  },
  {
    selection: "targetGroupIds", choices: "targetGroups", title: "Approved target groups", select: "Target group to approve",
    add: "Approve target group", remove: "Remove target group approval for", empty: "No target groups are approved.",
    unavailable: "Unavailable target group",
  },
  {
    selection: "ageGroupIds", choices: "ageGroups", title: "Approved age groups", select: "Age group to approve",
    add: "Approve age group", remove: "Remove age group approval for", empty: "No age groups are approved.",
    unavailable: "Unavailable age group",
  },
] as const;

function draftFor({ title, layout, displayLimit, categoryIds, targetGroupIds, ageGroupIds, enabled }: Settings): Draft {
  return { title, layout, displayLimit: String(displayLimit), categoryIds, targetGroupIds, ageGroupIds, enabled };
}

function importTime(value: string | null, language: UserLanguage, fallback: string) {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) ? <time dateTime={value}>{date.toLocaleString(language)}</time> : fallback;
}

async function errorMessage(response: Response, fallback: string) {
  const result = await response.json().catch(() => null) as { error?: unknown } | null;
  return typeof result?.error === "string" && settingsErrors.has(result.error) ? result.error : fallback;
}

async function fetchSettings(departmentId: string, signal: AbortSignal): Promise<Settings> {
  const response = await fetch(`${route}/settings`, {
    headers: { "x-department-id": departmentId }, signal, cache: "no-store",
  });
  if (!response.ok) throw new Error(await errorMessage(response, loadFallback));
  return await response.json() as Settings;
}

function FacetApprovals({ facet, list, choices, disabled, onChange, t }: {
  facet: typeof facets[number];
  list: string[];
  choices: Choice[];
  disabled: boolean;
  onChange: (ids: string[]) => void;
  t: (message: string) => string;
}) {
  const [selection, setSelection] = useState("");
  const labels = new Map(choices.map(({ id, name }) => [id, name]));
  const available = choices.filter(choice => !list.includes(choice.id));
  const atLimit = list.length >= facetLimit;
  const canAdd = !atLimit && available.some(choice => choice.id === selection);

  return <fieldset disabled={disabled}>
    <legend>{t(facet.title)}</legend>
    {list.length ? <ul>
      {list.map(id => {
        const name = labels.get(id) ?? t(facet.unavailable);
        return <li key={id}><strong data-no-translate>{name}</strong>
          <button className="button button-secondary" type="button" aria-label={`${t(facet.remove)} ${name}`}
            onClick={() => onChange(list.filter(value => value !== id))}>{t("Remove approval")}</button>
        </li>;
      })}
    </ul> : <p>{t(facet.empty)}</p>}
    <label>{t(facet.select)}
      <select value={selection} disabled={atLimit || !available.length} onChange={event => setSelection(event.target.value)}>
        <option value="">{t(available.length ? "Choose a filter" : "No other filters available")}</option>
        {available.map(({ id, name }) => <option key={id} value={id} data-no-translate>{name}</option>)}
      </select>
    </label>
    <button className="button button-secondary" type="button" disabled={!canAdd} onClick={() => {
      onChange([...list, selection]);
      setSelection("");
    }}>{t(facet.add)}</button>
    {atLimit && <p>{t("You can approve up to 100 filters in this section.")}</p>}
  </fieldset>;
}

function WebsiteGroupsPanel({ departmentId, csrfToken, language, expanded }: Props & { expanded: boolean }) {
  const t = (message: string) => translateModuleText(message, translations, language);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft>(noDraft);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(true);
  const [operation, setOperation] = useState<Operation | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [conflict, setConflict] = useState(false);
  const requestScope = useRef<AbortController | null>(null);
  const pending = useRef(false);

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
  const revision = settings?.revision;
  useEffect(() => {
    if (!expanded || !published || loading || operation || conflict) return;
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
        if (data.revision !== revision) {
          setConflict(true);
          setError(staleSettings);
          return;
        }
        setSettings(current => current && {
          ...current,
          lastImportAt: data.lastImportAt,
          nextImportAt: data.nextImportAt,
          groupCount: data.groupCount,
          categories: data.categories,
          targetGroups: data.targetGroups,
          ageGroups: data.ageGroups,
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
  }, [departmentId, expanded, published, revision, loading, operation, conflict, reload]);

  const title = draft.title.trim();
  const titleLength = [...title].length;
  const displayLimit = Number(draft.displayLimit);
  const valid = titleLength > 0 && titleLength <= titleLimit
    && Number.isInteger(displayLimit) && displayLimit >= 1 && displayLimit <= maxDisplay;
  const dirty = Boolean(settings && (
    settings.title !== title || settings.layout !== draft.layout || settings.displayLimit !== displayLimit || settings.enabled !== draft.enabled
    || facets.some(({ selection }) => settings[selection].length !== draft[selection].length
      || draft[selection].some((id, index) => id !== settings[selection][index]))
  ));
  const busy = loading || operation !== null;

  async function run(action: Operation) {
    const controller = requestScope.current;
    if (!settings || busy || conflict || pending.current || !controller || controller.signal.aborted) return;
    if (action === "save" ? !dirty || !valid : !published || dirty) return;

    pending.current = true;
    setOperation(action);
    setError("");
    setNotice("");
    const fallback = action === "save" ? "Could not save Website Groups settings." : "Could not import Website Groups.";
    const body = action === "save" ? { ...draft, expectedRevision: settings.revision, title, displayLimit }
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
      const updated = await response.json() as Settings;
      if (controller.signal.aborted) return;
      setSettings(updated);
      setDraft(draftFor(updated));
      setNotice(action === "save" ? "Website Groups settings saved." : "Website Groups import finished.");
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

  return <section className="website-groups-panel" aria-label={t("Website Groups settings")} aria-busy={busy}>
    <p>{t("Publish a website directory of eligible public groups.")}</p>
    {loading && <p role="status">{t("Loading Website Groups settings…")}</p>}
    {error && <p role="alert">{t(error)}</p>}
    {notice && <p role="status">{t(notice)}</p>}
    {error && <div className="form-actions"><button className="button button-secondary" type="button" disabled={busy}
      onClick={() => setReload(value => value + 1)}>{t("Reload saved Groups page settings")}</button></div>}
    {settings && <>
      <form onSubmit={save}>
        <fieldset disabled={busy || conflict}>
          <legend>{t("Groups page settings")}</legend>
          <label>{t("Groups page title")}
            <input required value={draft.title} maxLength={titleLimit * 2} onChange={event => edit({ title: event.target.value })} />
          </label>
          {titleLength > titleLimit && <p>{t("Use up to 120 characters for the Groups page title.")}</p>}
          <label>{t("Groups page layout")}
            <select value={draft.layout} onChange={event => edit({ layout: event.target.value === "list" ? "list" : "cards" })}>
              <option value="cards">{t("Cards")}</option>
              <option value="list">{t("List")}</option>
            </select>
          </label>
          <label>{t("Maximum groups to display")}
            <input type="number" min={1} max={maxDisplay} step={1} value={draft.displayLimit} required
              onChange={event => edit({ displayLimit: event.target.value })} />
          </label>
          <label className="website-groups-publish">
            <input type="checkbox" checked={draft.enabled} onChange={event => edit({ enabled: event.target.checked })} />
            <span>{t("Publish the Groups page")}</span>
          </label>
        </fieldset>
        <p>{t("Approved categories, target groups, and age groups appear as filters for visitors.")}</p>
        {facets.map(facet => <FacetApprovals key={`${reload}:${facet.selection}`} facet={facet}
          list={draft[facet.selection]} choices={settings[facet.choices]} disabled={busy || conflict}
          onChange={ids => edit({ [facet.selection]: ids })} t={t} />)}
        <div className="form-actions">
          <button className="button button-primary" type="submit" disabled={busy || conflict || !dirty || !valid}>
            {t(operation === "save" ? "Saving…" : "Save Groups page settings")}
          </button>
          {!conflict && settings.pageId && settings.enabled && <a className="button button-secondary"
            target="_blank" rel="noopener noreferrer" href={`${publicRoute}/${encodeURIComponent(settings.pageId)}`}>
            {t("Open Groups page")}
          </a>}
        </div>
      </form>
      <section aria-label={t("Website Groups import status")}>
        <h4>{t("Website Groups import status")}</h4>
        <dl>
          <dt>{t("Last import")}</dt>
          <dd>{importTime(settings.lastImportAt, language, t("No imports yet"))}</dd>
          <dt>{t("Next scheduled import")}</dt>
          <dd>{importTime(settings.nextImportAt, language, t("Not scheduled"))}</dd>
          <dt>{t("Imported groups")}</dt>
          <dd>{settings.groupCount}</dd>
        </dl>
        <button className="button button-secondary" type="button" disabled={busy || conflict || !published || dirty}
          onClick={() => void run("import")}>{t(operation === "import" ? "Importing…" : "Import now")}</button>
      </section>
    </>}
  </section>;
}

function WebsiteGroupsSettingsLocation(props: Props) {
  const [expanded, setExpanded] = useState(false);
  const [started, setStarted] = useState(false);
  return <details className="group-tag-controls website-groups-settings" onToggle={event => {
    const open = event.currentTarget.open;
    setExpanded(open);
    if (open) setStarted(true);
  }}>
    <summary>{translateModuleText("Website Groups", translations, props.language)}</summary>
    {started && <WebsiteGroupsPanel {...props} expanded={expanded} />}
  </details>;
}

export function WebsiteGroupsSettings(props: Props) {
  return <WebsiteGroupsSettingsLocation key={props.departmentId} {...props} />;
}
