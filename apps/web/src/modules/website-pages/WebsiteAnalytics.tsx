import { useEffect, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { WebsiteAnalyticsReport, WebsiteAnalyticsSettings, WebsiteAnalyticsSummary } from "@smart-church/contracts";
import type { ModuleContext } from "../../module-registry";
import "./website-analytics.css";

type Scope = Pick<ModuleContext, "departmentId" | "csrfToken" | "language">;
type Mutation = { method: "PUT" | "POST"; body: object };
type Translate = (message: string) => string;
type Dimension = "page" | "browser" | "device" | "os" | "country" | "referrer";
type Query = { start: string; end: string; timezone: string } & Record<Dimension, string>;
const dimensions = [
  { key: "page", group: "pages", label: "Pages" },
  { key: "browser", group: "browsers", label: "Browsers" },
  { key: "device", group: "devices", label: "Devices" },
  { key: "os", group: "os", label: "Operating systems" },
  { key: "country", group: "countries", label: "Countries" },
  { key: "referrer", group: "referrers", label: "Referrers" },
] as const;
const presets = [7, 30, 90, 365] as const;
const dayMs = 86_400_000;
const timezones = Array.from(new Set(["UTC", ...(typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : ["Europe/Zurich", "Europe/Berlin", "America/New_York"])]));
const emptyDimensions = { page: "", browser: "", device: "", os: "", country: "", referrer: "" };

function dateRange(timezone: string, days: number) {
  const parts = new Intl.DateTimeFormat("en-CA", { year: "numeric", month: "2-digit", day: "2-digit", timeZone: timezone }).formatToParts(new Date());
  const datePart = (type: string) => parts.find(part => part.type === type)?.value ?? "";
  const end = datePart("year") + "-" + datePart("month") + "-" + datePart("day");
  const start = new Date(Date.parse(end + "T00:00:00Z") - (days - 1) * dayMs).toISOString().slice(0, 10);
  return { start, end };
}

function defaultQuery(settings: WebsiteAnalyticsSettings): Query {
  return { ...dateRange(settings.timezone, settings.defaultDays), timezone: settings.timezone, ...emptyDimensions };
}

function validRange(start: string, end: string) {
  const valid = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && !value.startsWith("0000") && Number.isFinite(Date.parse(value + "T00:00:00Z"))
    && new Date(value + "T00:00:00Z").toISOString().slice(0, 10) === value;
  return valid(start) && valid(end) && start <= end && Date.parse(end) - Date.parse(start) < 366 * dayMs;
}

function timezoneOptions(current: string) {
  return timezones.includes(current) ? timezones : [current, ...timezones];
}

const summaryFields: ReadonlyArray<{ key: keyof WebsiteAnalyticsSummary; label: string }> = [
  { key: "pageviews", label: "Page views" }, { key: "visits", label: "Visits" },
  { key: "visitors", label: "Estimated daily visitors" }, { key: "bounces", label: "Single-page visits" },
  { key: "bounceRate", label: "Bounce rate" }, { key: "averageDurationSeconds", label: "Average visit duration" },
];

function numberText(summary: WebsiteAnalyticsSummary, field: keyof WebsiteAnalyticsSummary, locale: string) {
  const value = summary[field];
  if (field === "bounceRate") return new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 }).format(value / 100);
  if (field === "averageDurationSeconds") {
    const seconds = Math.max(0, Math.round(value));
    return new Intl.NumberFormat(locale, { style: "unit", unit: "minute", unitDisplay: "short" }).format(Math.floor(seconds / 60))
      + " " + new Intl.NumberFormat(locale, { style: "unit", unit: "second", unitDisplay: "short" }).format(seconds % 60);
  }
  return new Intl.NumberFormat(locale).format(value);
}

function shortDate(date: string, locale: string) {
  return new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" }).format(new Date(date + "T00:00:00Z"));
}

