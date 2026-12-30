import { OmittedEventEnds, type OmittedEventEnd } from "./OmittedEventEnds";
import { MarkedStaffingRefresh } from "./MarkedStaffingRefresh";
import { EventStaffingRefresh } from "./EventStaffingRefresh";
import { staffingListLabels, StaffingReviewEvents, ReviewServiceLink, type ReviewService, type ReviewEvent } from "./StaffingReviewEvents";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Check, CircleAlert, Database, RefreshCw, Trash2 } from "lucide-react";
import { formatUserDate } from "../../date-format";
import { personStatusLabels, type PersonStatuses, type StatusTarget } from "./person-status-labels";
import { personLocationLabels } from "./person-location-labels";
import { getActiveLanguage } from "../../i18n";
import { translateModuleMessage } from "../translations";
import { BookingHistory } from "./BookingHistory";
import { CalendarSeriesImport } from "./CalendarSeriesImport";
import { ArrangementMediaReview } from "./ArrangementMediaReview";
import { RecordedEventFactsImport } from "./RecordedEventFactsImport";
import { ServiceTemplateImport } from "./ServiceTemplateImport";
import { mixedRosterNotice, staffingReviewReasons } from "./staffing-review";
import { EventStaffingRoleMappings } from "./EventStaffingRoleMappings";
import { VolunteerResponseImport } from "./VolunteerResponseImport";
import { VolunteerAbsencePreview } from "./VolunteerAbsencePreview";
import { MembershipHistoryReview } from "./MembershipHistoryReview";
import { PersonClassificationReview } from "./PersonClassificationReview";
import { GroupStructureReview } from "./GroupStructureReview";
import { WikiCopyReview } from "./WikiCopyReview";
import { MembershipDetails } from "./MembershipDetails";
import { FinancePreview } from "./FinancePreview";
import "../sync/federation.css";

type SyncStatus = {
  configured: boolean;
  instanceUrl?: string;
  enabled: boolean;
  syncIntervalMinutes: number;
  lastSyncAt?: string | null;
  staffing?: StaffingSyncSummary | null;
  lastSyncError?: string | null;
  peopleCount: number;
  groupCount: number;
  serviceCount: number;
  resourceCount: number;
  migration?: { includePersonStatuses?: boolean; includePersonLocations?: boolean; page: number; total: number; created: number; updated: number; skipped: number; failed?: number; failedRecords?: Array<{ area: string; sourceId: string }>; complete: boolean; previewAt: string; startDate: string; endDate: string } | null;
};
const emptyRosterWarnings = {
  en: "Events skipped after two attempts because ChurchTools omitted the roster or returned an empty roster despite listed assignments. Check event permissions and sync again.",
  de: "Termine nach zwei Versuchen übersprungen. Der Dienstplan fehlte oder war trotz aufgeführter Dienste leer. Bitte Terminrechte prüfen und erneut synchronisieren.",
  fr: "Événements ignorés après deux tentatives. Le planning était absent ou vide malgré les affectations indiquées. Vérifiez les droits et relancez la synchronisation.",
  it: "Eventi saltati dopo due tentativi. Il piano dei turni mancava o era vuoto nonostante gli incarichi in elenco. Controlla le autorizzazioni e sincronizza di nuovo.",
};
type AddedRosterEvent = ReviewService & { roles: string[]; roleDetails?: { name: string; category: string }[] };
type StaffingSyncSummary = { movedEvents?: ReviewService[]; missingServiceEvents?: ReviewService[]; missingServiceCount?: number; appendedEvents?: AddedRosterEvent[]; emptyRosterEvents?: ReviewService[]; emptyRosterConflicts?: number; positions: number; eventsWithPositions: number; eventsChecked: number; skippedAmbiguousRoster?: number; unmatchedPositions?: number; mixedEventsForReview?: number;
  breakdown?: { conflicts?: number; named: number; idOnly: number; hidden: number; vacant: number; accepted: number; pending: number };
  reviewEvents?: ReviewEvent[]; reviewTotal?: number };
type ChurchToolsMigrationPreview = { omittedEnds?: OmittedEventEnd[]; previewAt?: string; personStatuses?: PersonStatuses; personLocations?: {addresses:number; pins:number; invalid:number}; complete: boolean; total: number; create: number; update: number; review: number; invalid: number; unmappedFields: number; startDate: string; endDate: string; bookingHistory?: { series: number; occurrences: number; anonymized: number } | null; songCatalog?: { songs: number; arrangements: number; conflicts: number } | null; eventAgendas?: { available: number; missing: number; forbidden: number; skipped: number; songSelections: number } | null; agendaGroupNotes?: { eligible: number; skipped: number } | null; groupMemberships?: { members: number; concealed: number; unknownRoles: number; withRestrictedDetails: number; eligibleCustomFields: number; excludedCustomFields: number } | null; sample: Array<{ area: string; name: string; email?: string | null; date?: string; action: string; relationshipsCount?: number; personStatusName?: string; personStatusTarget?: StatusTarget; locationAddressAvailable?: boolean; locationPinAvailable?: boolean; locationInvalid?: boolean; unmappedFields?: string[] }> };

function shiftUtcYear(years: number) {
  const date = new Date(); date.setUTCFullYear(date.getUTCFullYear() + years); return date.toISOString().slice(0, 10);
}

