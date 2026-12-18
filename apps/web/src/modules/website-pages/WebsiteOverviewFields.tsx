import { useEffect, useState, type ReactNode } from "react";
import { websiteOverviewHorizonLimits, websiteOverviewMaxSelections, type WebsiteOverviewAxis, type WebsiteOverviewSettings, type WebsiteOverviewChoices, type WebsiteOverviewVisitorQuery } from "@smart-church/contracts";
import type { ModuleContext } from "../../module-registry";
import { WebsitePageImageBlockFields } from "./WebsitePageImageBlocks";
import "./website-overview.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Translate = (message: string) => string;
type Choice = { id: string; name: string };
type Source = { id: string; title: string };
type AxisChoices = WebsiteOverviewChoices;
type Requested = WebsiteOverviewVisitorQuery;
export type OverviewSources = {
  calendars: Array<Source & { calendars: Choice[]; topics: { key: string; name: string }[] }>;
  groups: Array<Source & { categories: Choice[]; targetGroups: Choice[]; ageGroups: Choice[] }>;
  news: Array<Source & { groups: Choice[]; topics: Choice[] }>;
};
const axisLabels: Record<WebsiteOverviewAxis, string> = {
  calendar: "Calendar", topic: "Topic", category: "Category", target: "Target group", age: "Age group", group: "News group",
};
const maxSelections = websiteOverviewMaxSelections;
const maxPeriod = websiteOverviewHorizonLimits;

export function newWebsiteOverview(kind: WebsiteOverviewSettings["kind"] = "calendar"): WebsiteOverviewSettings {
  return { kind, sourceId: "", heading: "", preselection: {}, visitorFilters: {}, presentation: "cards",
    showImages: true, showExcerpt: true, placeholderImageId: null, emptyText: "", limit: 24, horizon: null };
}

export function websiteOverviewDraftComplete(value: WebsiteOverviewSettings | undefined) {
  return !!value?.sourceId && Number.isInteger(value.limit) && value.limit >= 1 && value.limit <= 100
    && (!value.horizon || (Number.isInteger(value.horizon.amount) && value.horizon.amount >= 1
      && value.horizon.amount <= maxPeriod[value.horizon.unit]));
}

function availableSources(sources: OverviewSources, kind: WebsiteOverviewSettings["kind"]): Source[] {
  return kind === "calendar" ? sources.calendars : kind === "groups" ? sources.groups : sources.news;
}

function availableAxes(sources: OverviewSources, value: WebsiteOverviewSettings): AxisChoices {
  if (value.kind === "calendar") {
    const item = sources.calendars.find(source => source.id === value.sourceId);
    return { calendar: item?.calendars ?? [], topic: item?.topics.map(topic => ({ id: topic.key, name: topic.name })) ?? [] };
  }
  if (value.kind === "groups") {
    const item = sources.groups.find(source => source.id === value.sourceId);
    return { category: item?.categories ?? [], target: item?.targetGroups ?? [], age: item?.ageGroups ?? [] };
  }
  const item = sources.news.find(source => source.id === value.sourceId);
  return { group: item?.groups ?? [], topic: item?.topics ?? [] };
}

function updateChoices(value: WebsiteOverviewSettings["preselection"], axis: WebsiteOverviewAxis, selected: string[]) {
  const next = { ...value };
  if (selected.length) next[axis] = selected;
  else delete next[axis];
  return next;
}

function ChoiceFields({ choices, selected, title, onChange, t }: {
  choices: Choice[]; selected: string[]; title: string; onChange: (values: string[]) => void; t: Translate;
}) {
  const missing = selected.filter(id => !choices.some(choice => choice.id === id));
  return <details className="website-overview-choice-fields">
    <summary>{t(title)} · {selected.length}</summary>
    {!choices.length && !missing.length && <p>{t("No choices available")}</p>}
    <div className="website-overview-choice-list">
      {[...choices, ...missing.map(id => ({ id, name: t("Unavailable selection") }))].map(choice => <label key={choice.id}>
        <input type="checkbox" checked={selected.includes(choice.id)} disabled={!selected.includes(choice.id) && selected.length >= maxSelections}
          onChange={event => onChange(event.target.checked ? [...selected, choice.id] : selected.filter(id => id !== choice.id))} />
        <span data-no-translate>{choice.name}</span>
      </label>)}
    </div>
    <button type="button" disabled={!selected.length} onClick={() => onChange([])}>{t("Clear selection")}</button>
  </details>;
}

