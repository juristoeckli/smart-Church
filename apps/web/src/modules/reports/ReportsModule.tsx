import { Fragment, useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Download, Play, Save, Trash2 } from "lucide-react";
import type { ModuleContext } from "../../module-registry";
import { ChartTypeOptions, DesignerChart } from "./DesignerChart";
import { ReportAxisFields } from "./ReportAxisFields";
import type { ReportChartType } from "./report-chart-data";
import { formatUserDate } from "../../date-format";
import { getActiveLanguage } from "../../i18n";
import { songReportMonths } from "./song-report-months";
import "./reports.css";

type ReportKey = "people-directory" | "people-consent-history" | "people-status-changes" | "people-first-contact-trend" | "people-membership-growth" | "upcoming-birthdays" | "upcoming-anniversaries" | "group-summary" | "group-roster" | "group-growth" | "group-type-development" | "group-meeting-attendance" | "group-attendance-by-role" | "group-meeting-feedback" | "group-lifecycle" | "event-attendance" | "event-recorded-facts-monthly" | "event-staffing" | "event-absence-conflicts" | "event-service-plan" | "event-registration-summary" | "event-registration-details" | "check-in-trend" | "visitor-follow-up" | "worship-song-usage" | "worship-ccli-usage" | "resource-bookings" | "resource-utilization" | "finance-account-summary" | "finance-budget-vs-actual" | "finance-donor-giving";
type ReportDefinition = { key: ReportKey; title: string; description: string; permission: string };
type ReportColumn = { key: string; label: string };
type ReportResult = { arrangementLinks?: ({ id: string | null } | null)[]; cueLinks?: (string | null)[]; eventLinks?: string[]; songLinks?: (string | null)[]; reportKey: ReportKey; title: string; generatedAt: string; columns: ReportColumn[]; rows: Array<Record<string, string | number | boolean | null>> };
type GroupOption = { id: string; name: string };
type Filters = { planSong?: string; dutyState?: string; dutyRole?: string; dutyCategory?: string; dutyPerson?: string; from?: string; to?: string; groupId?: string; groupType?: string; status?: string; followUpStatus?: string; accountingYear?: string; period?: string; milestones?: string; songBreakdown?: string; includeUnusedSongs?: string; songSearch?: string; missingCcli?: string; songCategoryId?: string; songCalendarId?: string };
type ScheduleStatus = "ready" | "unavailable" | "failed" | "too_large";
const scheduleStatusLabels: Record<ScheduleStatus, string> = { ready: "Ready", unavailable: "Report unavailable", failed: "Failed", too_large: "Result too large" };
type ScheduleFields = { notifyWhenReady?: boolean | null; scheduleDays?: 1 | 7 | null; nextRunAt?: string | null; lastRunAt?: string | null; lastRunStatus?: ScheduleStatus | null; runHistory?: { ranAt: string; status: ScheduleStatus }[] | null };
type SavedReport = { id: string; reportKey: ReportKey; name: string; filters: Filters; ownerId: string; shareScope: "private" | "department"; canEdit: boolean } & ScheduleFields;
type DesignerField = { key: string; label: string; type: "text" | "number" | "date" | "datetime" | "multiselect"; options?: string[]; fractional?: boolean };
type DesignerDataset = { key: "people" | "groups" | "memberships" | "events" | "eventFacts" | "finance" | "resourceBookings"; title: string; description: string; fields: DesignerField[] };
type DesignerFilter = { field: string; operator: "equals" | "includes" | "contains" | "gt" | "gte" | "lt" | "lte"; value: string };
type DesignerAxis = string | string[];
type DesignerDefinition = { dataset: DesignerDataset["key"]; columns: string[]; filters: Array<{ field: string; operator: DesignerFilter["operator"]; value: string | number }>; sortBy: string; direction: "asc" | "desc"; groupBy?: DesignerAxis; pivotBy?: DesignerAxis; chartType?: ReportChartType; aggregate?: { operation: "count" | "sum" | "average"; field?: string } };
type DesignerResult = { dataset: DesignerDataset["key"]; title: string; generatedAt: string; columns: ReportColumn[]; rows: Array<Record<string, string | number | boolean | null>>; totalRows: number; capped: boolean; chartType?: ReportChartType; chartCategoryKeys?: string[] };
type SavedDesignerReport = { id: string; name: string; definition: DesignerDefinition; shareScope: "private" | "department"; canEdit: boolean; createdAt: string; updatedAt: string } & ScheduleFields;

function designerAxisKeys(axis?: DesignerAxis) {
  return typeof axis === "string" ? [axis] : axis ?? [];
}

function csvCell(value: unknown) {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? "'" + text : text;
  return "\"" + safe.replace(/"/g, "\"\"") + "\"";
}

function printText(value: unknown) {
  return String(value ?? "—").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character] ?? character);
}

