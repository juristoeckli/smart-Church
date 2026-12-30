import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { absenceDay, addAbsenceDays } from "./absence-days";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarDays, CalendarOff, Pencil, Plus, RotateCcw } from "lucide-react";
import type { ModuleContext } from "../../module-registry";
import { AbsenceDateReasonFields, absenceReasons as reasons, newAbsenceDraft, type AbsenceReason as Reason, type AbsenceRecord } from "./AbsenceDateReasonFields";
import { printAgendaView } from "../../print-agenda-view";
import { downloadServiceCsv } from "../../service-exports";
import { dutyTime, DutyResponseFilter, TeamAbsenceCalendar } from "./TeamAbsenceCalendar";
import { StaffAbsencePanel } from "./StaffAbsencePanel";
import "./event-absences.css";

type Absence = AbsenceRecord & { privateNote: string };
type ConflictPeriod = {
  absenceStartsOn: string; absenceEndsOn: string;
  absenceStartsAtUtc?: string | null; absenceEndsAtUtc?: string | null; reason: Reason | null;
};

type DutyRow = Pick<RoleConflict, "eventDate" | "eventTitle" | "isAllDay" | "startTime" | "endTime" |
  "location" | "room" | "roleNumber" | "role" | "category" | "personName" | "responseStatus"> & Partial<Pick<RoleConflict, "eventId" | "contactId">>;

function DutyLink({ row, open }: { row: DutyRow; open?: ModuleContext["onOpenEventRole"] }) {
  const { eventId, contactId, roleNumber } = row;
  const label = <span data-no-translate>{conflictRole(row)}</span>;
  if (!open || !eventId || !contactId || !roleNumber) return label;
  return <button type="button" className="button button-quiet"
    onClick={() => open(eventId, { roleNumber, role: row.role, contactId,
      conflict: { category: row.category?.trim() ?? "", response: row.responseStatus,
        eventDate: row.eventDate, start: row.startTime ?? null, end: row.endTime } })}>{label}</button>;
}

function distinctDuties(rows: RoleConflict[]) {
  return [...new Map(rows.map(row => [
    JSON.stringify([row.eventId, row.roleNumber, row.category, row.role, row.contactId]), row
  ])).values()];
}

