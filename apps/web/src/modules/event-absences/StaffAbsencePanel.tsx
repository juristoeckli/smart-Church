import { useEffect, useState, type FormEvent } from "react";
import { CalendarDays, Pencil, RotateCcw } from "lucide-react";
import { AbsenceDateReasonFields, absenceReasons, newAbsenceDraft, type AbsenceDraft, type AbsenceRecord } from "./AbsenceDateReasonFields";

type Person = { id: string; displayName: string };
const peoplePath = "/api/modules/event-absences/people";

export function StaffAbsencePanel({ timeZone, departmentId, csrfToken, onChanged }: {
  timeZone: string; departmentId: string; csrfToken: string; onChanged: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [result, setResult] = useState<{ query: string; people: Person[] }>();
  const [person, setPerson] = useState<Person>();
  const [absences, setAbsences] = useState<AbsenceRecord[]>();
  const [revision, setRevision] = useState(0);
  const [draft, setDraft] = useState(() => newAbsenceDraft(timeZone));
  const [editingId, setEditingId] = useState("");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState("");
  const search = query.trim();
  const path = person ? `${peoplePath}/${encodeURIComponent(person.id)}/absences` : "";

  useEffect(() => {
    if (!open || person || search.length < 2) return;
    const controller = new AbortController();
    setLoadError("");
    const timeout = window.setTimeout(() => {
      void fetch(peoplePath + "?" + new URLSearchParams({ q: search }), {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      }).then(async response => {
        const data = await response.json() as { people?: Person[]; error?: string };
        if (!response.ok || !Array.isArray(data.people)) throw new Error(data.error ?? "Could not search for people.");
        if (!controller.signal.aborted) setResult({ query: search, people: data.people });
      }).catch(cause => {
        if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Could not search for people.");
      });
    }, 180);
    return () => { controller.abort(); window.clearTimeout(timeout); };
  }, [departmentId, open, person, search]);

  useEffect(() => {
    if (!open || !path) return;
    const controller = new AbortController();
    setAbsences(undefined);
    setLoadError("");
    void fetch(path, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      const data = await response.json() as { absences?: AbsenceRecord[]; error?: string };
      if (!response.ok || !Array.isArray(data.absences)) throw new Error(data.error ?? "Could not load staff absences.");
      if (!controller.signal.aborted) setAbsences(data.absences);
    }).catch(cause => {
      if (!controller.signal.aborted) setLoadError(cause instanceof Error ? cause.message : "Could not load staff absences.");
    });
    return () => controller.abort();
  }, [departmentId, open, path, revision]);

  function resetEditor() {
    setEditingId("");
    setDraft(newAbsenceDraft(timeZone));
    setActionError("");
  }

  function choosePerson(next?: Person) {
    setPerson(next);
    setQuery("");
    setResult(undefined);
    setAbsences(undefined);
    setLoadError("");
    setNotice("");
    resetEditor();
  }

  async function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!path || busy) return;
    const target = editingId ? `${path}/${encodeURIComponent(editingId)}` : path;
    await mutate(target, editingId ? "PUT" : "POST", editingId ? "Absence updated." : "Absence recorded.", draft);
  }

  async function mutate(target: string, method: "POST" | "PUT", success: string, payload?: AbsenceDraft, resetDraft = true) {
    setBusy(true); setActionError(""); setNotice("");
    try {
      const response = await fetch(target, {
        method,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(payload ? { "content-type": "application/json" } : {}) },
        ...(payload ? { body: JSON.stringify(payload) } : {}),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(data?.error ?? "Could not update this staff absence.");
      }
      if (resetDraft) resetEditor();
      setNotice(success);
      setRevision(current => current + 1);
      onChanged();
    } catch (cause) {
      setActionError(cause instanceof Error ? cause.message : "Could not update this staff absence.");
    } finally { setBusy(false); }
  }

  function cancel(absence: AbsenceRecord) {
    if (!person || busy || !window.confirm(`Cancel the absence for ${person.displayName} from ${absence.startsOn} to ${absence.endsOn}?`)) return;
    void mutate(`/api/modules/event-absences/absences/${encodeURIComponent(absence.id)}/cancel`, "POST", "Absence cancelled.", undefined, editingId === absence.id);
  }

  const people = result?.query === search ? result.people : undefined;
  return <details className="event-absences-panel event-staff-absences" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>Manage absences for someone else</summary>
    {open && <>
      {loadError && <p className="event-absences-message is-error" role="alert">{loadError}</p>}
      {actionError && <p className="event-absences-message is-error" role="alert">{actionError}</p>}
      {notice && <p className="event-absences-message is-success" role="status">{notice}</p>}
      {!person ? <>
        <label>Find a person<input type="search" value={query} maxLength={120} placeholder="Enter at least two characters"
          onChange={event => { setQuery(event.currentTarget.value); setLoadError(""); }} /></label>
        {search.length >= 2 && !people && !loadError && <p role="status">Searching…</p>}
        {people?.length ? <ul className="event-staff-absence-people">
          {people.map(candidate => <li key={candidate.id}><button className="button button-secondary" type="button"
            onClick={() => choosePerson(candidate)}>{candidate.displayName}</button></li>)}
        </ul> : people && <p>No active people match this search.</p>}
      </> : <>
        <div className="event-absence-actions"><h3>{person.displayName}</h3>
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => choosePerson()}>Change person</button>
        </div>
        <div className="event-absences-layout">
          <form className="event-absences-form" onSubmit={update}>
            <h4>{editingId ? "Edit staff absence" : "Record staff absence"}</h4>
            <fieldset className="event-absences-form-fields" disabled={busy}>
              <AbsenceDateReasonFields draft={draft} onChange={setDraft} />
              <div className="event-absence-actions">
                <button className="button button-primary" type="submit"><CalendarDays size={15} /> {editingId ? "Save staff absence" : "Record absence"}</button>
                {editingId && <button className="button button-secondary" type="button" onClick={resetEditor}>Cancel editing</button>}
              </div>
            </fieldset>
          </form>
          <section>
            <h4>Absence history</h4>
            {!absences && !loadError ? <p role="status">Loading absences…</p> : absences?.length ?
              <div className="event-absence-list">{absences.map(absence => <article key={absence.id} className={`event-absence-card ${absence.status}`}>
                <div><strong>{absence.startsOn === absence.endsOn ? absence.startsOn : `${absence.startsOn} – ${absence.endsOn}`}</strong>
                  <span>{absenceReasons[absence.reason]} · {absence.status === "active" ? "Active" : "Cancelled"}</span></div>
                {absence.status === "active" && <div className="event-absence-actions">
                  <button className="button button-secondary" type="button" disabled={busy} onClick={() => {
                    setEditingId(absence.id); setDraft({ startsOn: absence.startsOn, endsOn: absence.endsOn, reason: absence.reason });
                    setActionError(""); setNotice("");
                  }}><Pencil size={14} /> Edit</button>
                  <button className="event-absence-cancel" type="button" disabled={busy} onClick={() => cancel(absence)}>
                    <RotateCcw size={14} /> Cancel
                  </button>
                </div>}
              </article>)}</div> : absences && <p>No absences recorded.</p>}
          </section>
        </div>
      </>}
    </>}
  </details>;
}