function AnalyticsChart({ report, locale, t }: { report: WebsiteAnalyticsReport; locale: string; t: Translate }) {
  const max = Math.max(1, ...report.days.map(day => day.pageviews));
  const step = Math.max(1, Math.ceil(report.days.length / 72));
  const buckets = report.days.reduce<{ start: string; end: string; pageviews: number }[]>((result, day, index) => {
    if (index % step === 0) result.push({ start: day.date, end: day.date, pageviews: day.pageviews });
    else { const last = result.at(-1)!; last.end = day.date; last.pageviews += day.pageviews; }
    return result;
  }, []);
  const peak = Math.max(max, ...buckets.map(bucket => bucket.pageviews));
  return <section className="website-analytics-chart">
    <h3>{t("Page views over time")}</h3>
    {report.summary.pageviews > 0 ? <>
      <div className="website-analytics-bars" role="img" aria-label={t("Page views over time")}>
        {buckets.map(bucket => <span key={bucket.start} title={shortDate(bucket.start, locale) + (bucket.end !== bucket.start ? " – " + shortDate(bucket.end, locale) : "") + ": " + new Intl.NumberFormat(locale).format(bucket.pageviews)}>
          <span style={{ "--bar-height": String(bucket.pageviews / peak * 100) + "%" } as CSSProperties} />
        </span>)}
      </div>
      <div className="website-analytics-chart-axis"><span>{shortDate(report.start, locale)}</span><span>{shortDate(report.end, locale)}</span></div>
    </> : <p>{t("No visits were recorded for these filters.")}</p>}
    <details>
      <summary>{t("Daily statistics table")}</summary>
      <div className="website-analytics-table-wrap"><table>
        <thead><tr><th scope="col">{t("Date")}</th>{summaryFields.map(field => <th key={field.key} scope="col">{t(field.label)}</th>)}</tr></thead>
        <tbody>{report.days.map(day => <tr key={day.date}><th scope="row">{shortDate(day.date, locale)}</th>{summaryFields.map(field => <td key={field.key}>{numberText(day, field.key, locale)}</td>)}</tr>)}</tbody>
      </table></div>
    </details>
  </section>;
}

