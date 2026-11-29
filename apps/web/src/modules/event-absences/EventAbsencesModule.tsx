import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, CalendarDays, CalendarOff, Pencil, Plus, RotateCcw } from "lucide-react";
import type { ModuleContext } from "../../module-registry";
import "./event-absences.css";

type Reason = "holiday" | "illness" | "family" | "work" | "other";
type Absence = { id: string; startsOn: string; endsOn: string; reason: Reason; privateNote: string; status: "active" | "cancelled"; createdAt: string; cancelledAt: string | null };
type RoleConflict = { eventId: string; eventDate: string; eventTitle: string; role: string; category?: string | null; roleNumber?: number; contactId: string; personName: string; responseStatus: string; absenceId: string; absenceStartsOn: string; absenceEndsOn: string; absenceStartsAtUtc?: string | null; absenceEndsAtUtc?: string | null; reason: Reason | null };
const reasons: Record<Reason, string> = { holiday: "Holiday", illness: "Illness", family: "Family", work: "Work", other: "Other" };
const isoDay = (value: Date) => value.toISOString().slice(0, 10);

export function EventAbsencesModule(context: ModuleContext) {
  return <EventAbsencesPanel key={context.departmentId} {...context} />;
}

function EventAbsencesPanel({ department, departmentId, csrfToken, onNavigateEntity }: ModuleContext) {
  const [absences, setAbsences] = useState<Absence[]>([]);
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
  const [from, setFrom] = useState(isoDay(new Date()));
  const [to, setTo] = useState(isoDay(new Date(Date.now() + 60 * 86_400_000)));
  const [startsOn, setStartsOn] = useState(isoDay(new Date()));
  const [endsOn, setEndsOn] = useState(isoDay(new Date()));
  const [reason, setReason] = useState<Reason>("holiday");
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

  useEffect(() => {
    if (!canManage || !from || !to || from > to) return;
    const controller = new AbortController();
    setConflictsLoading(true);
    setConflictsError("");
    const parameters = new URLSearchParams({ from, to, page: String(page),
      ...(appliedCategory ? { category: appliedCategory } : {}), ...(appliedSearch ? { q: appliedSearch } : {}) });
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
  }, [appliedCategory, appliedSearch, canManage, conflictRevision, from, headers, page, to]);

  function stopEditing() {
    setEditingId("");
    const today = isoDay(new Date());
    setStartsOn(today);
    setEndsOn(today);
    setReason("holiday");
    setPrivateNote("");
  }

  function edit(absence: Absence) {
    setEditingId(absence.id);
    setStartsOn(absence.startsOn);
    setEndsOn(absence.endsOn);
    setReason(absence.reason);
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
        body: JSON.stringify({ startsOn, endsOn, reason, privateNote }),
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
    setAppliedSearch(search.trim());
    setConflictRevision(current => current + 1);
  }

  const validConflictRange = Boolean(from && to && from <= to);

  return <main className="event-absences">
    <header className="event-absences-header"><div><span className="event-absences-eyebrow">VOLUNTEER AVAILABILITY</span><h1>Absences</h1><p>Record dates when you are unavailable so event managers can see role conflicts.</p></div><span className="event-absences-icon"><CalendarOff size={22} /></span></header>
    {error && <div className="event-absences-message is-error" role="alert">{error}</div>}
    {notice && <div className="event-absences-message is-success" role="status">{notice}</div>}
    <div className="event-absences-layout">
      <section className="event-absences-panel">
        <h2>{editingId ? <><Pencil size={17} /> Edit absence</> : <><Plus size={17} /> Add an absence</>}</h2>
        <form onSubmit={(event) => void submit(event)} className="event-absences-form">
          <fieldset className="event-absences-form-fields" disabled={busy}>
          <div className="event-absences-date-grid"><label>From<input ref={startDate} type="date" required value={startsOn} onChange={(event) => { setStartsOn(event.target.value); if (endsOn < event.target.value) setEndsOn(event.target.value); }} /></label><label>Through<input type="date" min={startsOn} required value={endsOn} onChange={(event) => setEndsOn(event.target.value)} /></label></div>
          <label>Reason<select value={reason} onChange={(event) => setReason(event.target.value as Reason)}>{Object.entries(reasons).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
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
    {canManage && <section className="event-absences-panel event-absence-conflicts">
      <div className="event-conflict-heading"><div><h2><AlertTriangle size={17} /> Assigned volunteers unavailable</h2><p>This view identifies assignments that overlap an active absence. It never changes the roster.</p></div><form className="event-absences-range" onSubmit={applyConflictFilters}>
        <label>From<input type="date" required value={from} onChange={event => { setPage(1); setFrom(event.target.value); }} /></label>
        <label>To<input type="date" required min={from} value={to} onChange={event => { setPage(1); setTo(event.target.value); }} /></label>
        <label>Role category<input type="search" list="absence-role-categories" maxLength={80} placeholder="All categories" value={category} onChange={event => setCategory(event.target.value)} /></label>
        <label>Search conflicts<input type="search" maxLength={120} placeholder="Person, event or role" value={search} onChange={event => setSearch(event.target.value)} /></label>
        <datalist id="absence-role-categories">{categories.map(name => <option key={name} value={name} />)}</datalist>
        <button className="button button-secondary" type="submit" disabled={conflictsLoading && validConflictRange}>Apply filters</button>
      </form></div>
      {validConflictRange && conflictsError && <p className="event-absences-message is-error" role="alert">{conflictsError}</p>}
      {validConflictRange && conflictsLoading && <p role="status">Loading staffing conflicts…</p>}
      {!validConflictRange ? <p className="event-absences-empty">Choose a valid date range.</p> : conflicts.length ? <div className="event-conflict-table-wrap"><table><thead><tr><th>Date</th><th>Event</th><th>Role</th><th>Category</th><th>Person</th><th>Response</th><th>Unavailable</th><th>Reason</th></tr></thead><tbody>{conflicts.map((conflict) => <tr key={`${conflict.eventId}:${conflict.roleNumber ?? conflict.role}:${conflict.contactId}:${conflict.absenceId}`}><td>{conflict.eventDate}</td><td>{onNavigateEntity ? <button className="button button-quiet" type="button" onClick={() => onNavigateEntity("event", conflict.eventId)}>{conflict.eventTitle}</button> : conflict.eventTitle}</td><td>{conflict.role}</td><td>{conflict.category || "—"}</td><td>{conflict.personName}</td><td>{conflict.responseStatus}</td><td>{conflict.absenceStartsAtUtc && conflict.absenceEndsAtUtc ? time.formatRange(new Date(conflict.absenceStartsAtUtc), new Date(conflict.absenceEndsAtUtc)) : conflict.absenceStartsOn + " – " + conflict.absenceEndsOn}</td><td>{conflict.reason ? reasons[conflict.reason] : "—"}</td></tr>)}</tbody></table></div> : !conflictsLoading && !conflictsError && <p className="event-absences-empty">No assigned role conflicts match these filters.</p>}
      {validConflictRange && (page > 1 || hasMoreConflicts) && <nav className="event-absence-actions" aria-label="Conflict pages">
        <button className="button button-secondary" type="button" disabled={conflictsLoading || page === 1} onClick={() => setPage(current => current - 1)}>Previous</button>
        <span>Page {page}</span>
        <button className="button button-secondary" type="button" disabled={conflictsLoading || !hasMoreConflicts} onClick={() => setPage(current => current + 1)}>Next</button>
      </nav>}
    </section>}
  </main>;
}