export function WebsiteOverviewFields({ value, sources, scope, refresh, onChange, t }: {
  value: WebsiteOverviewSettings; sources: OverviewSources; scope: Scope; refresh: number;
  onChange: (value: WebsiteOverviewSettings) => void; t: Translate;
}) {
  const choices = availableSources(sources, value.kind);
  const axes = availableAxes(sources, value);
  function change(patch: Partial<WebsiteOverviewSettings>) { onChange({ ...value, ...patch }); }
  function changeKind(kind: WebsiteOverviewSettings["kind"]) {
    if (kind === value.kind) return;
    change({ kind, sourceId: "", preselection: {}, visitorFilters: {}, ...(kind !== "calendar" && { horizon: null }) });
  }
  return <section className="website-overview-fields">
    <h3>{t("Overview list")}</h3>
    <label>{t("Overview source type")}<select value={value.kind} onChange={event => changeKind(event.target.value as WebsiteOverviewSettings["kind"])}>
      <option value="calendar">{t("Calendar events")}</option><option value="groups">{t("Groups")}</option><option value="news">{t("News")}</option>
    </select></label>
    <label>{t("Overview source")}<select value={value.sourceId} onChange={event => change({ sourceId: event.target.value, preselection: {}, visitorFilters: {} })}>
      <option value="">{t("Choose an approved source")}</option>
      {value.sourceId && !choices.some(choice => choice.id === value.sourceId) && <option value={value.sourceId}>{t("Unavailable selection")}</option>}
      {choices.map(choice => <option value={choice.id} key={choice.id} data-no-translate>{choice.title}</option>)}
    </select></label>
    {!choices.length && <p>{t("Enable the corresponding public content source to create this overview.")}</p>}
    <label>{t("List heading")}<input maxLength={160} value={value.heading} onChange={event => change({ heading: event.target.value })} /></label>
    {value.sourceId && <>
      <h4>{t("Content preselection")}</h4>
      <p>{t("An empty preselection includes all approved entries. Choices within one filter are combined.")}</p>
      {Object.entries(axes).map(([key, axisChoices]) => {
        const axis = key as WebsiteOverviewAxis;
        return <ChoiceFields key={"pre-" + axis} title={axisLabels[axis]} choices={axisChoices} selected={value.preselection[axis] ?? []}
          onChange={selected => change({ preselection: updateChoices(value.preselection, axis, selected) })} t={t} />;
      })}
      <h4>{t("Visitor filters")}</h4>
      <p>{t("Select the choices visitors can filter by. No selection hides that filter.")}</p>
      {Object.entries(axes).map(([key, axisChoices]) => {
        const axis = key as WebsiteOverviewAxis;
        return <ChoiceFields key={"visitor-" + axis} title={axisLabels[axis]} choices={axisChoices} selected={value.visitorFilters[axis] ?? []}
          onChange={selected => change({ visitorFilters: updateChoices(value.visitorFilters, axis, selected) })} t={t} />;
      })}
    </>}
    <label>{t("List presentation")}<select value={value.presentation} onChange={event => change({ presentation: event.target.value as WebsiteOverviewSettings["presentation"] })}>
      <option value="cards">{t("Cards")}</option><option value="list">{t("List")}</option><option value="compact">{t("Compact")}</option>
    </select></label>
    <label><input type="checkbox" checked={value.showImages} onChange={event => change({ showImages: event.target.checked })} /> {t("Show entry images")}</label>
    {value.showImages && <div className="website-overview-placeholder">
      <h4>{t("Placeholder image")}</h4>
      <p>{t("Used when an entry has no published image.")}</p>
      <WebsitePageImageBlockFields block={{ type: "image", label: "", imageId: value.placeholderImageId ?? "" }}
        scope={scope} t={t} refresh={refresh} onChange={block => block.type === "image" && change({ placeholderImageId: block.imageId || null })} />
      {value.placeholderImageId && <button type="button" onClick={() => change({ placeholderImageId: null })}>{t("Remove placeholder image")}</button>}
    </div>}
    <label><input type="checkbox" checked={value.showExcerpt} onChange={event => change({ showExcerpt: event.target.checked })} /> {t("Show entry descriptions")}</label>
    <label>{t("Maximum entries")}<input type="number" min={1} max={100} value={value.limit} onChange={event => change({ limit: Number(event.target.value) })} /></label>
    <label>{t("Empty-list message")}<input maxLength={320} value={value.emptyText} onChange={event => change({ emptyText: event.target.value })} /></label>
    {value.kind === "calendar" && <>
      <label><input type="checkbox" checked={!!value.horizon} onChange={event => change({ horizon: event.target.checked ? { amount: 30, unit: "days" } : null })} /> {t("Limit appointment period")}</label>
      {value.horizon && <div className="website-overview-period">
        <label>{t("Period length")}<input type="number" min={1} max={maxPeriod[value.horizon.unit]} value={value.horizon.amount}
          onChange={event => value.horizon && change({ horizon: { ...value.horizon, amount: Number(event.target.value) } })} /></label>
        <label>{t("Period unit")}<select value={value.horizon.unit} onChange={event => {
          const unit = event.target.value as keyof typeof maxPeriod;
          if (value.horizon) change({ horizon: { unit, amount: Math.min(value.horizon.amount, maxPeriod[unit]) } });
        }}><option value="days">{t("Days")}</option><option value="months">{t("Months")}</option><option value="years">{t("Years")}</option></select></label>
      </div>}
    </>}
  </section>;
}