function AllConflictDuties({ query, headers, save, refresh, timeZone, open }: {
  open?: ModuleContext["onOpenEventRole"];
  refresh: () => void; timeZone: string;
  query: string; headers: HeadersInit; save: (rows: DutyRow[]) => void;
}) {
  const active = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [preview, setPreview] = useState<DutyRow[]>();
  const [blocked, setBlocked] = useState(false);
  const [prepare, print, close, popup] = {
    en: ["Preview all duties", "Print duties", "Close preview", "Allow pop-ups to print duties."],
    de: ["Alle Dienste anzeigen", "Dienste drucken", "Vorschau schliessen", "Zum Drucken Pop-ups erlauben."],
    fr: ["Aperçu des services", "Imprimer les services", "Fermer l’aperçu", "Autorisez les fenêtres pour imprimer."],
    it: ["Anteprima degli incarichi", "Stampa incarichi", "Chiudi anteprima", "Consenti i pop-up per stampare."]
  }[getActiveLanguage()];
  const table = useRef<HTMLTableElement>(null);
  const [label, cancel, error] = {
    en: ["All matching duties", "Cancel export", "Export incomplete. Refresh the conflicts and try again."],
    de: ["Alle passenden Dienste", "Export abbrechen", "Export unvollständig. Konflikte aktualisieren und erneut versuchen."],
    fr: ["Tous les services correspondants", "Annuler l’export", "Export incomplet. Actualisez les conflits et réessayez."],
    it: ["Tutti gli incarichi corrispondenti", "Annulla esportazione", "Esportazione incompleta. Aggiorna i conflitti e riprova."]
  }[getActiveLanguage()];
  useEffect(() => () => active.current?.abort(), []);
  const [pdfState, setPdfState] = useState<"idle" | "working" | "error">("idle");
  const pdfRequest = useRef<AbortController | null>(null);
  useEffect(() => {
    setPdfState("idle");
    return () => { pdfRequest.current?.abort(); pdfRequest.current = null; };
  }, [preview]);
  async function savePdf() {
    if (!preview?.length || !table.current || pdfRequest.current) return;
    const controller = new AbortController();
    pdfRequest.current = controller;
    setPdfState("working");
    try {
      const cells = (row: HTMLTableRowElement) => Array.from(row.cells, cell => cell.textContent ?? "");
      const headings = cells(table.current.rows[0]);
      const rows = Array.from(table.current.tBodies[0].rows, row => ({ cells: cells(row) }));
      const { downloadServiceTablePdf } = await import("../../service-table-pdf");
      if (controller.signal.aborted) return;
      await downloadServiceTablePdf({
        title: label, context: [timeZone], headings, rows,
        widths: ["17%", "25%", "16%", "12%", "18%", "12%"],
      }, "absence-duties-" + preview[0].eventDate, controller.signal);
      if (!controller.signal.aborted) setPdfState("idle");
    } catch {
      if (!controller.signal.aborted) setPdfState("error");
    } finally {
      if (pdfRequest.current === controller) pdfRequest.current = null;
    }
  }
  async function download(showPreview = false) {
    if (active.current) return;
    const controller = new AbortController();
    active.current = controller;
    setFailed(false);
    setBlocked(false);
    setPreview(undefined);
    const params = new URLSearchParams(query);
    params.delete("page");
    params.set("exportDuties", "true");
    if (showPreview && open) params.set("previewLinks", "true");
    setBusy(true);
    try {
      const result = await fetch(`/api/modules/event-absences/role-conflicts?${params}`, {
        headers, signal: controller.signal, cache: "no-store"
      });
      if (!result.ok) throw Error();
      const { duties } = await result.json() as { duties: DutyRow[] };
      if (controller.signal.aborted) return;
      if (!Array.isArray(duties)) throw Error();
      if (!duties.length) return refresh();
      if (showPreview) setPreview(duties);
      else save(duties);
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (active.current === controller) {
        active.current = null;
        if (!controller.signal.aborted) setBusy(false);
      }
    }
  }
  return <>
    <button type="button" className="button button-secondary absence-all-duties" onClick={() => {
      if (!busy) void download();
      else { active.current?.abort(); active.current = null; setBusy(false); }
    }}>{busy ? cancel : label + " · CSV"}</button>
    {!busy && !preview && <button type="button" className="button button-secondary absence-preview-duties"
      onClick={() => void download(true)}>{prepare}</button>}
    {preview && <section className="absence-duty-preview">
      <h3>{label} ({preview.length}) · {timeZone}</h3>
      <button type="button" className="button button-secondary" onClick={() => {
        if (table.current) setBlocked(!printAgendaView(table.current, label, timeZone));
      }}>{print}</button>
      <button type="button" className="button button-secondary" onClick={() => save(preview)}>CSV</button>
      <button type="button" className="button button-secondary" disabled={pdfState === "working"}
        aria-busy={pdfState === "working"} onClick={() => void savePdf()}>PDF</button>
      {pdfState === "error" && <p role="alert">{{ en: "Could not create the PDF.", de: "PDF konnte nicht erstellt werden.",
        fr: "Impossible de créer le PDF.", it: "Impossibile creare il PDF." }[getActiveLanguage()]}</p>}
      <button type="button" className="button button-quiet" onClick={() => setPreview(undefined)}>{close}</button>
      {blocked && <p role="alert">{popup}</p>}
      <div className="event-conflict-table-wrap"><table ref={table}>
        <thead><tr><th>Date</th><th>Event</th><th>Role</th><th>Category</th><th>Person</th><th>Response</th></tr></thead>
        <tbody>{preview.map((row, index) => <tr key={index}>
          <td>{formatUserDate(row.eventDate)} · {conflictTime(row)}</td>
          <td data-no-translate>{[row.eventTitle, row.location, row.room].filter(Boolean).join(" · ")}</td>
          <td><DutyLink row={row} open={open} /></td><td data-no-translate>{row.category}</td>
          <td data-no-translate>{row.personName}</td><td>{row.responseStatus}</td>
        </tr>)}</tbody>
      </table></div>
    </section>}
    {failed && <p className="absence-export-error" role="alert">{error}</p>}
  </>;
}