function downloadPrintableReport(result: ReportResult | DesignerResult) {
  const { title, generatedAt, columns, rows } = result;
  const summary = "totalRows" in result
    ? `${result.totalRows} rows · previewing ${rows.length}${result.capped ? " · dataset capped at 5,000 source rows" : ""}`
    : `${rows.length} rows`;
  const headings = columns.map((column) => `<th scope="col">${printText(column.label)}</th>`).join("");
  const body = rows.map((row) => `<tr>${columns.map((column) => `<td>${printText(row[column.key])}</td>`).join("")}</tr>`).join("");
  const table = rows.length ? `<table><thead><tr>${headings}</tr></thead><tbody>${body}</tbody></table>` : "<p>No rows match this report.</p>";
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>${printText(title)}</title><style>
      @page{size:landscape;margin:12mm}body{font:12px system-ui,sans-serif;color:#101010}
      h1{margin-bottom:4px}table{width:100%;border-collapse:collapse}thead{display:table-header-group}
      th,td{text-align:left;vertical-align:top;border:1px solid #aaa;padding:5px;overflow-wrap:anywhere}
      th{background:#eee}tr{break-inside:avoid}@media print{.print-help{display:none}}
    </style></head><body><h1>${printText(title)}</h1>
    <p>${printText(summary)} · generated ${printText(new Date(generatedAt).toLocaleString())}</p>
    <p class="print-help">Use your browser’s print dialog to print or save as PDF.</p>${table}</body></html>`;
  const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `${"reportKey" in result ? result.reportKey : `ad-hoc-${result.dataset}`}-print.html`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
type UsageEvent = { id: string; title: string; eventDate: string; reviewed: boolean };
type UsagePage = { events: UsageEvent[]; hasMore: boolean };

function CcliEventList({ songId, filters, request, onNavigateEntity, reviewedOnly }: {
  reviewedOnly: boolean;
  songId: string;
  filters: Filters;
  request: <T>(url: string, init: RequestInit) => Promise<T>;
  onNavigateEntity: ModuleContext["onNavigateEntity"];
}) {
  const [offset, setOffset] = useState(0);
  const [page, setPage] = useState<UsagePage>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [reviewed, planned, previous, next, empty, error, again] = {
    en: ["Reviewed", "From run sheet", "Previous", "Next", "No matching events", "Could not load events", "Retry"],
    de: ["Geprüft", "Aus Ablaufplan", "Zurück", "Weiter", "Keine passenden Anlässe", "Anlässe konnten nicht geladen werden", "Erneut versuchen"],
    fr: ["Vérifié", "D’après le déroulé", "Précédent", "Suivant", "Aucun événement correspondant", "Chargement impossible", "Réessayer"],
    it: ["Verificato", "Da scaletta", "Precedente", "Avanti", "Nessun evento corrispondente", "Caricamento non riuscito", "Riprova"],
  }[getActiveLanguage()];
  useEffect(() => {
    const controller = new AbortController();
    setPage(undefined);
    setFailed(false);
    void request<UsagePage>("/api/modules/reports/ccli-events", {
      method: "POST", signal: controller.signal, body: JSON.stringify({ songId, filters, offset, reviewedOnly }),
    }).then(data => { if (!controller.signal.aborted) setPage(data); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [songId, filters, offset, retry, request, reviewedOnly]);
  if (failed) return <p role="alert">{error} <button type="button" onClick={() => setRetry(n => n + 1)}>{again}</button></p>;
  if (!page) return <span role="status">…</span>;
  return <>
    {!page.events.length && <p role="status">{empty}</p>}
    <ol start={offset + 1}>{page.events.map(item => <li key={item.id}>
      <time dateTime={item.eventDate}>{formatUserDate(item.eventDate)}</time> · {onNavigateEntity
        ? <button type="button" className="button button-quiet" data-no-translate onClick={() => onNavigateEntity("event", item.id)}>{item.title}</button>
        : <span data-no-translate>{item.title}</span>} · {item.reviewed ? reviewed : planned}
    </li>)}</ol>
    {offset > 0 && <button type="button" className="button button-secondary" onClick={() => setOffset(offset - 50)}>{previous}</button>}
    {page.hasMore && <button type="button" className="button button-secondary" onClick={() => setOffset(offset + 50)}>{next}</button>}
  </>;
}

export function ReportsModule({ department, departmentId, csrfToken, canManageSite, onNavigateEntity, onOpenEventRole, onOpenRunSheetItem, onOpenSongArrangement, state, onStateChange }: ModuleContext) {
  const [definitions, setDefinitions] = useState<ReportDefinition[]>([]);
  const [groups, setGroups] = useState<GroupOption[]>([]);
  const [historicalGroupTypes, setHistoricalGroupTypes] = useState<string[]>([]);
  const [saved, setSaved] = useState<SavedReport[]>([]);
  const ccliRequested = useRef(state === "worship-ccli-usage");
  useEffect(() => {
    if (state === "worship-ccli-usage") onStateChange("");
  }, [state, onStateChange]);
  const [reportKey, setReportKey] = useState<ReportKey | "">("");
  const [filters, applyFilters] = useState<Filters>({});
  const [result, setResult] = useState<ReportResult | null>(null);
  const [usageSong, setUsageSong] = useState<{ id: string; column: string }>();
  const [selectedRows, setSelectedRows] = useState(new Set<number>());
  const ccliFilters = useRef<Filters | null>(null);
  const canSelectSongs = result?.reportKey === "worship-ccli-usage" && ccliFilters.current !== null
    && result.songLinks?.length === result.rows.length && result.songLinks.every(Boolean);
  const selecting = canSelectSongs && selectedRows.size > 0;
  const exportRows = selecting ? result.rows.filter((_, index) => selectedRows.has(index)) : result?.rows ?? [];
  const [selectAll, selectedLabel, clearSelection, staleSelection] = {
    en: ["Select all songs", "Songs to export", "Clear selection", "Selection changed. Run the report again."],
    de: ["Alle Lieder auswählen", "Lieder für den Export", "Auswahl löschen", "Auswahl geändert. Bericht erneut ausführen."],
    fr: ["Sélectionner tous les chants", "Chants à exporter", "Effacer la sélection", "Sélection modifiée. Relancez le rapport."],
    it: ["Seleziona tutti i brani", "Brani da esportare", "Cancella selezione", "Selezione cambiata. Esegui di nuovo il rapporto."],
  }[getActiveLanguage()];
  const [savedName, setSavedName] = useState("");
  const [shareSavedReport, setShareSavedReport] = useState(false);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [section, setSection] = useState<"catalog" | "designer">("catalog");
  const [designerCatalog, setDesignerCatalog] = useState<DesignerDataset[]>([]);
  const [savedDesigner, setSavedDesigner] = useState<SavedDesignerReport[]>([]);
  const [datasetKey, setDatasetKey] = useState<DesignerDataset["key"] | "">("");
  const datasetKeyRef = useRef<DesignerDataset["key"] | "">("");
  const [designerColumns, setDesignerColumns] = useState<string[]>([]);
  const [designerFilters, setDesignerFilters] = useState<DesignerFilter[]>([]);
  const [designerSortBy, setDesignerSortBy] = useState("");
  const [designerDirection, setDesignerDirection] = useState<"asc" | "desc">("asc");
  const [designerGroupBy, setDesignerGroupBy] = useState<string[]>([]);
  const [designerPivotBy, setDesignerPivotBy] = useState<string[]>([]);
  const [defaultDesignerChart, setDefaultDesignerChart] = useState<ReportChartType>("table");
  const [designerAggregate, setDesignerAggregate] = useState<"count" | "sum" | "average">("count");
  const [designerAggregateField, setDesignerAggregateField] = useState("");
  const [designerResult, setDesignerResult] = useState<DesignerResult | null>(null);
  const [designerReportName, setDesignerReportName] = useState("");
  const [shareDesignerReport, setShareDesignerReport] = useState(false);
  const [selectedDesignerId, setSelectedDesignerId] = useState("");
  const [designerRunning, setDesignerRunning] = useState(false);
  const canManageReports = canManageSite || (department.modulePermissions?.reports ?? []).includes("manage");

  type WorkbookSource = { url: string; body?: string };
  const reportWorkbook = useRef<WorkbookSource | null>(null);
  const designerWorkbook = useRef<WorkbookSource | null>(null);
  const [exportingWorkbook, setExportingWorkbook] = useState(false);

  async function downloadWorkbook(source: WorkbookSource | null, fileName: string) {
    if (!source || exportingWorkbook) return;
    setError(""); setExportingWorkbook(true);
    try {
      const response = await fetch(source.url + (source.url.includes("?") ? "&" : "?") + "format=xlsx", {
        method: source.body ? "POST" : "GET",
        headers: { "x-department-id": departmentId, ...(source.body ? { "content-type": "application/json", "x-csrf-token": csrfToken } : {}) },
        body: source.body,
        cache: "no-store",
      });
      if (response.status === 409 && source.url.endsWith("/ccli-selection")) throw new Error(staleSelection);
      if (!response.ok) throw new Error("The workbook could not be exported.");
      const link = document.createElement("a");
      const objectUrl = URL.createObjectURL(await response.blob());
      link.href = objectUrl;
      link.download = fileName + ".xlsx";
      link.click();
      setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (reason) { setError(reason instanceof Error ? reason.message : "The workbook could not be exported."); }
    finally { setExportingWorkbook(false); }
  }

  const request = useCallback(async <T,>(url: string, init: RequestInit = {}): Promise<T> => {
    const response = await fetch(url, {
      ...init,
      headers: { "x-department-id": departmentId, ...(init.body ? { "content-type": "application/json", "x-csrf-token": csrfToken } : {}), ...init.headers },
      cache: "no-store",
    });
    const data = await response.json() as T | { error?: string };
    if (!response.ok) throw new Error((data as { error?: string }).error ?? "The request could not be completed.");
    return data as T;
  }, [departmentId, csrfToken]);

  const loadSupportingData = useCallback(async () => {
    setError("");
    try {
      const [nextDefinitions, nextSaved, nextDesignerCatalog, nextSavedDesigner] = await Promise.all([
        request<ReportDefinition[]>("/api/modules/reports/catalog"),
        request<SavedReport[]>("/api/modules/reports/saved"),
        request<DesignerDataset[]>("/api/modules/reports/designer/catalog"),
        request<SavedDesignerReport[]>("/api/modules/reports/designer/saved"),
      ]);
      setDefinitions(nextDefinitions);
      setSaved(nextSaved);
      setDesignerCatalog(nextDesignerCatalog);
      setSavedDesigner(nextSavedDesigner);
      const activeDefinition = nextDesignerCatalog.find((item) => item.key === datasetKeyRef.current) ?? nextDesignerCatalog[0];
      datasetKeyRef.current = activeDefinition?.key ?? "";
      setDatasetKey(activeDefinition?.key ?? "");
      if (activeDefinition) {
        setDesignerColumns((current) => { const valid = current.filter((key) => activeDefinition.fields.some((field) => field.key === key)); return valid.length ? valid : activeDefinition.fields.slice(0, 6).map((field) => field.key); });
        setDesignerSortBy((current) => activeDefinition.fields.some((field) => field.key === current) ? current : activeDefinition.fields[0]?.key ?? "");
      }
      if (ccliRequested.current) {
        ccliRequested.current = false;
        if (nextDefinitions.some(item => item.key === "worship-ccli-usage")) {
          const [{ from, to }] = songReportMonths(department.timeZone, getActiveLanguage());
          setReportKey("worship-ccli-usage");
          setFilters({ from, to, includeUnusedSongs: "yes" });
        } else {
          setError("The CCLI report is unavailable in this location.");
        }
      } else {
        setReportKey((current) => current && nextDefinitions.some((item) => item.key === current) ? current : nextDefinitions[0]?.key ?? "");
      }
      try { setGroups(await request<GroupOption[]>("/api/modules/reports/groups")); }
      catch { setGroups([]); }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not load reports."); }
    finally { setLoading(false); }
  }, [request, department.timeZone]);

  useEffect(() => { void loadSupportingData(); }, [loadSupportingData]);
  useEffect(() => {
    setHistoricalGroupTypes([]);
    if (reportKey !== "group-type-development") return;
    const controller = new AbortController();
    void request<string[]>("/api/modules/reports/historical-group-types", { signal:controller.signal })
      .then(types => { if (!controller.signal.aborted) setHistoricalGroupTypes(types); })
      .catch(() => {});
    return () => controller.abort();
  }, [reportKey,request]);

  const [songCategories, setSongCategories] = useState<{ id: string; name: string }[]>([]);
  const [categoryError, setCategoryError] = useState(false);
  const [songCalendars, setSongCalendars] = useState<{ id: string; name: string }[]>([]);
  const [calendarError, setCalendarError] = useState(false);
  useEffect(() => {
    setSongCategories([]);
    setCategoryError(false);
    setSongCalendars([]);
    setCalendarError(false);
    if (reportKey !== "worship-ccli-usage") return;
    const controller = new AbortController();
    void request<{ id: string; name: string }[]>("/api/modules/reports/song-categories", { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setSongCategories(items); })
      .catch(() => { if (!controller.signal.aborted) setCategoryError(true); });
    void request<{ id: string; name: string }[]>("/api/modules/reports/song-calendars", { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setSongCalendars(items); })
      .catch(() => { if (!controller.signal.aborted) setCalendarError(true); });
    return () => controller.abort();
  }, [request, reportKey]);

  const activeReport = useRef<AbortController | null>(null);
  useEffect(() => () => activeReport.current?.abort(), []);

  function invalidateReport() {
    activeReport.current?.abort();
    activeReport.current = null;
    setRunning(false);
    setResult(null);
    setUsageSong(undefined);
    setSelectedRows(new Set());
  }

  function setFilters(next: Parameters<typeof applyFilters>[0]) {
    invalidateReport();
    applyFilters(next);
  }

  function startReport() {
    invalidateReport();
    const controller = new AbortController();
    activeReport.current = controller;
    setRunning(true);
    return controller.signal;
  }

  async function runReport() {
    if (!reportKey) return;
    const signal = startReport();
    setError(""); setMessage("");
    try {
      const parameters = new URLSearchParams({ reportKey });
      for (const [key, value] of Object.entries(filters)) if (value) parameters.set(key, value);
      const url = "/api/modules/reports/run?" + parameters.toString();
      const report = await request<ReportResult>(url, { signal });
      if (signal.aborted) return;
      reportWorkbook.current = { url };
      ccliFilters.current = reportKey === "worship-ccli-usage" ? filters : null;
      setSelectedRows(new Set());
      setUsageSong(undefined);
      setResult(report);
    } catch (reason) { if (!signal.aborted) setError(reason instanceof Error ? reason.message : "The report could not be generated."); }
    finally { if (!signal.aborted) setRunning(false); }
  }

  function exportReportWorkbook() {
    if (!result) return;
    const source = selecting ? {
      url: "/api/modules/reports/ccli-selection",
      body: JSON.stringify({ filters: ccliFilters.current, songIds: [...selectedRows].map(index => result.songLinks?.[index]) }),
    } : reportWorkbook.current;
    void downloadWorkbook(source, result.reportKey);
  }

  function downloadCsv() {
    if (!result) return;
    const lines = [result.columns.map((column) => csvCell(column.label)).join(","), ...exportRows.map((row) => result.columns.map((column) => csvCell(row[column.key])).join(","))];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = result.reportKey + ".csv";
    link.click();
    URL.revokeObjectURL(link.href);
  }

  async function changeSchedule(item: SavedReport, days: 1 | 7 | null, notifyWhenReady?: boolean, runNow?: boolean) {
    setError("");
    setMessage("");
    try {
      await request(`/api/modules/reports/saved/${item.id}/schedule`, { method: "PUT", body: JSON.stringify({ days, notifyWhenReady, runNow }) });
      setSaved(await request<SavedReport[]>("/api/modules/reports/saved"));
      setMessage(runNow ? "Report queued for the next worker scan." : days === null ? "Report schedule stopped." : "Report scheduled. Refresh the run status to see its result.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not change the report schedule.");
    }
  }

  async function refreshRunStatus() {
    setError("");
    try { setSaved(await request<SavedReport[]>("/api/modules/reports/saved")); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not refresh report schedules."); }
  }

  async function openScheduledResult(item: SavedReport) {
    const signal = startReport();
    setError("");
    try {
      const url = `/api/modules/reports/saved/${item.id}/scheduled-result`;
      const report = await request<ReportResult>(url, { signal });
      if (signal.aborted) return;
      reportWorkbook.current = { url };
      ccliFilters.current = null;
      setSelectedRows(new Set());
      setReportKey(item.reportKey);
      applyFilters(item.filters ?? {});
      setUsageSong(undefined);
      setResult(report);
    } catch (reason) {
      if (!signal.aborted) setError(reason instanceof Error ? reason.message : "Could not open the scheduled result.");
    } finally {
      if (!signal.aborted) setRunning(false);
    }
  }

  async function saveDefinition(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!reportKey || !savedName.trim()) return;
    setError(""); setMessage("");
    try {
      await request("/api/modules/reports/saved", { method: "POST", body: JSON.stringify({ reportKey, name: savedName.trim(), filters, shareScope: shareSavedReport ? "department" : "private" }) });
      setSavedName("");
      setShareSavedReport(false);
      setMessage("Saved report definition.");
      await loadSupportingData();
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the report."); }
  }

  async function deleteDefinition(item: SavedReport) {
    if (!window.confirm("Delete this saved report definition?")) return;
    try {
      await request("/api/modules/reports/saved/" + item.id, { method: "DELETE", headers: { "x-csrf-token": csrfToken } });
      setSaved((current) => current.filter((entry) => entry.id !== item.id));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete the saved report."); }
  }

  async function setDefinitionSharing(item: SavedReport) {
    const shareScope = item.shareScope === "department" ? "private" : "department";
    try {
      await request(`/api/modules/reports/saved/${item.id}/sharing`, { method: "PUT", body: JSON.stringify({ shareScope }) });
      setSaved((current) => current.map((entry) => entry.id === item.id ? { ...entry, shareScope } : entry));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not change report sharing."); }
  }

  function definitionForDesigner(): DesignerDefinition | null {
    if (!datasetKey || !designerColumns.length) return null;
    const dataset = designerCatalog.find((item) => item.key === datasetKey);
    if (!dataset) return null;
    const definition: DesignerDefinition = { dataset: datasetKey, columns: designerColumns, filters: designerFilters.filter((filter) => filter.field && filter.value !== "").map((filter) => {
      const field = dataset.fields.find((item) => item.key === filter.field)!;
      return { field: filter.field, operator: filter.operator, value: field.type === "number" ? Number(filter.value) : filter.value };
    }), sortBy: designerSortBy || designerColumns[0]!, direction: designerDirection };
    if (designerGroupBy.length) {
      definition.groupBy = designerGroupBy.length === 1 ? designerGroupBy[0] : designerGroupBy;
      if (designerPivotBy.length) definition.pivotBy = designerPivotBy.length === 1 ? designerPivotBy[0] : designerPivotBy;
      definition.chartType = defaultDesignerChart;
      definition.aggregate = designerAggregate === "count" ? { operation: "count" } : { operation: designerAggregate, field: designerAggregateField };
    }
    return definition;
  }

  async function previewDesigner() {
    const definition = definitionForDesigner(); if (!definition) return;
    invalidateReport();
    setDesignerRunning(true); setError(""); setMessage("");
    try {
      const url = "/api/modules/reports/designer/preview";
      const body = JSON.stringify({ definition });
      const report = await request<DesignerResult>(url, { method: "POST", body });
      designerWorkbook.current = { url, body };
      setDesignerResult(report);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not run the report designer."); }
    finally { setDesignerRunning(false); }
  }

  async function saveDesigner() {
    const definition = definitionForDesigner(); if (!definition || !designerReportName.trim()) return;
    try {
      const path = selectedDesignerId ? `/api/modules/reports/designer/saved/${selectedDesignerId}` : "/api/modules/reports/designer/saved";
      await request(path, { method: selectedDesignerId ? "PUT" : "POST", body: JSON.stringify({ name: designerReportName.trim(), definition, shareScope: shareDesignerReport ? "department" : "private" }) });
      setMessage(selectedDesignerId ? "Updated report." : "Saved report."); setSavedDesigner(await request<SavedDesignerReport[]>("/api/modules/reports/designer/saved"));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not save the report."); }
  }

  async function removeDesigner(savedReport: SavedDesignerReport) {
    if (!window.confirm(`Delete personal report “${savedReport.name}”?`)) return;
    try { await request(`/api/modules/reports/designer/saved/${savedReport.id}`, { method: "DELETE", headers: { "x-csrf-token": csrfToken } }); setSavedDesigner((items) => items.filter((item) => item.id !== savedReport.id)); if (selectedDesignerId === savedReport.id) setSelectedDesignerId(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not delete the report."); }
  }

  async function setDesignerSharing(savedReport: SavedDesignerReport) {
    const shareScope = savedReport.shareScope === "department" ? "private" : "department";
    try {
      await request(`/api/modules/reports/designer/saved/${savedReport.id}/sharing`, { method: "PUT", body: JSON.stringify({ shareScope }) });
      setSavedDesigner((current) => current.map((item) => item.id === savedReport.id ? { ...item, shareScope } : item));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not change report sharing."); }
  }

  async function refreshDesignerRunStatus() {
    try { setSavedDesigner(await request<SavedDesignerReport[]>("/api/modules/reports/designer/saved")); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not refresh report schedules."); }
  }

  async function changeDesignerSchedule(item: SavedDesignerReport, days: 1 | 7 | null, notifyWhenReady?: boolean, runNow?: boolean) {
    setError("");
    try {
      await request(`/api/modules/reports/designer/saved/${item.id}/schedule`, { method: "PUT", body: JSON.stringify({ days, notifyWhenReady, runNow }) });
      await refreshDesignerRunStatus();
      setMessage(runNow ? "Report queued for the next worker scan." : days === null ? "Report schedule stopped." : "Report scheduled. Refresh the run status to see its result.");
    } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not change the report schedule."); }
  }

  async function openScheduledDesignerResult(item: SavedDesignerReport) {
    setError("");
    try {
      const url = `/api/modules/reports/designer/saved/${item.id}/scheduled-result`;
      const report = await request<DesignerResult>(url);
      designerWorkbook.current = { url };
      setDesignerResult(report);
    }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Could not open the scheduled result."); }
  }

  function loadDesigner(savedReport: SavedDesignerReport) {
    const definition = savedReport.definition;
    datasetKeyRef.current = definition.dataset; setDatasetKey(definition.dataset); setDesignerColumns(definition.columns); setDesignerFilters(definition.filters.map((filter) => ({ ...filter, value: String(filter.value) })));
    setDesignerSortBy(definition.sortBy); setDesignerDirection(definition.direction); setDesignerGroupBy(designerAxisKeys(definition.groupBy));
    setDesignerPivotBy(designerAxisKeys(definition.pivotBy));
    setDefaultDesignerChart(definition.chartType ?? "table");
    setDesignerAggregate(definition.aggregate?.operation ?? "count"); setDesignerAggregateField(definition.aggregate?.field ?? ""); setDesignerReportName(savedReport.name); setShareDesignerReport(savedReport.shareScope === "department"); setSelectedDesignerId(savedReport.canEdit ? savedReport.id : ""); setDesignerResult(null);
  }

  function downloadDesignerCsv() {
    if (!designerResult) return;
    const lines = [designerResult.columns.map((column) => csvCell(column.label)).join(","), ...designerResult.rows.map((row) => designerResult.columns.map((column) => csvCell(row[column.key])).join(","))];
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a"); link.href = URL.createObjectURL(blob); link.download = `ad-hoc-${designerResult.dataset}.csv`; link.click(); URL.revokeObjectURL(link.href);
  }

  const selected = definitions.find((item) => item.key === reportKey);
  const activeDataset = designerCatalog.find((item) => item.key === datasetKey);
  const setFilter = (key: keyof Filters, value: string) => setFilters((current) => ({ ...current, [key]: value || undefined }));

  return <main className="reports-module">
    <header className="page-heading"><div><div className="eyebrow">REPORTING</div><h1>Reports</h1><p className="page-subtitle">Run permission-checked reports and export the visible results.</p></div></header>
    {error && <p className="reports-message reports-error" role="alert">{error}</p>}
    {message && <p className="reports-message reports-success" role="status">{message}</p>}
    <div className="reports-mode-tabs" role="tablist" aria-label="Report modes"><button type="button" role="tab" aria-selected={section === "catalog"} onClick={() => setSection("catalog")}>Report catalog</button><button type="button" role="tab" aria-selected={section === "designer"} onClick={() => setSection("designer")}>Ad hoc designer</button></div>
    {loading ? <p className="reports-empty">Loading reports…</p> : section === "designer" ? <>
      {!designerCatalog.length ? <p className="reports-empty">No datasets are available for your permissions.</p> : <div className="reports-layout reports-designer-layout">
        <section className="reports-panel reports-designer-panel">
          <h2>Build a report</h2>
          <label>Dataset<select value={datasetKey} onChange={(event) => { const next = designerCatalog.find((item) => item.key === event.target.value); datasetKeyRef.current = next?.key ?? ""; setDatasetKey(next?.key ?? ""); setDesignerColumns(next?.fields.slice(0, 6).map((field) => field.key) ?? []); setDesignerFilters([]); setDesignerSortBy(next?.fields[0]?.key ?? ""); setDesignerGroupBy([]); setDesignerPivotBy([]); setDefaultDesignerChart("table"); setDesignerAggregate("count"); setDesignerAggregateField(""); setDesignerResult(null); setSelectedDesignerId(""); setDesignerReportName(""); }}><option value="">Choose a dataset</option>{designerCatalog.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></label>
          {activeDataset && <><p className="reports-description">{activeDataset.description} Results use a fixed field catalog, location-scoped queries, and bounded previews.</p>
            <fieldset className="reports-field-choices"><legend>Columns (choose up to 12)</legend>{activeDataset.fields.map((field) => <label key={field.key}><input type="checkbox" checked={designerColumns.includes(field.key)} onChange={(event) => setDesignerColumns((current) => event.target.checked ? current.length < 12 ? [...current, field.key] : current : current.filter((key) => key !== field.key))} />{field.label}</label>)}</fieldset>
            <div className="reports-designer-subhead"><h3>Filters</h3><button type="button" className="button button-secondary" disabled={designerFilters.length >= 8} onClick={() => setDesignerFilters((current) => [...current, { field: activeDataset.fields[0]?.key ?? "", operator: "equals", value: "" }])}>Add filter</button></div>
            {designerFilters.map((filter, index) => { const filterField = activeDataset.fields.find((field) => field.key === filter.field) ?? activeDataset.fields[0]; return <div className="reports-designer-filter" key={index}><select aria-label={`Filter field ${index + 1}`} value={filter.field} onChange={(event) => setDesignerFilters((current) => current.map((item, row) => row === index ? { ...item, field: event.target.value, operator: activeDataset.fields.find(field=>field.key===event.target.value)?.type==="multiselect"?"includes":"equals", value: "" } : item))}>{activeDataset.fields.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select><select aria-label={`Filter operation ${index + 1}`} value={filter.operator} onChange={(event) => setDesignerFilters((current) => current.map((item, row) => row === index ? { ...item, operator: event.target.value as DesignerFilter["operator"] } : item))}>{filterField?.type==="multiselect"?<option value="includes">includes option</option>:<option value="equals">is</option>}{filterField?.type === "text" && <option value="contains">contains</option>}{filterField?.type !== "text" && filterField?.type !== "multiselect" && <><option value="gt">greater than</option><option value="gte">at least</option><option value="lt">less than</option><option value="lte">at most</option></>}</select>{filterField?.type==="multiselect"?<select aria-label={`Filter value ${index+1}`} value={filter.value} onChange={event=>setDesignerFilters(current=>current.map((item,row)=>row===index?{...item,value:event.target.value}:item))}><option value="">Choose an option</option>{filterField.options?.map(option=><option key={option}>{option}</option>)}</select>:<input aria-label={`Filter value ${index + 1}`} type={filterField?.type === "datetime" ? "datetime-local" : filterField?.type === "date" ? "date" : filterField?.type === "number" ? "number" : "text"} title={filterField?.type === "datetime" ? department.timeZone : undefined} step={filterField?.type === "datetime" ? 1 : filterField?.type === "number" ? (filterField.fractional || filterField.key.startsWith("custom_") ? "any" : 1) : undefined} value={filter.value} onChange={(event) => setDesignerFilters((current) => current.map((item, row) => row === index ? { ...item, value: event.target.value } : item))} />}<button type="button" className="reports-filter-remove" aria-label={`Remove filter ${index + 1}`} onClick={() => setDesignerFilters((current) => current.filter((_, row) => row !== index))}>×</button></div>; })}
            <div className="reports-date-filters"><label>Sort by<select value={designerSortBy} onChange={(event) => setDesignerSortBy(event.target.value)}>{activeDataset.fields.map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></label><label>Order<select value={designerDirection} onChange={(event) => setDesignerDirection(event.target.value as "asc" | "desc")}><option value="asc">Ascending</option><option value="desc">Descending</option></select></label></div>
            <ReportAxisFields axis="row" keys={designerGroupBy} fields={activeDataset.fields} blockedKeys={designerPivotBy} onChange={(keys) => {
              setDesignerGroupBy(keys);
              if (!keys.length) setDesignerPivotBy([]);
              if (!designerAggregateField) setDesignerAggregateField(activeDataset.fields.find((field) => field.type === "number")?.key ?? "");
            }} />
            {designerGroupBy.length > 0 && <ReportAxisFields axis="column" keys={designerPivotBy} fields={activeDataset.fields} blockedKeys={designerGroupBy} onChange={setDesignerPivotBy} />}
            {designerGroupBy.length > 0 && <div className="reports-date-filters"><label>Aggregate<select value={designerAggregate} onChange={(event) => setDesignerAggregate(event.target.value as "count" | "sum" | "average")}><option value="count">Count rows</option><option value="sum" disabled={!activeDataset.fields.some((field) => field.type === "number")}>Sum</option><option value="average" disabled={!activeDataset.fields.some((field) => field.type === "number")}>Average</option></select></label>{designerAggregate !== "count" && <label>Numeric field<select value={designerAggregateField} onChange={(event) => setDesignerAggregateField(event.target.value)}>{activeDataset.fields.filter((field) => field.type === "number").map((field) => <option key={field.key} value={field.key}>{field.label}</option>)}</select></label>}</div>}
            {designerGroupBy.length > 0 && <label>Default result view<select value={defaultDesignerChart} onChange={(event) => setDefaultDesignerChart(event.target.value as ReportChartType)}><ChartTypeOptions /></select></label>}
            <div className="reports-designer-actions"><button className="button button-primary" type="button" onClick={() => void previewDesigner()} disabled={designerRunning || designerColumns.length === 0}><Play size={16} />{designerRunning ? "Running…" : "Preview report"}</button><input aria-label="Report name" maxLength={120} value={designerReportName} onChange={(event) => setDesignerReportName(event.target.value)} placeholder="Name this report" /><label className="reports-share-option"><input type="checkbox" checked={shareDesignerReport} onChange={(event) => setShareDesignerReport(event.target.checked)} />Share with users authorized for this dataset</label><button className="button button-secondary" type="button" onClick={() => void saveDesigner()} disabled={!designerReportName.trim() || !designerColumns.length}><Save size={15} />{selectedDesignerId ? "Update" : "Save"}</button>{selectedDesignerId && <button className="button button-secondary" type="button" onClick={() => { setSelectedDesignerId(""); setDesignerReportName(""); }}>Save as new</button>}</div>
          </>}
        </section>
        <aside className="reports-panel reports-saved"><h2>Saved designs</h2>{savedDesigner.length ? <ul>{savedDesigner.map((item) => <li key={item.id}><button type="button" className="reports-saved-open" onClick={() => loadDesigner(item)}>{item.name}<small>{designerCatalog.find((dataset) => dataset.key === item.definition.dataset)?.title ?? item.definition.dataset} · {item.shareScope === "department" ? "Shared with dataset-authorized users" : "Private"}</small></button>{item.canEdit && <button className="reports-sharing-button" type="button" aria-label={item.shareScope === "department" ? `Make ${item.name} private` : `Share ${item.name}`} onClick={() => void setDesignerSharing(item)}>{item.shareScope === "department" ? "Make private" : "Share"}</button>}{item.canEdit && <button className="reports-delete" type="button" aria-label={`Delete ${item.name}`} onClick={() => void removeDesigner(item)}><Trash2 size={15} /></button>}</li>)}</ul> : <p className="reports-description">Saved designs are private to your account unless you choose to share them.</p>}<ScheduleList items={savedDesigner.filter((item) => item.canEdit && (canManageReports || item.scheduleDays || item.runHistory?.length))} canManage={canManageReports} onRefresh={refreshDesignerRunStatus} onChange={changeDesignerSchedule} onOpen={openScheduledDesignerResult} /></aside>
      </div>}
      {designerResult && <section className="reports-results"><div className="reports-results-heading"><div><h2>{designerResult.title}</h2><p>{designerResult.totalRows} rows · previewing {designerResult.rows.length} · generated {new Date(designerResult.generatedAt).toLocaleString()}{designerResult.capped ? " · dataset capped at 5,000 source rows" : ""}</p></div><div className="reports-export-actions"><button className="button button-secondary" type="button" onClick={downloadDesignerCsv}><Download size={16} />Export preview CSV</button><button className="button button-secondary" type="button" disabled={exportingWorkbook} onClick={() => void downloadWorkbook(designerWorkbook.current, "ad-hoc-" + designerResult.dataset)}>Export XLSX</button><button className="button button-secondary" type="button" onClick={() => downloadPrintableReport(designerResult)}>Print-ready HTML</button></div></div>{designerResult.chartType && designerResult.rows.length > 0 && <DesignerChart key={designerResult.generatedAt} report={designerResult} defaultType={designerResult.chartType} />}{designerResult.rows.length ? <div className="reports-table-wrap"><table><thead><tr>{designerResult.columns.map((column) => <th scope="col" key={column.key}>{column.label}</th>)}</tr></thead><tbody>{designerResult.rows.map((row, index) => <tr key={index}>{designerResult.columns.map((column, columnIndex) => { const value = row[column.key] === null || row[column.key] === undefined ? "—" : String(row[column.key]); return designerResult.chartType && (designerResult.chartCategoryKeys?.includes(column.key) ?? columnIndex === 0) ? <th key={column.key} scope="row">{value || "(Blank)"}</th> : <td key={column.key}>{value}</td>; })}</tr>)}</tbody></table></div> : <p className="reports-empty">No rows match this report.</p>}</section>}
    </> : definitions.length === 0 ? <p className="reports-empty">No reports are available for your permissions. Ask an administrator for Reports access and the relevant People, Groups, Events or Finance permissions.</p> : <div className="reports-layout">
      <section className="reports-panel">
        <h2>Choose a report</h2>
        <label>Report<select value={reportKey} onChange={(event) => { setReportKey(event.target.value as ReportKey); setFilter("includeUnusedSongs", ""); setFilter("songSearch", ""); setFilter("missingCcli", ""); setFilter("songCategoryId", ""); setFilter("songCalendarId", ""); setFilter("milestones", ""); setFilter("dutyRole", ""); setFilter("dutyCategory", ""); setFilter("dutyPerson", ""); setFilter("dutyState", ""); setFilter("planSong", ""); }}><option value="">Select a report</option>{definitions.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}</select></label>
        {selected && <p className="reports-description">{selected.description}</p>}
        {reportKey === "worship-ccli-usage" && <>
          {categoryError && <p role="alert">{{ en: "Could not load song categories.", de: "Liedkategorien konnten nicht geladen werden.", fr: "Impossible de charger les catégories de chants.", it: "Impossibile caricare le categorie dei brani." }[getActiveLanguage()]}</p>}
          {(songCategories.length > 0 || filters.songCategoryId) && <label>
            {{ en: "Song category", de: "Liedkategorie", fr: "Catégorie de chant", it: "Categoria del brano" }[getActiveLanguage()]}
            <select value={filters.songCategoryId ?? ""} onChange={event => setFilter("songCategoryId", event.currentTarget.value)}>
              <option value="">{{ en: "All categories", de: "Alle Kategorien", fr: "Toutes les catégories", it: "Tutte le categorie" }[getActiveLanguage()]}</option>
              {filters.songCategoryId && !songCategories.some(item => item.id === filters.songCategoryId) &&
                <option disabled value={filters.songCategoryId}>{{ en: "Unavailable", de: "Nicht verfügbar", fr: "Indisponible", it: "Non disponibile" }[getActiveLanguage()]}</option>}
              {songCategories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          {(songCalendars.length > 0 || filters.songCalendarId) && <label>
            {{ en: "Community calendar", de: "Gemeindekalender", fr: "Calendrier communautaire", it: "Calendario comunitario" }[getActiveLanguage()]}
            <select value={filters.songCalendarId ?? ""} disabled={running} onChange={event => {
              setFilter("songCalendarId", event.currentTarget.value);
            }}>
              <option value="">{{ en: "All events", de: "Alle Anlässe", fr: "Tous les événements", it: "Tutti gli eventi" }[getActiveLanguage()]}</option>
              {filters.songCalendarId && !songCalendars.some(item => item.id === filters.songCalendarId) &&
                <option disabled value={filters.songCalendarId}>—</option>}
              {songCalendars.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>}
          {calendarError && <p role="status">Community calendars could not be loaded.</p>}
          <label>{{ en: "Song, author or CCLI number", de: "Lied, Autor oder CCLI-Nummer",
            fr: "Chant, auteur ou numéro CCLI", it: "Brano, autore o numero CCLI" }[getActiveLanguage()]}
            <input type="search" disabled={running} maxLength={120} value={filters.songSearch ?? ""}
              onChange={event => { setFilter("songSearch", event.currentTarget.value); }} />
          </label>
          <label><input type="checkbox" disabled={running} checked={filters.missingCcli === "yes"}
            onChange={event => { setFilter("missingCcli", event.currentTarget.checked ? "yes" : ""); }} />
            {{ en: "Only songs missing a CCLI number", de: "Nur Lieder ohne CCLI-Nummer",
              fr: "Chants sans numéro CCLI uniquement", it: "Solo brani senza numero CCLI" }[getActiveLanguage()]}
          </label>
        </>}
        {reportKey === "worship-ccli-usage" && <label>
          <input type="checkbox" disabled={running} checked={filters.includeUnusedSongs === "yes"} onChange={event => {
            setFilter("includeUnusedSongs", event.currentTarget.checked ? "yes" : "");
          }} />
          {{ en: "Include active songs with no use in this period", de: "Aktive Lieder ohne Verwendung in diesem Zeitraum einschließen",
            fr: "Inclure les chants actifs non utilisés sur cette période", it: "Includi i brani attivi non utilizzati in questo periodo" }[getActiveLanguage()]}
        </label>}
        {(reportKey === "worship-ccli-usage" || reportKey === "worship-song-usage") && <div className="form-actions">
          {songReportMonths(department.timeZone, getActiveLanguage()).map(({ label, from, to }) =>
            <button key={from} type="button" className="button button-secondary" disabled={running}
              aria-pressed={filters.from === from && filters.to === to}
              onClick={() => {
                setFilters(current => ({ ...current, from, to }));
              }}>{label}</button>)}
        </div>}
        {["people-directory", "people-consent-history", "people-status-changes", "people-first-contact-trend", "people-membership-growth", "group-growth", "group-type-development", "group-meeting-attendance", "group-attendance-by-role", "group-meeting-feedback", "group-lifecycle", "event-attendance", "event-recorded-facts-monthly", "event-staffing", "event-absence-conflicts", "event-service-plan", "event-registration-summary", "event-registration-details", "check-in-trend", "visitor-follow-up", "worship-song-usage", "worship-ccli-usage", "resource-bookings", "resource-utilization", "finance-account-summary", "finance-donor-giving"].includes(reportKey) && <div className="reports-date-filters"><label>From<input required={reportKey === "event-absence-conflicts" || reportKey === "group-growth" || reportKey === "people-membership-growth"} type="date" value={filters.from ?? ""} onChange={(event) => setFilter("from", event.target.value)} /></label><label>To<input required={reportKey === "event-absence-conflicts" || reportKey === "group-growth" || reportKey === "people-membership-growth"} type="date" value={filters.to ?? ""} onChange={(event) => setFilter("to", event.target.value)} /></label></div>}
        {reportKey === "people-membership-growth" && <p className="reports-description">
          Counts use the site's time zone and stop at the last selected day of each month. Unknown includes active profiles whose historical status has no consistent audit evidence.
        </p>}
        {reportKey === "upcoming-anniversaries" && <label>Wedding anniversaries
          <select value={filters.milestones ?? ""} onChange={event => { setFilter("milestones", event.target.value); }}>
            <option value="">All anniversaries</option>
            <option value="5">Every five years only</option>
          </select>
        </label>}
        {reportKey === "worship-song-usage" && <div className="reports-date-filters">
          <label>Break down by
            <select value={filters.songBreakdown ?? ""} onChange={event => setFilter("songBreakdown", event.target.value)}>
              <option value="">Overall</option><option value="calendar">Community calendar and campus</option>
            </select>
          </label>
        </div>}
        {reportKey === "people-first-contact-trend" && <small>Choose a start and end date, up to 731 calendar days.</small>}
        {reportKey === "group-attendance-by-role" && <small>Choose a start and end date, up to 731 calendar days. Roles appear as Unknown when the records cannot establish a stable role for the meeting date.</small>}
        {reportKey === "event-recorded-facts-monthly" && <small>Choose a start and end date, up to 731 calendar days. Collection totals are shown separately for each currency.</small>}
        {reportKey === "group-type-development" && <>
          <label>Historical group type<select value={filters.groupType ?? ""} onChange={(event) => setFilter("groupType", event.target.value)}>
            <option value="">All group types</option><option value="unknown">Unknown</option><option value="untyped">No type assigned</option>
            {filters.groupType?.startsWith("name:") && !historicalGroupTypes.includes(filters.groupType.slice(5))
              && <option value={filters.groupType}>{filters.groupType.slice(5)}</option>}
            {historicalGroupTypes.map(type => <option key={type} value={`name:${type}`}>{type}</option>)}
          </select></label>
          <small>Choose a start and end date, up to 731 calendar days. Unknown means the group type could not be established at the time of the change.</small>
        </>}
        {(reportKey === "group-growth" || reportKey === "group-type-development") && <>
          <label>Group by<select value={filters.period ?? "month"} onChange={(event) => setFilter("period", event.target.value)}>
            <option value="month">Month</option><option value="week">Week starting Monday</option>
          </select></label>
          <p>Based on audited changes for existing groups. Reversed changes within a period cancel out. The first and last periods can be partial.</p>
        </>}
        {(reportKey === "event-absence-conflicts" || reportKey === "event-staffing" || reportKey === "event-service-plan") && <div className="reports-filters">
          {reportKey === "event-service-plan" && <label>Song review<select value={filters.planSong ?? ""}
            onChange={event => setFilter("planSong", event.currentTarget.value)}>
            <option value="">All plan items</option>
            <option value="songs">All linked songs</option>
            <option value="incomplete">Missing details or unavailable arrangement</option>
            <option value="unavailable">Unavailable arrangement</option>
            <option value="key">Missing key</option>
            <option value="tempo">Missing BPM</option>
            <option value="meter">Missing time signature</option>
            <option value="ready">Complete metadata</option>
          </select></label>}
          {reportKey === "event-service-plan" && <label>Role coverage<select value={filters.dutyState ?? ""}
            onChange={event => {
              const dutyState = event.currentTarget.value || undefined;
              setFilters(current => ({ ...current, dutyState, dutyPerson: dutyState ? undefined : current.dutyPerson }));
            }}>
            <option value="">All plan items</option>
            <option value="cover">Roles needing cover</option>
          </select></label>}
          {reportKey !== "event-service-plan" && <label>Duty status<select value={filters.dutyState ?? ""}
            onChange={event => { setFilter("dutyState", event.target.value); }}>
            <option value="">{reportKey === "event-staffing" ? "All duties including cancelled events" : "All conflicting duties"}</option>
            {reportKey === "event-staffing" && <option value="cover">Needs cover (unfilled or declined)</option>}
            {reportKey === "event-staffing" && <option value="unfilled">Unfilled</option>}
            <option value="requested">Awaiting response</option>
            <option value="confirmed">Confirmed</option>
            {reportKey === "event-staffing" && <option value="declined">Declined</option>}
            <option value="assigned">Assigned without a request</option>
            {reportKey === "event-staffing" && <option value="unresolved">ChurchTools assignments with missing names</option>}
            {reportKey === "event-staffing" && <option value="cancelled">Cancelled events only</option>}
          </select></label>}
          <label>Role<input type="search" maxLength={160} placeholder="Exact role" value={filters.dutyRole ?? ""}
            onChange={event => setFilter("dutyRole", event.target.value)} /></label>
          <label>Role category<input type="search" maxLength={80} placeholder="Exact category" value={filters.dutyCategory ?? ""}
            onChange={event => { setFilter("dutyCategory", event.target.value); }} /></label>
          <label>Assigned person<input disabled={reportKey === "event-service-plan" && filters.dutyState === "cover"} type="search" maxLength={80} placeholder="Name contains" value={filters.dutyPerson ?? ""}
            onChange={event => { setFilter("dutyPerson", event.target.value); }} /></label>
        </div>}
        {reportKey === "people-directory" && <label>Person status<select value={filters.status ?? ""} onChange={(event) => setFilter("status", event.target.value)}><option value="">All statuses</option><option value="member">Member</option><option value="visitor">Visitor</option></select></label>}
        {["group-roster", "group-leaders", "group-hierarchy", "group-growth", "group-meeting-attendance", "group-attendance-by-role", "group-meeting-feedback"].includes(reportKey) && <label>Group{reportKey === "group-roster" ? " (required)" : " (optional)"}<select required={reportKey === "group-roster"} value={filters.groupId ?? ""} onChange={(event) => setFilter("groupId", event.target.value)}><option value="">{reportKey === "group-roster" ? "Choose a group" : "All groups"}</option>{groups.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}</select></label>}
        {reportKey === "visitor-follow-up" && <label>Follow-up state<select value={filters.followUpStatus ?? ""} onChange={(event) => setFilter("followUpStatus", event.target.value)}><option value="">All states</option><option value="needed">Needed</option><option value="done">Done</option><option value="not_needed">Not needed</option></select></label>}
        {reportKey === "finance-budget-vs-actual" && <label>Accounting year (optional)<input type="number" min={1900} max={2200} value={filters.accountingYear ?? ""} onChange={(event) => setFilter("accountingYear", event.target.value)} placeholder="All years" /></label>}
        <button className="button button-primary" type="button" onClick={() => void runReport()} disabled={running || !reportKey || (reportKey === "event-absence-conflicts" && (!filters.from || !filters.to || filters.to < filters.from || Date.parse(`${filters.to}T00:00:00Z`) - Date.parse(`${filters.from}T00:00:00Z`) > 366 * 86_400_000))}><Play size={16} />{running ? "Running…" : "Run report"}</button>
        {canManageReports && reportKey && <form className="reports-save-form" onSubmit={(event) => void saveDefinition(event)}><label>Save this definition<input maxLength={120} value={savedName} onChange={(event) => setSavedName(event.target.value)} placeholder="e.g. Monthly visitor follow-up" /></label><label className="reports-share-option"><input type="checkbox" checked={shareSavedReport} onChange={(event) => setShareSavedReport(event.target.checked)} />Share with users authorized for this report</label><button className="button button-secondary" type="submit" disabled={!savedName.trim()}><Save size={15} />Save</button></form>}
      </section>
      <aside className="reports-panel reports-saved"><h2>Saved reports</h2>{saved.length ? <ul>{saved.map((item) => <li key={item.id}><button type="button" className="reports-saved-open" onClick={() => { setReportKey(item.reportKey); setFilters(item.filters ?? {}); }}>{item.name}<small>{definitions.find((definition) => definition.key === item.reportKey)?.title} · {item.shareScope === "department" ? "Shared with report-authorized users" : "Private"}</small></button>{item.canEdit && <button className="reports-sharing-button" type="button" aria-label={item.shareScope === "department" ? `Make ${item.name} private` : `Share ${item.name}`} onClick={() => void setDefinitionSharing(item)}>{item.shareScope === "department" ? "Make private" : "Share"}</button>}{item.canEdit && <button className="reports-delete" type="button" aria-label={`Delete ${item.name}`} onClick={() => void deleteDefinition(item)}><Trash2 size={15} /></button>}</li>)}</ul> : <p className="reports-description">Saved report definitions will appear here.</p>}<ScheduleList items={saved.filter((item) => item.scheduleDays !== undefined && (canManageReports || item.scheduleDays || item.runHistory?.length))} canManage={canManageReports} onRefresh={refreshRunStatus} onChange={changeSchedule} onOpen={openScheduledResult} /></aside>
    </div>}
    {result && <section className="reports-results"><div className="reports-results-heading"><div><h2>{result.title}</h2><p>{result.rows.length} rows · generated {new Date(result.generatedAt).toLocaleString()}</p></div><div className="reports-export-actions"><button className="button button-secondary" type="button" onClick={downloadCsv}><Download size={16} />Export CSV</button><button className="button button-secondary" type="button" disabled={exportingWorkbook} onClick={exportReportWorkbook}>Export XLSX</button><button className="button button-secondary" type="button" onClick={() => downloadPrintableReport({ ...result, rows: exportRows })}>Print-ready HTML</button></div></div>
      {canSelectSongs && <div className="reports-export-actions">
        <span role="status">{selectedLabel} · {exportRows.length} / {result.rows.length}</span>
        {selecting && <button type="button" className="button button-quiet" onClick={() => setSelectedRows(new Set())}>{clearSelection}</button>}
      </div>}
      {result.rows.length ? <div className="reports-table-wrap"><table><thead><tr>
        {canSelectSongs && <th scope="col"><input type="checkbox" aria-label={selectAll}
          checked={selectedRows.size === result.rows.length}
          ref={node => { if (node) node.indeterminate = selectedRows.size > 0 && selectedRows.size < result.rows.length; }}
          onChange={event => setSelectedRows(new Set(event.target.checked ? result.rows.keys() : []))} /> #</th>}
        {result.columns.map((column) => <th key={column.key}>{column.label}</th>)}</tr></thead><tbody>{result.rows.map((row, index) => {
        const eventId = result.eventLinks?.[index];
        const cueId = result.cueLinks?.[index];
        const roleTarget = (result.reportKey === "event-staffing" || result.reportKey === "event-absence-conflicts")
          && !row.cancelled && typeof row.roleNumber === "number" && row.roleNumber > 0 && typeof row.role === "string"
          && typeof row.eventDate === "string" && typeof row.response === "string" ? {
            roleNumber: row.roleNumber, role: row.role, category: String(row.category ?? "").trim(),
            assignmentLabel: String(row.person ?? "").trim() || null,
            report: { date: row.eventDate, response: row.response }
          } : undefined;
        const songId = result.songLinks?.[index];
        const arrangement = result.arrangementLinks?.[index];
        return <Fragment key={index}><tr>
          {canSelectSongs && <td><label><input type="checkbox" checked={selectedRows.has(index)}
            aria-label={`${index + 1} · ${row.songTitle}`} onChange={event => {
              const next = new Set(selectedRows);
              if (event.target.checked) next.add(index);
              else next.delete(index);
              setSelectedRows(next);
            }} /> {index + 1}</label></td>}
          {result.columns.map(column => <td key={column.key}>
          {(column.key === "events" || column.key === "reviewedEvents") && canSelectSongs && songId && Number(row[column.key]) > 0
            ? <button type="button" className="button button-quiet" aria-expanded={usageSong?.id === songId && usageSong.column === column.key}
                aria-label={[row.songTitle, column.label, row[column.key]].join(" · ")}
                onClick={() => setUsageSong(usageSong?.id === songId && usageSong.column === column.key ? undefined : { id: songId, column: column.key })}>{row[column.key]}</button>
            : column.key === "itemTitle" && eventId && cueId && onOpenRunSheetItem
            ? <button type="button" className="button button-quiet" data-no-translate
                aria-label={[row.eventTitle, row.eventDate, row.startTime, row.itemTitle].filter(Boolean).join(" · ")}
                onClick={() => onOpenRunSheetItem(eventId, cueId)}>{row.itemTitle}</button>
            : column.key === "role" && eventId && roleTarget && onOpenEventRole
            ? <button type="button" className="button button-quiet" data-no-translate
                aria-label={[row.eventTitle, row.eventDate, roleTarget.category, roleTarget.role, "#" + roleTarget.roleNumber].filter(Boolean).join(" · ")}
                onClick={() => onOpenEventRole(eventId, roleTarget)}>{roleTarget.role}</button>
            : column.key === "eventTitle" && eventId && onNavigateEntity
            ? <button type="button" className="button button-quiet" data-no-translate
                aria-label={[row.eventTitle, row.eventDate, row.time, row.room].filter(Boolean).join(" · ")}
                onClick={() => onNavigateEntity("event", eventId)}>{row.eventTitle}</button>
            : column.key === "songTitle" && songId && row.songTitle && onNavigateEntity
              ? <button type="button" className="button button-quiet" data-no-translate
                  aria-label={[row.songTitle, row.arrangement, row.eventDate, row.calendar].filter(Boolean).join(" · ")}
                  onClick={() => arrangement && onOpenSongArrangement ? onOpenSongArrangement(songId, arrangement.id) : onNavigateEntity("song", songId)}>{row.songTitle}</button>
              : row[column.key] == null ? "—" : String(row[column.key])}
        </td>)}</tr>
        {canSelectSongs && songId && usageSong?.id === songId && ccliFilters.current && <tr>
          <td colSpan={result.columns.length + 1}>
            <CcliEventList key={usageSong.column} reviewedOnly={usageSong.column === "reviewedEvents"} songId={songId} filters={ccliFilters.current} request={request} onNavigateEntity={onNavigateEntity} />
          </td>
        </tr>}
        </Fragment>;
      })}</tbody></table></div> : <p className="reports-empty">No rows match these filters.</p>}</section>}
  </main>;
}


function ScheduleList<T extends ScheduleFields & { id: string; name: string }>({ items, canManage, onRefresh, onChange, onOpen }: {
  items: T[];
  canManage: boolean;
  onRefresh: () => Promise<void>;
  onChange: (item: T, days: 1 | 7 | null, notifyWhenReady?: boolean, runNow?: boolean) => Promise<void>;
  onOpen: (item: T) => Promise<void>;
}) {
  return <>{items.length > 0 && <section className="reports-schedules">
        <h3>Report schedules</h3>
        <button className="button button-secondary" type="button" onClick={() => void onRefresh()}>Refresh run status</button>
        {items.map((item) => <div key={item.id}>
          <strong>{item.name}</strong>
          {canManage && <label>Repeat<select value={item.scheduleDays ?? ""} onChange={(event) => {
            const days = event.target.value;
            void onChange(item, days === "1" ? 1 : days === "7" ? 7 : null);
          }}>
            <option value="">Off</option><option value="1">Every 24 hours</option><option value="7">Every 7 days</option>
          </select></label>}
          {canManage && item.scheduleDays && <label><input type="checkbox" checked={item.notifyWhenReady ?? false} onChange={(event) => {
            void onChange(item, item.scheduleDays ?? null, event.target.checked);
          }} /> Notify me in the inbox when a result is ready</label>}
          {canManage && (item.scheduleDays === 1 || item.scheduleDays === 7) && <button className="button button-secondary" type="button" onClick={() => void onChange(item, item.scheduleDays ?? null, undefined, true)}>Queue run now</button>}
          {item.nextRunAt && <small>Next run {new Date(item.nextRunAt).toLocaleString()}</small>}
          {item.lastRunAt && <small>Last attempt {new Date(item.lastRunAt).toLocaleString()} · {item.lastRunStatus ? scheduleStatusLabels[item.lastRunStatus] : "Unknown"}</small>}
          {!!item.runHistory?.length && <details><summary>Run history</summary><ol>{item.runHistory.map((run, index) => <li key={`${run.ranAt}:${index}`}><time dateTime={run.ranAt}>{new Date(run.ranAt).toLocaleString()}</time> · {scheduleStatusLabels[run.status] ?? "Unknown"}</li>)}</ol></details>}
          {item.lastRunStatus === "ready" && <button className="button button-secondary" type="button" onClick={() => void onOpen(item)}>Open scheduled result</button>}
        </div>)}
      </section>}</>;
}