export type OverviewPreviewResult<Content> = {
  kind: WebsiteOverviewSettings["kind"]; content: Content; choices: AxisChoices; selected: Requested;
  placeholder?: { id: string; altText: string; credit: string } | null;
};

type Request = <Result>(scope: Scope, path: string, signal: AbortSignal, mutation: { method: "POST"; body: object }) => Promise<Result>;
export function WebsiteOverviewPreview<Content>({ value, scope, t, request, render }: {
  value: WebsiteOverviewSettings; scope: Scope; t: Translate; request: Request;
  render: (result: OverviewPreviewResult<Content>) => ReactNode;
}) {
  const configuration = JSON.stringify(value);
  const [filter, setFilter] = useState<{ configuration: string; requested: Requested } | null>(null);
  const requested = filter?.configuration === configuration ? filter.requested : {};
  const payload = JSON.stringify({ overview: value, requested });
  const { departmentId, csrfToken, language } = scope;
  const key = departmentId + payload;
  const [result, setResult] = useState<{ key: string; data: OverviewPreviewResult<Content> | null } | null>(null);
  const ready = websiteOverviewDraftComplete(value);
  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void request<OverviewPreviewResult<Content>>({ departmentId, csrfToken, language }, "/overview-preview", controller.signal,
        { method: "POST", body: JSON.parse(payload) as object })
        .then(data => { if (!controller.signal.aborted) setResult({ key, data }); })
        .catch(() => { if (!controller.signal.aborted) setResult({ key, data: null }); });
    }, 180);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [departmentId, csrfToken, language, request, key, payload, ready]);
  const current = result?.key === key ? result : null;
  return <section className={"website-overview-preview " + value.presentation}>
    <h3 data-no-translate>{value.heading || t("Overview list")}</h3>
    {!ready ? <p>{t("Choose an approved source and valid list settings.")}</p> : !current
      ? <p role="status">{t("Loading overview…")}</p>
      : !current.data ? <p role="alert">{t("This selection is unavailable.")}</p> : <>
        {!!Object.values(current.data.choices).some(choices => choices?.length) && <div className="website-overview-preview-filters">
          {Object.entries(current.data.choices).map(([key, choices]) => {
            const axis = key as WebsiteOverviewAxis;
            return choices.length > 0 && <label key={axis}>{t(axisLabels[axis])}
              <select value={current.data?.selected[axis] ?? ""} onChange={event => {
                const next = { ...requested };
                if (event.target.value) next[axis] = event.target.value;
                else delete next[axis];
                setFilter({ configuration, requested: next });
              }}><option value="">{t("All")}</option>
                {choices.map(choice => <option value={choice.id} key={choice.id} data-no-translate>{choice.name}</option>)}
              </select>
            </label>;
          })}
          <button type="button" disabled={!Object.keys(requested).length} onClick={() => setFilter({ configuration, requested: {} })}>{t("Clear filters")}</button>
        </div>}
        {render(current.data)}
      </>}
  </section>;
}