function conflictTime(row: DutyRow) {
  return dutyTime(row.isAllDay ? null : row.startTime ?? null, row.endTime);
}

function conflictRole(row: DutyRow) {
  return row.roleNumber ? row.role + " · #" + row.roleNumber : row.role;
}

function periodLabel(period: ConflictPeriod, time: Intl.DateTimeFormat) {
  return period.absenceStartsAtUtc && period.absenceEndsAtUtc
    ? time.formatRange(new Date(period.absenceStartsAtUtc), new Date(period.absenceEndsAtUtc))
    : period.absenceStartsOn + " – " + period.absenceEndsOn;
}

type RoleConflict = ConflictPeriod & { periods?: ConflictPeriod[] | null; eventId: string; eventDate: string; eventTitle: string;
  isAllDay?: boolean; startTime?: string | null; endTime?: string | null; location?: string | null; room?: string | null;
  role: string; category?: string | null; roleNumber?: number; contactId: string; personName: string; responseStatus: string; absenceId: string };

export function EventAbsencesModule(context: ModuleContext) {
  return <EventAbsencesPanel key={context.departmentId} {...context} />;
}

function EventAbsencesPanel({ onOpenEventRole, absenceEvent, department, departmentId, csrfToken, onNavigateEntity }: ModuleContext) {
  const [absences, setAbsences] = useState<Absence[]>([]);
  const conflictPanel = useRef<HTMLElement>(null);
  const [onlyEvent, setOnlyEvent] = useState(Boolean(absenceEvent));
  const eventId = onlyEvent ? absenceEvent?.id : undefined;
  const [calendarResponse, setCalendarResponse] = useState("");
  const [roleDraft, setRoleDraft] = useState("");
  const [calendarRole, setCalendarRole] = useState("");
  const [dayKey, setDayKey] = useState<string>();
  const [calendarScope, setCalendarScope] = useState(false);
  const [conflicts, setConflicts] = useState<RoleConflict[]>([]);
  const [page, setPage] = useState(1);
  const [hasMoreConflicts, setHasMoreConflicts] = useState(false);
  const [conflictsLoading, setConflictsLoading] = useState(false);
  const [conflictsError, setConflictsError] = useState("");
  const [conflictRevision, setConflictRevision] = useState(0);
  const [search, setSearch] = useState("");
  const [appliedSearch, setAppliedSearch] = useState("");
  const [category, setCategory] = useState("");
  const [appliedCategory, setAppliedCategory] = useState("");
  const [categories, setCategories] = useState<string[]>([]);
  const [canManage, setCanManage] = useState(false);
  const [from, setFrom] = useState(() => absenceEvent?.eventDate ?? absenceDay(department.timeZone));
  const [to, setTo] = useState(() => absenceEvent?.eventDate ?? addAbsenceDays(from, 60));
  const [draft, setDraft] = useState(() => newAbsenceDraft(department.timeZone));
  const [privateNote, setPrivateNote] = useState("");
  const [editingId, setEditingId] = useState("");
  const startDate = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const time = useMemo(() => new Intl.DateTimeFormat(undefined, {
    dateStyle: "short", timeStyle: "short", timeZone: department.timeZone,
  }), [department.timeZone]);
  const headers = useMemo(() => ({ "x-department-id": departmentId }), [departmentId]);
  const loadMine = useCallback(async (signal?: AbortSignal) => {
    const response = await fetch("/api/modules/event-absences/bootstrap", { headers, cache: "no-store", signal });
    const data = await response.json() as { absences?: Absence[]; canManage?: boolean; error?: string };
    if (!response.ok) throw new Error(data.error ?? "Could not load your absence records.");
    if (!signal?.aborted) {
      setAbsences(data.absences ?? []);
      setCanManage(Boolean(data.canManage));
    }
  }, [headers]);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    void loadMine(controller.signal).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load absences.");
    }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [loadMine]);

  const conflictQuery = new URLSearchParams({ from, to, page: String(page),
      ...(eventId ? { eventId } : {}), ...(calendarResponse ? { response: calendarResponse } : {}), ...(calendarRole ? { role: calendarRole } : {}),
      ...(calendarScope ? { calendar: "true", ...(dayKey ? { dayKey } : {}) } : {}), ...(appliedCategory ? { category: appliedCategory } : {}), ...(appliedSearch ? { q: appliedSearch } : {}) }).toString();
  useEffect(() => {
    if (!canManage || !from || !to || from > to) return;
    const controller = new AbortController();
    setConflicts([]);
    setHasMoreConflicts(false);
    setConflictsLoading(true);
    setConflictsError("");
    const parameters = conflictQuery;
    void (async () => {
      try {
        const response = await fetch(`/api/modules/event-absences/role-conflicts?${parameters}`, {
          headers, cache: "no-store", signal: controller.signal,
        });
        const data = await response.json() as RoleConflict[] | { error?: string };
        if (!response.ok || !Array.isArray(data)) throw new Error("error" in data ? data.error ?? "Could not load staffing conflicts." : "Could not load staffing conflicts.");
        if (controller.signal.aborted) return;
        setConflicts(data);
        setHasMoreConflicts(response.headers.get("x-smart-church-has-more") === "true");
        if (!appliedCategory) setCategories(current => [...new Set([...current, ...data.flatMap(row => row.category ? [row.category] : [])])]
          .sort((a, b) => a.localeCompare(b)));
      } catch (cause) {
        if (!controller.signal.aborted) {
          setConflicts([]);
          setHasMoreConflicts(false);
          setConflictsError(cause instanceof Error ? cause.message : "Could not load staffing conflicts.");
        }
      } finally { if (!controller.signal.aborted) setConflictsLoading(false); }
    })();
    return () => controller.abort();
  }, [eventId, calendarScope, calendarResponse, calendarRole, dayKey, appliedCategory, appliedSearch, canManage, conflictRevision, from, headers, page, to]);

  function stopEditing() {
    setEditingId("");
    setDraft(newAbsenceDraft(department.timeZone));
    setPrivateNote("");
  }

  function edit(absence: Absence) {
    setEditingId(absence.id);
    setDraft({ startsOn: absence.startsOn, endsOn: absence.endsOn, reason: absence.reason });
    setPrivateNote(absence.privateNote);
    setError("");
    setNotice("");
    startDate.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const path = "/api/modules/event-absences/absences" + (editingId ? "/" + encodeURIComponent(editingId) : "");
      const response = await fetch(path, {
        method: editingId ? "PUT" : "POST",
        headers: { ...headers, "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ ...draft, privateNote }),
      });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not save this absence.");
      setNotice(editingId ? "Absence updated." : "Availability updated.");
      if (editingId) stopEditing(); else setPrivateNote("");
      setConflictRevision(current => current + 1);
      await loadMine();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save this absence."); }
    finally { setBusy(false); }
  }

  async function cancel(absence: Absence) {
    if (!window.confirm(`Cancel your ${absence.startsOn} to ${absence.endsOn} absence?`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/modules/event-absences/absences/${absence.id}/cancel`, { method: "POST", headers: { ...headers, "x-csrf-token": csrfToken } });
      const data = await response.json() as { error?: string };
      if (!response.ok) throw new Error(data.error ?? "Could not cancel this absence.");
      setNotice("Absence cancelled.");
      if (editingId === absence.id) stopEditing();
      setConflictRevision(current => current + 1);
      await loadMine();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel this absence."); }
    finally { setBusy(false); }
  }

  function applyConflictFilters(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPage(1);
    setAppliedCategory(category.trim());
    setCalendarRole(roleDraft.trim());
    if (search.trim() !== appliedSearch) setDayKey(undefined);
    setAppliedSearch(search.trim());
    setConflictRevision(current => current + 1);
  }

  const validConflictRange = Boolean(from && to && from <= to);
  const pageDuties = distinctDuties(conflicts);
  const exportLabel = {
    en: "Affected duties on this page", de: "Betroffene Dienste auf dieser Seite",
    fr: "Services concernés sur cette page", it: "Incarichi interessati in questa pagina"
  }[getActiveLanguage()];
  function exportDuties(duties: DutyRow[], scope: string) {
    downloadServiceCsv("absence-duties-" + from + "-to-" + to + "-" + scope + ".csv", [
      ["Date", "Time", "Time zone", "Event", "Location", "Room", "Position number", "Role", "Category", "Person", "Response"],
      ...duties.map(row => [row.eventDate, conflictTime(row), department.timeZone, row.eventTitle,
        row.location ?? "", row.room ?? "", row.roleNumber ?? "", row.role, row.category ?? "", row.personName, row.responseStatus])
    ]);
  }

  return <main className="event-absences">
    <header className="event-absences-header"><div><span className="event-absences-eyebrow">VOLUNTEER AVAILABILITY</span><h1>Absences</h1><p>Record dates when you are unavailable so event managers can see role conflicts.</p></div><span className="event-absences-icon"><CalendarOff size={22} /></span></header>
    {error && <div className="event-absences-message is-error" role="alert">{error}</div>}
    {notice && <div className="event-absences-message is-success" role="status">{notice}</div>}
    <div className="event-absences-layout">
      <section className="event-absences-panel">
        <h2>{editingId ? <><Pencil size={17} /> Edit absence</> : <><Plus size={17} /> Add an absence</>}</h2>
        <form onSubmit={(event) => void submit(event)} className="event-absences-form">
          <fieldset className="event-absences-form-fields" disabled={busy}>
          <AbsenceDateReasonFields draft={draft} onChange={setDraft} startDate={startDate} />
          <label>Private note<textarea maxLength={1000} rows={3} value={privateNote} onChange={(event) => setPrivateNote(event.target.value)} placeholder="Optional details" /></label>
          <div className="event-absence-actions">
            <button className="button button-primary" type="submit"><CalendarDays size={15} /> Save absence</button>
            {editingId && <button className="button button-secondary" type="button" onClick={stopEditing}>Cancel editing</button>}
          </div>
          </fieldset>
        </form>
      </section>
      <section className="event-absences-panel">
        <h2><CalendarDays size={17} /> My absence history</h2>
        {loading ? <p className="event-absences-empty">Loading your dates…</p> : absences.length ? <div className="event-absence-list">{absences.map((absence) => <article key={absence.id} className={`event-absence-card ${absence.status}`}><div><strong>{absence.startsOn === absence.endsOn ? absence.startsOn : `${absence.startsOn} – ${absence.endsOn}`}</strong><span>{reasons[absence.reason]} · {absence.status === "active" ? "Active" : "Cancelled"}</span>{absence.privateNote && <p>{absence.privateNote}</p>}</div>{absence.status === "active" && <div className="event-absence-actions">
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => edit(absence)}><Pencil size={14} /> Edit</button>
          <button className="event-absence-cancel" type="button" disabled={busy} onClick={() => void cancel(absence)}><RotateCcw size={14} /> Cancel</button>
        </div>}</article>)}</div> : <p className="event-absences-empty">You have not recorded any unavailable dates.</p>}
      </section>
    </div>
    {canManage && absenceEvent && onNavigateEntity && <button type="button" className="button button-secondary"
      onClick={() => onNavigateEntity("event", absenceEvent.id)}>
      ← <span data-no-translate>{absenceEvent.title} · {formatUserDate(absenceEvent.eventDate)}</span>
    </button>}
    {canManage && <TeamAbsenceCalendar onOpenEventRole={onOpenEventRole} eventId={absenceEvent?.id} initialDate={absenceEvent?.eventDate} departmentId={departmentId} timeZone={department.timeZone} revision={conflictRevision}
      onConflicts={(start, end, team, person, eventOnly, key, role, response) => {
        setCalendarResponse(response ?? "");
        setRoleDraft(role ?? "");
        setCalendarRole(role ?? "");
        setDayKey(key);
        setOnlyEvent(eventOnly);
        setFrom(start); setTo(end); setCategory(team); setAppliedCategory(team);
        setSearch(person); setAppliedSearch(person); setPage(1); setCalendarScope(true);
        conflictPanel.current?.focus();
        conflictPanel.current?.scrollIntoView({ block: "start" });
      }} />}
    {canManage && <StaffAbsencePanel timeZone={department.timeZone} departmentId={departmentId} csrfToken={csrfToken}
      onChanged={() => {
        setConflictRevision(current => current + 1);
        void loadMine().catch(cause => setError(cause instanceof Error ? cause.message : "Could not load absences."));
      }} />}
    {canManage && <section ref={conflictPanel} tabIndex={-1} className="event-absences-panel event-absence-conflicts">
      {calendarRole && <p><span data-no-translate>{calendarRole}</span>{" "}
        <button className="button button-secondary" type="button" onClick={() => { setCalendarRole(""); setRoleDraft(""); setPage(1); }}>
          {{en:"Show all roles", de:"Alle Dienste anzeigen", fr:"Afficher tous les rôles", it:"Mostra tutti i ruoli"}[getActiveLanguage()]}
        </button>
      </p>}
      {dayKey && <p role="status">{{
        en: "Selected calendar person only", de: "Nur die ausgewählte Person im Kalender",
        fr: "Uniquement la personne sélectionnée dans le calendrier", it: "Solo la persona selezionata nel calendario",
      }[getActiveLanguage()]}</p>}
      {calendarScope && <p role="status">{{
        en: "Calendar view · Person search only, declined duties excluded",
        de: "Kalenderansicht · Nur Personensuche, abgelehnte Dienste ausgeblendet",
        fr: "Vue calendrier · Recherche par personne, services refusés exclus",
        it: "Vista calendario · Ricerca per persona, incarichi rifiutati esclusi",
      }[getActiveLanguage()]} <button type="button" className="button button-secondary"
        onClick={() => { setCalendarScope(false); setCalendarResponse(""); setCalendarRole(""); setRoleDraft(""); setDayKey(undefined); setPage(1); }}>
        {{ en: "Use general search", de: "Allgemeine Suche", fr: "Recherche générale", it: "Ricerca generale" }[getActiveLanguage()]}
      </button></p>}
      <div className="event-conflict-heading"><div><h2><AlertTriangle size={17} /> Assigned volunteers unavailable</h2><p>This view identifies assignments that overlap an active absence. It never changes the roster.</p></div><form className="event-absences-range" onSubmit={applyConflictFilters}>
        {absenceEvent && <label><input type="checkbox" checked={onlyEvent} onChange={e => {
          setPage(1); setOnlyEvent(e.target.checked);
          if (e.target.checked) { if (from !== absenceEvent.eventDate) setDayKey(undefined); setFrom(absenceEvent.eventDate); setTo(absenceEvent.eventDate); }
        }} />{{ en: "Only this event", de: "Nur dieser Anlass", fr: "Cet événement uniquement", it: "Solo questo evento" }[getActiveLanguage()]}
          {" · "}<span data-no-translate>{absenceEvent.title}</span></label>}
        <label>From<input type="date" disabled={onlyEvent} required value={from} onChange={event => { setPage(1); setDayKey(undefined); setFrom(event.target.value); }} /></label>
        <label>To<input type="date" disabled={onlyEvent} required min={from} value={to} onChange={event => { setPage(1); setDayKey(undefined); setTo(event.target.value); }} /></label>
        <label>Role category<input type="search" list="absence-role-categories" maxLength={80} placeholder="All categories" value={category} onChange={event => setCategory(event.target.value)} /></label>
        <label>{{ en: "Exact role", de: "Genauer Dienstname", fr: "Rôle exact", it: "Ruolo esatto" }[getActiveLanguage()]}
          <input type="search" maxLength={160} value={roleDraft} onChange={event => setRoleDraft(event.target.value)} /></label>
        <DutyResponseFilter value={calendarResponse} onChange={next => { setPage(1); setCalendarResponse(next); }} />
        <label>Search conflicts<input type="search" maxLength={120} placeholder={calendarScope ? undefined : "Person, event, role, venue or room"} value={search} onChange={event => setSearch(event.target.value)} /></label>
        <datalist id="absence-role-categories">{categories.map(name => <option key={name} value={name} />)}</datalist>
        <button className="button button-secondary" type="submit" disabled={conflictsLoading && validConflictRange}>Apply filters</button>
      </form></div>
      {validConflictRange && !conflictsLoading && !conflictsError && pageDuties.length > 0 &&
        <><button type="button" className="button button-secondary absence-duties-csv" onClick={() => exportDuties(pageDuties, "page-" + page)}>
          {exportLabel} · CSV ({pageDuties.length})
        </button>
        <AllConflictDuties open={onOpenEventRole} key={conflictQuery + ":" + conflictRevision}
          query={conflictQuery} headers={headers} save={rows => exportDuties(rows, "all")} timeZone={department.timeZone}
          refresh={() => { setPage(1); setConflictRevision(current => current + 1); }} /></>}
      {validConflictRange && conflictsError && <p className="event-absences-message is-error" role="alert">{conflictsError}</p>}
      {validConflictRange && conflictsLoading && <p role="status">Loading staffing conflicts…</p>}
      {!validConflictRange ? <p className="event-absences-empty">Choose a valid date range.</p> : conflicts.length ? <div className="event-conflict-table-wrap"><table><thead><tr><th>Date</th><th>Event</th><th>Role</th><th>Category</th><th>Person</th><th>Response</th>{calendarScope ? <th>Unavailable · Reason</th> : <><th>Unavailable</th><th>Reason</th></>}</tr></thead><tbody>{conflicts.map((conflict) => <tr key={`${conflict.eventId}:${conflict.roleNumber ?? conflict.role}:${conflict.contactId}:${conflict.absenceId}`}><td>{formatUserDate(conflict.eventDate)}
        <div>{conflictTime(conflict)}</div>
      </td><td>{onNavigateEntity ? <button className="button button-quiet" type="button" onClick={() => onNavigateEntity("event", conflict.eventId)}>{conflict.eventTitle}</button> : conflict.eventTitle}
        <div data-no-translate>{[conflict.location, conflict.room].filter(Boolean).join(" · ")}</div>
      </td><td><DutyLink row={conflict} open={onOpenEventRole} /></td><td>{conflict.category || "—"}</td><td>{conflict.personName}</td><td>{conflict.responseStatus}</td>{calendarScope ? <td>
        {(conflict.periods?.length ? conflict.periods : [conflict]).map((period, index) =>
          <div key={index}>{periodLabel(period, time)}{period.reason && <> · {reasons[period.reason]}</>}</div>)}
      </td> : <><td>{periodLabel(conflict, time)}</td><td>{conflict.reason ? reasons[conflict.reason] : "—"}</td></>}</tr>)}</tbody></table></div> : !conflictsLoading && !conflictsError && <p className="event-absences-empty">No assigned role conflicts match these filters.</p>}
      {validConflictRange && (page > 1 || hasMoreConflicts) && <nav className="event-absence-actions" aria-label="Conflict pages">
        <button className="button button-secondary" type="button" disabled={conflictsLoading || page === 1} onClick={() => setPage(current => current - 1)}>Previous</button>
        <span>Page {page}</span>
        <button className="button button-secondary" type="button" disabled={conflictsLoading || !hasMoreConflicts} onClick={() => setPage(current => current + 1)}>Next</button>
      </nav>}
    </section>}
  </main>;
}