function AddedRosterRoles({ events, onOpenEvent }: {
  events: AddedRosterEvent[]; onOpenEvent?: (id: string) => void;
}) {
  const [selection, setSelection] = useState("");
  const [title, filter, all] = {
    en: ["Roles added to mixed rosters", "Filter added roles", "All roles"],
    de: ["Neue Dienste in gemischten Dienstplänen", "Neue Dienste filtern", "Alle Dienste"],
    fr: ["Services ajoutés aux plannings mixtes", "Filtrer les services ajoutés", "Tous les services"],
    it: ["Ruoli aggiunti ai turni misti", "Filtra ruoli aggiunti", "Tutti i ruoli"],
  }[getActiveLanguage()];
  const totals = new Map<string, { name: string; count: number }>();
  let total = 0;
  const rows = events.map(event => {
    const counts = new Map<string, number>();
    for (const role of event.roleDetails ?? event.roles.map(name => ({ name, category: "" }))) {
      const name = role.name.trim();
      const category = role.category.trim();
      if (!name) continue;
      const key = JSON.stringify([category, name].map(value => value.normalize("NFC").toLowerCase()));
      const group = totals.get(key) ?? { name: [category, name].filter(Boolean).join(" · "), count: 0 };
      group.count++;
      total++;
      totals.set(key, group);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return { event, counts };
  });
  const selected = totals.has(selection) ? selection : "";
  return <details className="churchtools-added-roles">
    <summary>{title} ({total})</summary>
    <label>{filter}
      <select value={selected} onChange={event => setSelection(event.currentTarget.value)}>
        <option value="">{all} ({total})</option>
        {[...totals].sort(([, a], [, b]) => a.name.localeCompare(b.name)).map(([key, group]) =>
          <option key={key} value={key} data-no-translate>{group.name} ({group.count})</option>)}
      </select>
    </label>
    <ul>{rows.map(({ event, counts }) => {
      const roles = [...counts].filter(([key]) => !selected || selected === key)
        .map(([key, count]) => totals.get(key)!.name + (count > 1 ? " × " + count : ""));
      return roles.length > 0 && <li key={event.id}>
        <ReviewServiceLink event={event} onOpenEvent={onOpenEvent}> · {roles.join(", ")}</ReviewServiceLink>
      </li>;
    })}</ul>
  </details>;
}

function SkippedRosterList({ events, departmentId, csrfToken, disabled, onOpenEvent, t }: {
  events?: ReviewService[]; departmentId: string; csrfToken: string; disabled: boolean;
  onOpenEvent?: (id: string) => void; t: (message: string) => string;
}) {
  const [refreshing, setRefreshing] = useState(false);
  const [marked, setMarked] = useState<string[]>([]);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState("");
  const [page, setPage] = useState(0);
  if (!events?.length) return null;
  const labels = staffingListLabels[getActiveLanguage()];
  const term = title.trim().normalize("NFC").toLowerCase();
  const matches = events.filter(event => (!date || event.date === date)
    && (!term || event.title.normalize("NFC").toLowerCase().includes(term)));
  const pages = Math.max(1, Math.ceil(matches.length / 20));
  const current = Math.min(page, pages - 1);
  const visible = matches.slice(current * 20, current * 20 + 20);
  const selected = new Set(marked);
  const pageIds = new Set(visible.map(event => event.id));
  const markedHere = visible.filter(event => selected.has(event.id)).length;
  const batch = events.filter(event => selected.has(event.id)).map(event => ({
    id: event.id, title: event.title, eventDate: event.date, startTime: event.time, importedFrom: "churchtools" as const,
  }));
  const selectAll = {
    en: "Select all listed rosters", de: "Alle aufgeführten Dienstpläne auswählen",
    fr: "Sélectionner tous les plannings affichés", it: "Seleziona tutti i turni elencati",
  }[getActiveLanguage()];
  return <>
    <small>{{
      en: "Last full sync. Refreshing staffing here updates only the selected roster.",
      de: "Letzte vollständige Synchronisierung. Hier wird nur der ausgewählte Dienstplan aktualisiert.",
      fr: "Dernière synchronisation complète. Seul le planning sélectionné sera actualisé ici.",
      it: "Ultima sincronizzazione completa. Qui si aggiorna solo il turno selezionato.",
    }[getActiveLanguage()]}</small>
    {events.length > 1 && <fieldset className="form-row" disabled={refreshing}>
      <label>{labels.title}<input type="search" value={title} onChange={e => { setTitle(e.currentTarget.value); setPage(0); }} /></label>
      <label>{labels.date}<input type="date" value={date} onChange={e => { setDate(e.currentTarget.value); setPage(0); }} /></label>
      <button type="button" className="button button-secondary" onClick={() => {
        setTitle(""); setDate(""); setPage(0);
      }}>{labels.clear}</button>
    </fieldset>}
    {!matches.length && <p role="status">{labels.empty}</p>}
    {pages > 1 && <div className="form-actions">
      <button type="button" className="button button-secondary" disabled={refreshing || !current}
        onClick={() => setPage(current - 1)}>{labels.previous}</button>
      <span role="status">{labels.events} {current * 20 + 1}–{current * 20 + visible.length} / {matches.length}</span>
      <button type="button" className="button button-secondary" disabled={refreshing || current + 1 >= pages}
        onClick={() => setPage(current + 1)}>{labels.next}</button>
    </div>}
    {csrfToken && events.length > 1 && visible.length > 0 && <label className="event-all-day-toggle">
      <input type="checkbox" disabled={disabled || refreshing} checked={markedHere === visible.length}
        ref={node => { if (node) node.indeterminate = markedHere > 0 && markedHere < visible.length; }}
        onChange={e => setMarked(e.currentTarget.checked ? [...new Set([...marked, ...pageIds])] : marked.filter(id => !pageIds.has(id)))} />
      {selectAll} ({markedHere}/{visible.length})
    </label>}
    <ul>{visible.map(event => <li key={event.id}>
      {csrfToken && events.length > 1 && <input type="checkbox" checked={selected.has(event.id)}
        disabled={disabled || refreshing} aria-label={[event.title, event.date, event.time].join(" ")}
        onChange={() => setMarked(ids => ids.includes(event.id) ? ids.filter(id => id !== event.id) : [...ids, event.id])} />}
      <ReviewServiceLink event={event} onOpenEvent={onOpenEvent} />
      {csrfToken && !selected.has(event.id) && <EventStaffingRefresh eventId={event.id} departmentId={departmentId} csrfToken={csrfToken}
        eventLabel={[event.title, event.date, event.time].join(" ")} t={t}
        disabled={disabled || refreshing} onBusy={setRefreshing} />}
    </li>)}</ul>
    {csrfToken && batch.length > markedHere && <div className="form-actions">
      <span role="status">{{
        en: "Selected outside this list", de: "Ausserhalb dieser Liste ausgewählt",
        fr: "Sélectionnés hors de cette liste", it: "Selezionati fuori da questo elenco",
      }[getActiveLanguage()]} ({batch.length - markedHere})</span>
      <button className="button button-secondary" type="button" disabled={disabled || refreshing}
        onClick={() => setMarked(marked.filter(id => pageIds.has(id)))}>{{
          en: "Keep only visible selections", de: "Nur sichtbare Auswahl behalten",
          fr: "Garder uniquement la sélection visible", it: "Mantieni solo le selezioni visibili",
        }[getActiveLanguage()]}</button>
    </div>}
    {csrfToken && batch.length > 0 && <MarkedStaffingRefresh events={batch} departmentId={departmentId}
      csrfToken={csrfToken} t={t} disabled={disabled || refreshing} onBusy={setRefreshing} />}
  </>;
}

export function SyncModule({ departmentId, csrfToken, settingsPanel = false, onOpenEvent }: { departmentId: string; csrfToken: string; settingsPanel?: boolean; onOpenEvent?: (id: string) => void }) {
  const t = (message: string) => translateModuleMessage("sync", getActiveLanguage(), message);
  const [loadedStatus, setLoadedStatus] = useState<{ departmentId: string; status: SyncStatus } | null>(null);
  const status = loadedStatus?.departmentId === departmentId ? loadedStatus.status : null;
  const currentDepartment = useRef(departmentId);
  currentDepartment.current = departmentId;
  const statusRequest = useRef(0);
  const [instanceUrl, setInstanceUrl] = useState("");
  const [loginToken, setLoginToken] = useState("");
  const [syncIntervalDraft, setSyncIntervalDraft] = useState("60");
  const [busy, setBusy] = useState(false);
  const [changingConnection, setChangingConnection] = useState<string>();
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [feedback, setFeedback] = useState("");
  const [staffingResult, setStaffingResult] = useState<{ departmentId: string; summary: StaffingSyncSummary }>();
  const staffingSummary = staffingResult?.departmentId === departmentId ? staffingResult.summary : status?.staffing;
  const [error, setError] = useState("");
  const [migrationStartDate, setMigrationStartDate] = useState(() => shiftUtcYear(-5));
  const [migrationEndDate, setMigrationEndDate] = useState(() => shiftUtcYear(5));
  const [migrationPreview, setMigrationPreview] = useState<ChurchToolsMigrationPreview | null>(null);
  const statusLabels = personStatusLabels();
  const [includePersonStatuses, setIncludePersonStatuses] = useState(false);
  const [statusChoices, setStatusChoices] = useState<PersonStatuses | null>(null);
  const [needsPreview, setNeedsPreview] = useState(false);
  const statusMismatch = Boolean(status?.migration?.includePersonStatuses) !== includePersonStatuses;
  const locationLabels = personLocationLabels();
  const [includePersonLocations, setIncludePersonLocations] = useState(false);
  const locationMismatch = Boolean(status?.migration?.includePersonLocations) !== includePersonLocations;
  const [reviewedAt, setReviewedAt] = useState<string>();
  const stalePreview = !!reviewedAt && reviewedAt !== status?.migration?.previewAt;
  const migrationBlocked = stalePreview || needsPreview || statusMismatch || locationMismatch;
  function invalidatePreview() {
    setMigrationPreview(null);
    setNeedsPreview(true);
  }
  const [includeBookingHistory, setIncludeBookingHistory] = useState(false);
  const [includeSongCatalog, setIncludeSongCatalog] = useState(false);
  const [includeEventAgendas, setIncludeEventAgendas] = useState(false);
  const [includeAgendaGroupNotes, setIncludeAgendaGroupNotes] = useState(false);
  const [includeMembershipDetails, setIncludeMembershipDetails] = useState(false);
  const [includeMembershipCustomFields, setIncludeMembershipCustomFields] = useState(false);

  const load = useCallback(async () => {
    if (currentDepartment.current !== departmentId) return;
    const request = ++statusRequest.current;
    const isCurrent = () => currentDepartment.current === departmentId && request === statusRequest.current;
    try {
      const response = await fetch("/api/modules/sync/churchtools", { headers: { "x-department-id": departmentId } });
      const result = await response.json() as SyncStatus | { error?: string };
      if (!isCurrent()) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) setLoadedStatus(null);
      if (!response.ok || !("configured" in result)) throw new Error("error" in result ? result.error ?? t("Could not load sync settings.") : t("Could not load sync settings."));
      setLoadedStatus({ departmentId, status: result });
      if ("staffing" in result || !result.configured) setStaffingResult(undefined);
      setInstanceUrl(result.instanceUrl ?? "");
      setSyncIntervalDraft(String(result.syncIntervalMinutes ?? 60));
      setError("");
    } catch (reason) { if (isCurrent()) setError(reason instanceof Error ? t(reason.message) : t("Could not load sync settings.")); }
  }, [departmentId]);

  useEffect(() => { setInstanceUrl(""); setLoginToken(""); setIncludePersonLocations(false); setMigrationPreview(null); void load(); }, [load]);

  async function request<T extends object = Record<string, unknown>>(path: string, method: string, body?: object) {
    const response = await fetch(path, { method, headers: { "x-department-id": departmentId, ...(body ? { "content-type": "application/json" } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const result = await response.json() as T & { error?: string };
    if (!response.ok) throw new Error(result.error ? t(result.error) : t("The request failed."));
    return result;
  }

  async function runSync() {
    setStaffingResult(undefined);
    const result = await request<{ staffing?: StaffingSyncSummary; bookings?: number }>("/api/modules/sync/churchtools/run", "POST");
    if (currentDepartment.current === departmentId && result.staffing) setStaffingResult({ departmentId, summary: result.staffing });
    return result.bookings;
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setChangingConnection(departmentId); setFeedback(""); setError("");
    try {
      const migrationOnly = new FormData(event.currentTarget).has("migrationOnly");
      const saved = await request<{enabled?:boolean}>("/api/modules/sync/churchtools", "PUT", { instanceUrl, migrationOnly, ...(loginToken.trim() ? { loginToken: loginToken.trim() } : {}) });
      if (currentDepartment.current !== departmentId) return;
      setConnectionRevision(current => current + 1);
      setLoginToken("");
      if (migrationOnly || saved.enabled === false) {
        setStaffingResult(undefined);
        await load();
        setFeedback(statusLabels.pausedSaved);
        return;
      }
      const bookings = await runSync();
      setFeedback(t("ChurchTools connection saved and the first sync is complete.") + (bookings === undefined ? "" : ` · ${t("Resource bookings")}: ${bookings}`)); await load();
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not save ChurchTools settings.")); await load(); }
    finally { setBusy(false); setChangingConnection(current => current === departmentId ? undefined : current); }
  }

  async function syncNow() {
    setBusy(true); setFeedback(""); setError("");
    try { const bookings = await runSync(); setFeedback(t("ChurchTools data synced.") + (bookings === undefined ? "" : ` · ${t("Resource bookings")}: ${bookings}`)); await load(); }
    catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Sync failed.")); await load(); }
    finally { setBusy(false); }
  }

  useEffect(() => {
    setReviewedAt(undefined);
    setStaffingResult(undefined);
    setIncludePersonStatuses(false);
    setStatusChoices(null);
    setNeedsPreview(false);
    setMigrationPreview(null);
  }, [departmentId, connectionRevision, status?.instanceUrl]);

  async function previewMigration() {
    setBusy(true); setFeedback(""); setError(""); invalidatePreview();
    try {
      const result = await request<ChurchToolsMigrationPreview>("/api/modules/sync/churchtools/migration-preview", "POST", { startDate: migrationStartDate, endDate: migrationEndDate, includePersonLocations, includePersonStatuses,
        ...(includePersonStatuses && statusChoices?.definitions.length ? {
          personStatusMappings: statusChoices.definitions.map(({sourceId, name, isMember, target}) => ({sourceId, name, isMember, target})),
        } : {}), includeBookingHistory, includeSongCatalog, includeEventAgendas, includeAgendaGroupNotes, includeMembershipDetails, includeMembershipCustomFields });
      if (currentDepartment.current !== departmentId) return;
      if (includePersonStatuses && !Array.isArray(result.personStatuses?.definitions)) throw new Error(statusLabels.missing);
      if (!result.complete || !Array.isArray(result.sample)) throw new Error(t("ChurchTools did not return a complete migration preview."));
      setReviewedAt(result.previewAt);
      setStatusChoices(result.personStatuses ?? null);
      setNeedsPreview(false);
      setMigrationPreview(result); await load();
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not preview the ChurchTools migration.")); }
    finally { setBusy(false); }
  }

  async function importMigration(restart = false) {
    if (!status?.migration?.previewAt || migrationBlocked || currentDepartment.current !== departmentId) return;
    setBusy(true); setFeedback(""); setError("");
    try {
      const result = await request<{ migration?: NonNullable<SyncStatus["migration"]> }>("/api/modules/sync/churchtools/migration", "POST", { expectedPreviewAt: status.migration.previewAt, includePersonLocations, includePersonStatuses, ...(restart ? { restart: true } : {}) });
      if (!result.migration) throw new Error(t("ChurchTools did not return migration progress."));
      await load(); setFeedback(t(result.migration.complete ? "ChurchTools migration is complete." : "Migration batch complete. Continue to resume."));
    } catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not import the ChurchTools migration batch.")); await load(); }
    finally { setBusy(false); }
  }

  async function toggle() {
    if (!status) return;
    setBusy(true); setError(""); setFeedback("");
    try { await request("/api/modules/sync/churchtools", "PATCH", { enabled: !status.enabled }); setFeedback(t(status.enabled ? "Sync paused. Imported data is still available." : "Sync enabled.")); await load(); }
    catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not update sync settings.")); }
    finally { setBusy(false); }
  }

  async function saveSyncInterval(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const syncIntervalMinutes = Number(syncIntervalDraft);
    if (!Number.isInteger(syncIntervalMinutes) || syncIntervalMinutes < 15 || syncIntervalMinutes > 1440) return;
    setBusy(true); setError(""); setFeedback("");
    try {
      await request("/api/modules/sync/churchtools", "PATCH", { syncIntervalMinutes });
      setFeedback(t("Sync interval saved."));
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? t(reason.message) : t("Could not update sync settings."));
    } finally { setBusy(false); }
  }

  async function remove() {
    if (!window.confirm(t("Remove ChurchTools sync and permanently delete all people, groups, services, and resources imported by this sync? Bookings attached to imported resources and facts recorded on imported services will also be removed."))) return;
    setBusy(true); setChangingConnection(departmentId); setError(""); setFeedback("");
    try { await request("/api/modules/sync/churchtools", "DELETE"); setLoginToken(""); setFeedback(t("Sync settings and imported data removed.")); await load(); }
    catch (reason) { setError(reason instanceof Error ? t(reason.message) : t("Could not remove imported data.")); }
    finally { setBusy(false); setChangingConnection(current => current === departmentId ? undefined : current); }
  }

  const totalImported = (status?.peopleCount ?? 0) + (status?.groupCount ?? 0) + (status?.serviceCount ?? 0) + (status?.resourceCount ?? 0);
  return <div className={settingsPanel ? "sync-settings-panel-view" : undefined}>
    {!settingsPanel && <section className="page-heading"><div><div className="eyebrow">{t("INTEGRATIONS")}</div><h1>{t("ChurchTools Sync")}</h1><p className="page-subtitle">{t("Manage the ChurchTools connection for this location.")}</p></div></section>}
    <div className={`demo-notice ${error || status?.lastSyncError ? "demo-notice-error" : ""}`}><span className="demo-dot" />{error || (status?.lastSyncError ? t(status.lastSyncError) : t("ChurchTools data is imported as read-only records."))}</div>
    <section className="sync-summary-grid" aria-label={t("Imported data summary")}>
      {[ ["People", status?.peopleCount ?? 0], ["Groups", status?.groupCount ?? 0], ["Services & events", status?.serviceCount ?? 0], ["Resources", status?.resourceCount ?? 0] ].map(([label, count]) => <article className="stat-card" key={label}><div className="stat-icon stat-icon-blue"><Database size={18} /></div><div className="stat-content"><span>{t(String(label))}</span><strong>{count}</strong><small>{t("Imported from ChurchTools")}</small></div></article>)}
    </section>
    {settingsPanel && status?.configured && <section className="directory-card sync-settings-card">
      <div className="directory-heading"><div><h2>{t("Scheduled sync")}</h2><p>{t("Automatic sync frequency")}</p></div></div>
      <form className="sync-connection-form" onSubmit={saveSyncInterval}>
        <label>{t("Refresh interval in minutes")}<input type="number" min={15} max={1440} step={1} required value={syncIntervalDraft} onChange={(event) => setSyncIntervalDraft(event.target.value)} /></label>
        <small className="sync-help">{t("Choose a value from 15 minutes to 24 hours.")}</small>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy || Number(syncIntervalDraft) === status.syncIntervalMinutes}><Check size={15} />{busy ? t("Saving…") : t("Save interval")}</button></div>
      </form>
    </section>}
    <section className="directory-card sync-settings-card">
      <div className="directory-heading"><div><h2>{t("Connection")}</h2><p>{status?.configured ? `${t("Last sync:")} ${status.lastSyncAt ? formatUserDate(status.lastSyncAt, true) : t("Not yet synced")}` : t("Connect a ChurchTools cloud site using a Login token.")}</p></div><div className="community-inline-actions">{status?.configured && <span className={`event-kind ${status.enabled ? "event-kind-service" : "event-kind-other"}`}>{status.enabled ? t("Enabled") : t("Paused")}</span>}{settingsPanel && status?.configured && <button className="button button-primary" type="button" onClick={() => void syncNow()} disabled={busy || !status.enabled}><RefreshCw size={15} />{busy ? t("Working…") : t("Sync now")}</button>}</div></div>
      <form className="sync-connection-form" onSubmit={save}>
        <label>{t("ChurchTools site URL")}<input type="url" required placeholder="https://my-church.church.tools" value={instanceUrl} onChange={(event) => setInstanceUrl(event.target.value)} /></label>
        <label>{t("ChurchTools Login token")}<input type="password" autoComplete="new-password" placeholder={status?.configured ? t("Leave blank to keep the saved token") : t("Paste a Login token")} value={loginToken} onChange={(event) => setLoginToken(event.target.value)} /></label>
        <p className="sync-help">{t("Create a Login token in ChurchTools API settings with read access to people, groups and group memberships, events, and resources. The token is stored encrypted on the server and is never sent back to this screen.")}</p>
        <label><input type="checkbox" name="migrationOnly" disabled={busy}
          key={departmentId+"|"+status?.configured+"|"+status?.enabled}
          defaultChecked={Boolean(status?.configured && !status.enabled)} /> {statusLabels.migrationOnly}</label>
        <small className="sync-help">{statusLabels.pausedHelp}</small>
        <div className="form-actions"><button className="button button-primary" type="submit" disabled={busy || (!loginToken.trim() && !status?.configured)}><Check size={15} />{busy ? t("Verifying…") : t("Save and verify")}</button></div>
      </form>
      {feedback && <p className="sync-feedback" role="status"><Check size={15} />{feedback}</p>}
      {staffingSummary && <div className="sync-help" role="status">
        {status?.lastSyncAt && !staffingResult && <strong>{t("Last sync:")} {formatUserDate(status.lastSyncAt, true)}</strong>}
        <p>{t("ChurchTools returned {positions} staffing positions across {staffed} of {checked} active events.")
          .replace("{positions}", String(staffingSummary.positions))
          .replace("{staffed}", String(staffingSummary.eventsWithPositions))
          .replace("{checked}", String(staffingSummary.eventsChecked))}</p>
        {staffingSummary.breakdown && <p>{Object.entries(staffingSummary.breakdown).reduce(
          (message,[key,count]) => message.replace("{" + key + "}",String(count)),
          t("ChurchTools staffing: {named} named, {idOnly} ID only, {hidden} hidden, {vacant} vacant. Responses: {accepted} accepted, {pending} pending."))}</p>}
        {staffingSummary.breakdown?.conflicts ? <p>{staffingReviewReasons({ conflicts: staffingSummary.breakdown.conflicts })}</p> : null}
        {!!staffingSummary.appendedEvents?.length && <AddedRosterRoles
          key={departmentId + ":" + status?.lastSyncAt} events={staffingSummary.appendedEvents} onOpenEvent={onOpenEvent} />}
        {staffingSummary.unmatchedPositions && staffingSummary.mixedEventsForReview
          ? <p>{mixedRosterNotice(staffingSummary.unmatchedPositions, staffingSummary.mixedEventsForReview)}</p> : null}
        <StaffingReviewEvents unresolved repair={{ csrfToken, t }} key={"unresolved:" + departmentId + ":" + status?.lastSyncAt}
          departmentId={departmentId} initial={{}} onOpenEvent={onOpenEvent} reload={load} />
        <StaffingReviewEvents repair={{ csrfToken, t }} key={departmentId + ":" + status?.lastSyncAt + ":" + Boolean(staffingResult)} departmentId={departmentId}
          initial={staffingSummary} onOpenEvent={onOpenEvent} lastSyncAt={status?.lastSyncAt} reload={load} />
        {Boolean(staffingSummary.missingServiceCount) && <p role="status">{{
          en: "ChurchTools returned fewer positions than listed or omitted role names. Check the affected rosters and permissions, then sync again.",
          de: "ChurchTools hat weniger Positionen als aufgelistet oder fehlende Dienstnamen geliefert. Dienstpläne und Berechtigungen prüfen und erneut synchronisieren.",
          fr: "ChurchTools a renvoyé moins de postes que prévu ou omis des noms de rôles. Vérifiez les plannings et les autorisations, puis relancez la synchronisation.",
          it: "ChurchTools ha restituito meno incarichi del previsto o ha omesso i nomi dei ruoli. Verifica i turni e i permessi, poi ripeti la sincronizzazione.",
        }[getActiveLanguage()]} ({staffingSummary.missingServiceCount})</p>}
        <SkippedRosterList key={"missingServiceEvents:" + departmentId + ":" + status?.lastSyncAt + ":" + connectionRevision}
          events={staffingSummary.missingServiceEvents} departmentId={departmentId} csrfToken={csrfToken}
          disabled={busy || !status?.configured} onOpenEvent={onOpenEvent} t={t} />
        {Boolean(staffingSummary.movedEvents?.length) && <p role="status">{{
          en: "Staffing updates held because service dates differ. Compare the rosters before applying changes.",
          de: "Die Termine weichen ab. Vergleiche die zurückgestellten Dienstpläne vor der Übernahme.",
          fr: "Les dates diffèrent. Comparez les plannings en attente avant de les appliquer.",
          it: "Le date non coincidono. Confronta i turni in sospeso prima di applicarli."
        }[getActiveLanguage()]} ({staffingSummary.movedEvents?.length})</p>}
        <SkippedRosterList key={"movedEvents:" + departmentId + ":" + status?.lastSyncAt + ":" + connectionRevision}
          events={staffingSummary.movedEvents} departmentId={departmentId} csrfToken={csrfToken}
          disabled={busy || !status?.configured} onOpenEvent={onOpenEvent} t={t} />
        {Boolean(staffingSummary.emptyRosterConflicts) && <p role="status">{emptyRosterWarnings[getActiveLanguage()]} ({staffingSummary.emptyRosterConflicts})</p>}
        <SkippedRosterList key={"emptyRosterEvents:" + departmentId + ":" + status?.lastSyncAt + ":" + connectionRevision}
          events={staffingSummary.emptyRosterEvents} departmentId={departmentId} csrfToken={csrfToken}
          disabled={busy || !status?.configured} onOpenEvent={onOpenEvent} t={t} />
        {Boolean(staffingSummary.skippedAmbiguousRoster) && <p>{t("Skipped {count} event matches that had local staffing, an existing ChurchTools link, or multiple matching local events.")
          .replace("{count}", String(staffingSummary.skippedAmbiguousRoster))}</p>}
        {staffingSummary.eventsChecked > 0 && <p>{t("If you expected more roles, check the ChurchTools account’s event and service-group visibility.")}</p>}
      </div>}
      {status?.lastSyncError && <p className="sync-feedback sync-feedback-error" role="alert"><CircleAlert size={15} />{t("Last sync failed:")} {t(status.lastSyncError)}</p>}
    </section>
    {settingsPanel && status?.configured && <section className="directory-card sync-settings-card">
      <div className="directory-heading"><div><h2>{t("One-time ChurchTools migration")}</h2><p>{t("Preview and import people, groups, services/events, and resources into this location. Imported records stay editable and are not tied to scheduled sync.")}</p></div></div>
      <p className="sync-help">{t("Matching uses stable ChurchTools IDs. Email, name, and event matches are flagged for review instead of merged. Group import adds linked members and keeps local memberships. Person fields and relationship records returned by ChurchTools are stored in a private read-only profile.")}</p>
      <div className="form-row"><label>{t("From")}<input type="date" disabled={busy} value={migrationStartDate} max={migrationEndDate} onChange={(event) => { setMigrationStartDate(event.target.value); invalidatePreview(); }} /></label><label>{t("Through")}<input type="date" disabled={busy} value={migrationEndDate} min={migrationStartDate} onChange={(event) => { setMigrationEndDate(event.target.value); invalidatePreview(); }} /></label></div>
      <label><input type="checkbox" disabled={busy} checked={includePersonStatuses} onChange={event => {
        setIncludePersonStatuses(event.target.checked);
        setStatusChoices(null);
        setMigrationPreview(null);
      }} /> {statusLabels.option}</label>
      <small className="sync-help">{statusLabels.help}</small>
      {includePersonStatuses && statusChoices && <fieldset className="sync-connection-form" disabled={busy}>
        <legend>{statusLabels.title}</legend>
        {statusChoices.definitions.map(choice => <label key={choice.sourceId}>
          {choice.name} (#{choice.sourceId}, {choice.count})
          <select value={choice.target} onChange={event => {
            const target = event.currentTarget.value as StatusTarget;
            setStatusChoices({...statusChoices, definitions: statusChoices.definitions.map(row =>
              row.sourceId === choice.sourceId ? {...row, target} : row)});
            invalidatePreview();
          }}>
            {(["member","visitor","skip"] as const).map(target =>
              <option key={target} value={target}>{statusLabels[target]}</option>)}
          </select>
        </label>)}
        <small>{statusLabels.unmapped} ({statusChoices.unmapped})</small>
        <button type="button" className="button button-secondary" onClick={() => {
          setStatusChoices(null);
          invalidatePreview();
        }}>{statusLabels.reset}</button>
      </fieldset>}
      {(stalePreview || needsPreview || (status.migration?.previewAt && statusMismatch)) && <small role="status" className="sync-help">
        {!stalePreview && !needsPreview && status.migration?.includePersonStatuses ? statusLabels.resume : statusLabels.refresh}
      </small>}
      <label><input type="checkbox" disabled={busy} checked={includePersonLocations} onChange={event => {
        setIncludePersonLocations(event.target.checked);
        setMigrationPreview(null);
      }} /> {locationLabels.option}</label>
      <small className="sync-help">{locationLabels.help}</small>
      {status.migration?.previewAt && locationMismatch && <small role="status" className="sync-help">
        {status.migration.includePersonLocations ? locationLabels.resume : locationLabels.refresh}
      </small>}
      <label><input type="checkbox" disabled={busy} checked={includeBookingHistory} onChange={(event) => { setIncludeBookingHistory(event.target.checked); invalidatePreview(); }} /> {t("Include read-only booking history in this date range")}</label>
      <label><input type="checkbox" disabled={busy} checked={includeSongCatalog} onChange={(event) => { setIncludeSongCatalog(event.target.checked); invalidatePreview(); }} /> {t("Include worship song and arrangement metadata")}</label>
      {includeSongCatalog && <small className="sync-help">{t("The import includes song categories visible to the ChurchTools token. Songs and arrangements become available to worship catalog users at this location.")}</small>}
      <label><input type="checkbox" disabled={busy} checked={includeEventAgendas} onChange={(event) => { setIncludeEventAgendas(event.target.checked); if (!event.target.checked) setIncludeAgendaGroupNotes(false); invalidatePreview(); }} /> {t("Include detailed service plans from event agendas")}</label>
      {includeEventAgendas && <small className="sync-help">{t("Choose a date range with up to 500 events. Imported agenda items appear with the service plan. Include the worship catalog to link songs and arrangements that have yet to be imported.")}</small>}
      {includeEventAgendas && <label><input type="checkbox" disabled={busy} checked={includeAgendaGroupNotes} onChange={(event) => { setIncludeAgendaGroupNotes(event.target.checked); invalidatePreview(); }} /> {t("Include restricted service-group notes")}</label>}
      <label><input type="checkbox" disabled={busy} checked={includeMembershipDetails} onChange={(event) => { setIncludeMembershipDetails(event.target.checked); setIncludeMembershipCustomFields(false); invalidatePreview(); }} /> {t("Include detailed group memberships")}</label>
      {includeMembershipDetails && <small className="sync-help">{t("The import uses memberships visible to the ChurchTools token. Remarks, planned exits and waiting-list positions are available in Sync settings to site administrators.")}</small>}
      {includeMembershipDetails && <label><input type="checkbox" disabled={busy} checked={includeMembershipCustomFields} onChange={(event) => { setIncludeMembershipCustomFields(event.target.checked); invalidatePreview(); }} /> {t("Archive visible custom membership fields for site administrators")}</label>}
      <div className="community-inline-actions"><button className="button button-secondary" type="button" onClick={() => void previewMigration()} disabled={busy || !migrationStartDate || !migrationEndDate}><RefreshCw size={15} />{busy ? t("Loading preview…") : t("Preview migration")}</button></div>
      {migrationPreview && <div className="sync-connection-form" aria-live="polite"><div className="sync-feedback"><strong><span>{t("Migration preview")}</span> · {migrationPreview.startDate} – {migrationPreview.endDate}</strong><span>{migrationPreview.total} <span>{t("source records")}</span> · {migrationPreview.create} <span>{t("new")}</span> · {migrationPreview.update} <span>{t("linked updates")}</span> · {migrationPreview.review} <span>{t("conflicts")}</span> · {migrationPreview.invalid} <span>{t("invalid")}</span></span><small>{migrationPreview.unmappedFields} <span>{t("source fields are not mapped.")}</span></small></div><OmittedEventEnds events={migrationPreview.omittedEnds} />{migrationPreview.personLocations && <div className="sync-feedback">
        <strong>{locationLabels.summary}</strong>
        <span>{migrationPreview.personLocations.addresses} {locationLabels.addresses} · {migrationPreview.personLocations.pins} {locationLabels.pins} · {migrationPreview.personLocations.invalid} {locationLabels.invalid}</span>
      </div>}{migrationPreview.sample.map((item, index) => <div className="sync-feedback" key={`${item.area}-${item.name}-${item.date ?? ""}-${index}`}><strong>{t(item.name || item.area)}</strong><span>{t(item.area)}{item.date ? ` · ${item.date}` : ""}{item.email ? ` · ${item.email}` : ""}{item.relationshipsCount ? ` · ${item.relationshipsCount} ${t("relationship records")}` : ""} · {t(item.action.replaceAll("_", " "))}</span>{item.area === "person" && (item.locationAddressAvailable || item.locationPinAvailable || item.locationInvalid) &&
        <small>{[item.locationAddressAvailable && locationLabels.address, item.locationPinAvailable && locationLabels.pin, item.locationInvalid && locationLabels.warning].filter(Boolean).join(" · ")}</small>}
      {item.personStatusTarget && <small>{item.personStatusName || statusLabels.unmapped} → {statusLabels[item.personStatusTarget]}</small>}
      {item.unmappedFields?.length ? <small>{t("Unsupported ChurchTools plan fields: {fields}").replace("{fields}", item.unmappedFields.join(", "))}</small> : null}</div>)}<small className="sync-help">{t("Only the first 40 records are shown. The saved snapshot is encrypted; each import request processes at most 50 records and can resume after a reload.")}</small><button className="button button-primary" type="button" onClick={() => void importMigration()} disabled={busy || migrationBlocked || !migrationPreview.complete || migrationPreview.create + migrationPreview.update === 0}><Check size={15} />{busy ? t("Importing…") : t("Import reviewed records")}</button></div>}
      {migrationPreview?.bookingHistory && <p className="sync-help">{migrationPreview.bookingHistory.series} {t("booking records")} · {migrationPreview.bookingHistory.occurrences} {t("occurrences")} · {migrationPreview.bookingHistory.anonymized} {t("anonymized")}</p>}
      {migrationPreview?.songCatalog && <p className="sync-help">{migrationPreview.songCatalog.songs} {t("songs found")} · {migrationPreview.songCatalog.arrangements} {t("arrangements found")} · {migrationPreview.songCatalog.conflicts} {t("song conflicts")}</p>}
      {migrationPreview?.eventAgendas && <p className="sync-help">{migrationPreview.eventAgendas.available} {t("event agendas found")} · {migrationPreview.eventAgendas.missing} {t("missing")} · {migrationPreview.eventAgendas.forbidden} {t("permission denied")} · {migrationPreview.eventAgendas.skipped} {t("skipped")} · {migrationPreview.eventAgendas.songSelections} {t("song selections found")}</p>}
      {migrationPreview?.agendaGroupNotes && <p className="sync-help">{migrationPreview.agendaGroupNotes.eligible} {t("restricted service-group notes eligible")} · {migrationPreview.agendaGroupNotes.skipped} {t("skipped")}</p>}
      {migrationPreview?.groupMemberships && <p className="sync-help">{migrationPreview.groupMemberships.members} {t("membership records")} · {migrationPreview.groupMemberships.withRestrictedDetails} {t("with restricted details")} · {migrationPreview.groupMemberships.concealed} {t("concealed by ChurchTools")} · {migrationPreview.groupMemberships.unknownRoles} {t("unknown roles")} · {migrationPreview.groupMemberships.eligibleCustomFields} {t("custom field values eligible")} · {migrationPreview.groupMemberships.excludedCustomFields} {t("custom field values excluded")}</p>}
      {status.migration && <div className="sync-feedback" aria-live="polite"><strong>{t("Migration progress")}</strong><span>{status.migration.complete ? t("Complete") : <>{status.migration.page} {t("of")} {status.migration.total} <span>{t("records processed")}</span></>} · {status.migration.created} <span>{t("created")}</span> · {status.migration.updated} <span>{t("updated")}</span> · {status.migration.skipped} <span>{t("skipped")}</span> · {status.migration.failed ?? 0} <span>{t("failed")}</span></span>{!status.migration.complete && status.migration.previewAt && <button className="button button-secondary" type="button" onClick={() => void importMigration()} disabled={busy || migrationBlocked}>{t("Continue migration")}</button>}{Boolean(status.migration.failed) && <><small><span>{t("Failed source records:")}</span> {(status.migration.failedRecords ?? []).map((record) => `${t(record.area)} ${record.sourceId}`).join(", ")}</small><button className="button button-secondary" type="button" onClick={() => void importMigration(true)} disabled={busy || migrationBlocked}>{t("Retry migration")}</button></>}</div>}
    </section>}
    {settingsPanel && status?.configured && <BookingHistory key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} revision={`${status.migration?.previewAt ?? ""}|${status.migration?.page ?? 0}`} t={t} />}
    {settingsPanel && status?.configured && <CalendarSeriesImport key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <MembershipDetails key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} revision={`${status.migration?.previewAt ?? ""}|${status.migration?.page ?? 0}`} t={t} />}
    {settingsPanel && status?.configured && <ArrangementMediaReview key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <RecordedEventFactsImport key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && status.enabled && changingConnection !== departmentId && <EventStaffingRoleMappings
      key={`${departmentId}|${status.instanceUrl}|${connectionRevision}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <ServiceTemplateImport key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <VolunteerResponseImport key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <VolunteerAbsencePreview key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <MembershipHistoryReview key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <PersonClassificationReview key={`classification|${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <GroupStructureReview key={`structure|${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <WikiCopyReview key={`wiki-copy|${departmentId}|${status.instanceUrl}`} departmentId={departmentId} csrfToken={csrfToken} t={t} />}
    {settingsPanel && status?.configured && <FinancePreview key={`${departmentId}|${status.instanceUrl}`} departmentId={departmentId} t={t} />}
    {status?.configured && <section className="directory-card sync-controls-card"><div><h2>{t("Module controls")}</h2><p>{t("Pause scheduled sync and keep the imported records, or remove the connection and delete its imported records from this site.")}</p></div><div className="community-inline-actions"><button className="button button-secondary" type="button" onClick={() => void toggle()} disabled={busy}>{status.enabled ? t("Pause sync") : t("Enable sync")}</button><button className="button button-danger" type="button" onClick={() => void remove()} disabled={busy || totalImported === 0 && !status.configured}><Trash2 size={14} />{t("Remove sync and imported data")}</button></div></section>}
    <footer className="page-footer"><span>{t("Automatically syncs every {minutes} minutes while enabled.").replace("{minutes}", String(status?.syncIntervalMinutes ?? 60))}</span><span>{t("Only site administrators can manage this connection.")}</span></footer>
  </div>;
}