export function WebsiteAnalytics({ scope, request, t }: {
  scope: Scope;
  request: <Result>(scope: Scope, path: string, signal: AbortSignal, mutation?: Mutation) => Promise<Result>;
  t: Translate;
}) {
  const { departmentId, csrfToken, language } = scope;
  const locale = language ?? "en";
  const [started, setStarted] = useState(false);
  const [settings, setSettings] = useState<WebsiteAnalyticsSettings | null>(null);
  const [draftSettings, setDraftSettings] = useState<WebsiteAnalyticsSettings | null>(null);
  const [settingsError, setSettingsError] = useState("");
  const [reportError, setReportError] = useState("");
  const [notice, setNotice] = useState("");
  const [settingsReload, setSettingsReload] = useState(0);
  const [reportReload, setReportReload] = useState(0);
  const [report, setReport] = useState<WebsiteAnalyticsReport | null>(null);
  const [choices, setChoices] = useState<WebsiteAnalyticsReport["choices"] | null>(null);
  const [draftQuery, setDraftQuery] = useState<Query | null>(null);
  const [query, setQuery] = useState<Query | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const dirty = Boolean(settings && draftSettings && JSON.stringify(settings) !== JSON.stringify(draftSettings));

  useEffect(() => {
    if (!started) return;
    const controller = new AbortController();
    setSettingsError("");
    void request<WebsiteAnalyticsSettings>({ departmentId, csrfToken, language }, "/analytics-settings", controller.signal)
      .then(value => {
        if (!controller.signal.aborted) {
          setSettings(value); setDraftSettings(value);
          setQuery(previous => previous ?? defaultQuery(value));
          setDraftQuery(previous => previous ?? defaultQuery(value));
        }
      })
      .catch(reason => { if (!controller.signal.aborted) setSettingsError(reason instanceof Error ? reason.message : "Could not load visitor statistics settings."); });
    return () => controller.abort();
  }, [started, departmentId, settingsReload, request, csrfToken, language]);

  useEffect(() => {
    if (!query) return;
    const controller = new AbortController();
    setReport(null); setReportError("");
    const params = new URLSearchParams(Object.entries(query).filter(([, value]) => value));
    void request<WebsiteAnalyticsReport>({ departmentId, csrfToken, language }, "/analytics?" + params, controller.signal)
      .then(value => { if (!controller.signal.aborted) { setReport(value); setChoices(value.choices); } })
      .catch(reason => { if (!controller.signal.aborted) setReportError(reason instanceof Error ? reason.message : "Could not load visitor statistics."); });
    return () => controller.abort();
  }, [query, reportReload, request, departmentId, csrfToken, language]);

  useEffect(() => () => pending.current?.abort(), [departmentId]);

  async function updateSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || !draftSettings || !dirty || pending.current) return;
    const controller = new AbortController();
    pending.current = controller; setBusy(true); setSettingsError(""); setNotice("");
    try {
      const { enabled, timezone, defaultDays } = draftSettings;
      const saved = await request<WebsiteAnalyticsSettings>(scope, "/analytics-settings", controller.signal, {
        method: "PUT", body: { expectedRevision: settings.revision, enabled, timezone, defaultDays },
      });
      if (!controller.signal.aborted) {
        setSettings(saved); setDraftSettings(saved); setNotice("Visitor statistics settings saved.");
        if (saved.timezone !== settings.timezone || saved.defaultDays !== settings.defaultDays) {
          const next = defaultQuery(saved); setDraftQuery(next); setQuery(next);
        }
      }
    } catch (reason) {
      if (!controller.signal.aborted) setSettingsError(reason instanceof Error ? reason.message : "Could not save visitor statistics settings.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  async function clearStatistics() {
    if (!settings || pending.current || !window.confirm(t("Permanently clear all visitor statistics for this website?"))) return;
    const controller = new AbortController();
    pending.current = controller; setBusy(true); setSettingsError(""); setNotice("");
    try {
      await request(scope, "/analytics/clear", controller.signal, { method: "POST", body: { expectedRevision: settings.revision, confirm: true } });
      if (!controller.signal.aborted) {
        setNotice("Visitor statistics cleared."); setSettingsReload(value => value + 1); setReportReload(value => value + 1);
      }
    } catch (reason) {
      if (!controller.signal.aborted) setSettingsError(reason instanceof Error ? reason.message : "Could not clear visitor statistics.");
    } finally {
      if (pending.current === controller) pending.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function setFilter(key: Dimension, value: string) {
    if (!draftQuery) return;
    const next = { ...draftQuery, [key]: value };
    setDraftQuery(next); if (validRange(next.start, next.end)) setQuery(next);
  }

  return <details className="module-card website-analytics" onToggle={event => { if (event.currentTarget.open) setStarted(true); }}>
    <summary>{t("Website visitor statistics")}</summary>
    {started && <>
      <p>{t("Counts use aggregate estimates. Visits end after 30 minutes of inactivity; daily estimated visitors are summed across the selected period. No raw IP addresses or visitor identifiers are stored.")}</p>
      {!settings && !settingsError && <p role="status">{t("Loading visitor statistics settings…")}</p>}
      {settingsError && <p role="alert" className="module-error">{t(settingsError)} <button type="button" disabled={busy} onClick={() => setSettingsReload(value => value + 1)}>{t("Reload settings")}</button></p>}
      {notice && <p role="status">{t(notice)}</p>}
      {settings && draftSettings && <form onSubmit={updateSettings}>
        <fieldset disabled={busy}>
          <legend>{t("Visitor statistics settings")}</legend>
          <label className="website-analytics-check"><input type="checkbox" checked={draftSettings.enabled} onChange={event => setDraftSettings({ ...draftSettings, enabled: event.target.checked })} />{t("Collect website visitor statistics")}</label>
          {!settings.enabled && <p>{t("Collection is disabled. Existing statistics remain available.")}</p>}
          <div className="website-page-actions">
            <label>{t("Default time zone")}<select value={draftSettings.timezone} onChange={event => setDraftSettings({ ...draftSettings, timezone: event.target.value })}>
              {timezoneOptions(draftSettings.timezone).map(zone => <option key={zone}>{zone}</option>)}
            </select></label>
            <label>{t("Default date range")}<select value={draftSettings.defaultDays} onChange={event => setDraftSettings({ ...draftSettings, defaultDays: Number(event.target.value) })}>{presets.map(days => <option value={days} key={days}>{days} {t("days")}</option>)}</select></label>
            <button type="submit" className="button button-primary" disabled={!dirty}>{t("Save statistics settings")}</button>
            <button type="button" disabled={!dirty} onClick={() => setDraftSettings(settings)}>{t("Discard changes")}</button>
            <button type="button" disabled={dirty} onClick={() => void clearStatistics()}>{t("Clear visitor statistics")}</button>
          </div>
        </fieldset>
      </form>}
      {draftQuery && <form className="website-analytics-filters" onSubmit={event => {
        event.preventDefault(); if (validRange(draftQuery.start, draftQuery.end)) setQuery({ ...draftQuery });
      }}>
        <div className="website-page-actions">
          {presets.map(days => <button key={days} type="button" onClick={() => {
            const next = { ...draftQuery, ...dateRange(draftQuery.timezone, days) }; setDraftQuery(next); setQuery(next);
          }}>{t("Last")} {days} {t("days")}</button>)}
          <button type="button" onClick={() => setReportReload(value => value + 1)}>{t("Reload statistics")}</button>
        </div>
        <div className="website-page-actions">
          <label>{t("From")}<input type="date" required value={draftQuery.start} onChange={event => setDraftQuery({ ...draftQuery, start: event.target.value })} /></label>
          <label>{t("To")}<input type="date" required value={draftQuery.end} onChange={event => setDraftQuery({ ...draftQuery, end: event.target.value })} /></label>
          <label>{t("Time zone")}<select value={draftQuery.timezone} onChange={event => setDraftQuery({ ...draftQuery, timezone: event.target.value })}>
            {timezoneOptions(draftQuery.timezone).map(zone => <option key={zone}>{zone}</option>)}
          </select></label>
          <button type="submit" disabled={!validRange(draftQuery.start, draftQuery.end)}>{t("Apply date range")}</button>
        </div>
        {!validRange(draftQuery.start, draftQuery.end) && <p role="status">{t("Choose a valid date range of at most 366 days.")}</p>}
        {choices && <div className="website-analytics-filter-grid">{dimensions.map(dimension => <label key={dimension.key}>{t(dimension.label)}
          <select value={draftQuery[dimension.key]} onChange={event => setFilter(dimension.key, event.target.value)}>
            <option value="">{t("All")}</option>
            {draftQuery[dimension.key] && !choices[dimension.group].some(choice => choice.key === draftQuery[dimension.key]) &&
              <option value={draftQuery[dimension.key]}>{draftQuery[dimension.key]}</option>}
            {choices[dimension.group].map(choice => <option key={choice.key} value={choice.key} data-no-translate>{choice.label}</option>)}
          </select></label>)}</div>}
        <button type="button" disabled={!Object.keys(emptyDimensions).some(key => draftQuery[key as Dimension])} onClick={() => { const next = { ...draftQuery, ...emptyDimensions }; setDraftQuery(next); if (validRange(next.start, next.end)) setQuery(next); }}>{t("Clear filters")}</button>
      </form>}
      {reportError && <p role="alert" className="module-error">{t(reportError)}</p>}
      {query && !report && !reportError && <p role="status">{t("Loading visitor statistics…")}</p>}
      {report && <>
        <div className="website-analytics-summary">{summaryFields.map(field => <div key={field.key}>
          <span>{t(field.label)}</span><strong>{numberText(report.summary, field.key, locale)}</strong>
        </div>)}</div>
        <AnalyticsChart report={report} locale={locale} t={t} />
        <div className="website-analytics-breakdowns">{dimensions.map(dimension => {
          const rows = report.breakdowns[dimension.group];
          return <section className="website-analytics-breakdown" key={dimension.key}>
            <h3>{t(dimension.label)}</h3>
            {rows.length ? <div className="website-analytics-table-wrap"><table><thead><tr>
              <th scope="col">{t(dimension.label)}</th><th scope="col">{t("Page views")}</th><th scope="col">{t("Visits")}</th>
            </tr></thead><tbody>{rows.map(row => <tr key={row.key}><th scope="row">
              <button type="button" data-no-translate onClick={() => setFilter(dimension.key, row.key)}>{row.label}</button>
            </th><td>{numberText(row, "pageviews", locale)}</td><td>{numberText(row, "visits", locale)}</td></tr>)}</tbody></table></div> : <p>{t("No data available.")}</p>}
          </section>;
        })}</div>
      </>}
    </>}
  </details>;
}
