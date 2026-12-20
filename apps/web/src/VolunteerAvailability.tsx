import { MarkedAvailabilityScan } from "./MarkedAvailabilityScan";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";
import type { ServiceEvent } from "@smart-church/contracts";
import { useEffect, useRef, useState, type FormEvent } from "react";

type Range = { startsOn: string; endsOn: string };
type Row = Range & { id: string; startsAt?: string; endsAt?: string; startsAtUtc?: string; endsAtUtc?: string };
type Translate = (message: string) => string;
const endpoint = "/api/events/volunteer-absences";
const empty = { startsOn: "", endsOn: "" };

function ChurchToolsAbsenceConsent({ departmentId, csrfToken, t }: { departmentId: string; csrfToken: string; t: Translate }) {
  const consentEndpoint = `${endpoint}/churchtools-consent`;
  const [available, setAvailable] = useState(false);
  const [current, setCurrent] = useState<Range | null>(null);
  const [draft, setDraft] = useState<Range>(empty);
  const [allowTimed, setAllowTimed] = useState(false);
  const [grantedTimed, setGrantedTimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    void fetch(consentEndpoint, { signal: controller.signal, headers: { "x-department-id": departmentId } }).then(async (response) => {
      const result = await response.json() as { available: boolean; range: Range | null; allowTimed: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load ChurchTools import permission.");
      if (controller.signal.aborted) return;
      setAvailable(result.available);
      setCurrent(result.range);
      setDraft(result.range ?? empty);
      setAllowTimed(result.allowTimed);
      setGrantedTimed(result.allowTimed);
    }).catch((failure: unknown) => {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : "Could not load ChurchTools import permission.");
    });
    return () => controller.abort();
  }, [consentEndpoint, departmentId]);

  async function update(grant: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(consentEndpoint, {
        method: grant ? "PUT" : "DELETE", headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(grant ? { "Content-Type": "application/json" } : {}) },
        ...(grant ? { body: JSON.stringify({ ...draft, allowTimed }) } : {}),
      });
      const result = await response.json() as { range: Range | null; allowTimed: boolean; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save ChurchTools import permission.");
      setCurrent(result.range);
      setDraft(result.range ?? empty);
      setAllowTimed(result.allowTimed);
      setGrantedTimed(result.allowTimed);
    } catch (failure) { setError(failure instanceof Error ? failure.message : "Could not save ChurchTools import permission."); }
    finally { setBusy(false); }
  }
  if (!available) return error ? <p role="alert">{t(error)}</p> : null;
  return <section>
    <h3>{t("ChurchTools absence import permission")}</h3>
    <p>{t("Allow a site administrator to copy your all-day ChurchTools absences for these dates. You can also choose to share timed absences in this range.")}</p>
    {current && <p role="status">{t("Permission active")} · {current.startsOn} – {current.endsOn}{grantedTimed && ` · ${t("Includes timed absences")}`}</p>}
    <form onSubmit={(event) => { event.preventDefault(); void update(true); }}>
      <fieldset disabled={busy}>
        <div className="form-row">
          <label>{t("First allowed day")}<input type="date" required value={draft.startsOn} max={draft.endsOn || undefined}
            onChange={(event) => setDraft({ ...draft, startsOn: event.target.value })} /></label>
          <label>{t("Last allowed day")}<input type="date" required value={draft.endsOn} min={draft.startsOn || undefined}
            onChange={(event) => setDraft({ ...draft, endsOn: event.target.value })} /></label>
        </div>
        <label><input type="checkbox" checked={allowTimed} onChange={(event) => setAllowTimed(event.target.checked)} />
          {t("Include timed absences in this location’s time zone. The administrator can review the exact start and end times.")}</label>
        <button type="submit" className="button button-secondary">{t("Allow date import")}</button>
        {current && <button type="button" className="button button-secondary" onClick={() => void update(false)}>{t("Revoke permission")}</button>}
      </fieldset>
    </form>
    {error && <p role="alert">{t(error)}</p>}
  </section>;
}

export function VolunteerAvailability({ departmentId, csrfToken, t, onChanged }: {
  departmentId: string; csrfToken: string; t: Translate; onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [linked, setLinked] = useState<boolean | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [draft, setDraft] = useState<Range>(empty);
  const [timeZone, setTimeZone] = useState<string | null>(null);
  const [timed, setTimed] = useState(false);
  const [clock, setClock] = useState({ startsAt: "", endsAt: "" });
  const [editing, setEditing] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    void fetch(endpoint, { signal: controller.signal, headers: { "x-department-id": departmentId } }).then(async (response) => {
      const result = await response.json() as { linked: boolean; timeZone: string | null; rows: Row[]; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not load volunteer availability.");
      setLinked(result.linked);
      setTimeZone(result.timeZone);
      setRows(result.rows);
    }).catch((cause: unknown) => {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load volunteer availability.");
    });
    return () => controller.abort();
  }, [departmentId, open]);

  function stopEditing() { setEditing(""); setDraft(empty); setTimed(false); setClock({ startsAt: "", endsAt: "" }); }
  async function mutate(method: "POST" | "PUT" | "DELETE", id?: string) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(id ? `${endpoint}/${id}` : endpoint, {
        method, headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(method === "DELETE" ? {} : { "Content-Type": "application/json" }) },
        ...(method === "DELETE" ? {} : { body: JSON.stringify(timed ? clock : draft) }),
      });
      const result = await response.json() as Row & { error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not save volunteer availability.");
      setRows((current) => method === "DELETE" ? current.filter((row) => row.id !== id)
        : [...current.filter((row) => row.id !== result.id), result].sort((a, b) => a.startsOn.localeCompare(b.startsOn)));
      stopEditing();
      onChanged?.();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not save volunteer availability."); }
    finally { setBusy(false); }
  }
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void mutate(editing ? "PUT" : "POST", editing || undefined);
  }
  return <details className="directory-card" onToggle={(event) => { setError(""); setOpen(event.currentTarget.open); }}>
    <summary>{t("My volunteer availability")}</summary>
    {open && <>
      <p>{t("Record all-day or timed absences. Event managers see an availability warning if you are already assigned to an overlapping event.")}</p>
      {linked === null && !error && <p role="status">{t("Loading availability…")}</p>}
      {linked === false && <p>{t("Link your account to a People record at this location to use volunteer availability.")}</p>}
      {linked && <>
        {rows.length ? <ul>{rows.map((row) => <li key={row.id}>
          <span title={row.startsAtUtc && row.endsAtUtc ? `${row.startsAtUtc} – ${row.endsAtUtc}` : undefined}>{row.startsAt && row.endsAt ? `${row.startsAt.replace("T", " ")} – ${row.endsAt.replace("T", " ")}`
            : row.startsOn + (row.endsOn !== row.startsOn ? ` – ${row.endsOn}` : "")}</span>{" "}
          <button type="button" className="button button-secondary" disabled={busy}
            onClick={() => {
              setEditing(row.id);
              setDraft({ startsOn: row.startsOn, endsOn: row.endsOn });
              setTimed(!!row.startsAt);
              setClock({ startsAt: row.startsAt ?? "", endsAt: row.endsAt ?? "" });
            }}>{t("Edit absence")}</button>{" "}
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => void mutate("DELETE", row.id)}>{t("Remove absence")}</button>
        </li>)}</ul> : <p>{t("No absences recorded.")}</p>}
        <form onSubmit={save}>
          <fieldset disabled={busy}>
            <label>{t("Absence type")}<select value={timed ? "time" : "days"} onChange={(event) => setTimed(event.target.value === "time")}>
              <option value="days">{t("All day")}</option><option value="time" disabled={!timeZone}>{t("Timed")}</option>
            </select></label>
            {timed ? <>
              <p>{timeZone} · {t("New times in a repeated clock hour use the later occurrence.")}</p>
              <div className="form-row">
                <label>{t("Starts at")}<input type="datetime-local" step="1" required value={clock.startsAt}
                  onChange={(event) => setClock({ ...clock, startsAt: event.target.value })} /></label>
                <label>{t("Ends at")}<input type="datetime-local" step="1" required value={clock.endsAt}
                  onChange={(event) => setClock({ ...clock, endsAt: event.target.value })} /></label>
              </div>
            </> : <div className="form-row">
              <label>{t("First day")}<input type="date" required value={draft.startsOn} max={draft.endsOn || undefined}
                onChange={(event) => setDraft({ ...draft, startsOn: event.target.value })} /></label>
              <label>{t("Last day (inclusive)")}<input type="date" required value={draft.endsOn} min={draft.startsOn || undefined}
                onChange={(event) => setDraft({ ...draft, endsOn: event.target.value })} /></label>
            </div>}
            <button type="submit" className="button button-primary">{t(editing ? "Save absence" : "Add absence")}</button>
            {editing && <button type="button" className="button button-secondary" onClick={stopEditing}>{t("Cancel editing")}</button>}
          </fieldset>
        </form>
        <ChurchToolsAbsenceConsent departmentId={departmentId} csrfToken={csrfToken} t={t} />
      </>}
      {error && <p role="alert">{t(error)}</p>}
    </>}
  </details>;
}

type ReviewProps = {
  onReload: (signal: AbortSignal) => Promise<void>;
  departmentId: string;
  schedule: readonly ServiceEvent[];
  onOpenSlot: (event: ServiceEvent, index: number) => void;
  t: Translate;
};

export function MarkedAvailabilityReview({ marked, ...props }: ReviewProps & { marked: ReadonlySet<string> }) {
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const [revision, setRevision] = useState(0);
  const [title, previous, next, refresh, omitted] = {
    en: ["Check marked rosters", "Previous", "Next", "Check this page again", "Cancelled or unavailable"],
    de: ["Markierte Dienstpläne prüfen", "Zurück", "Weiter", "Seite erneut prüfen", "Abgesagt oder nicht verfügbar"],
    fr: ["Vérifier les plannings sélectionnés", "Précédent", "Suivant", "Revérifier cette page", "Annulés ou indisponibles"],
    it: ["Verifica i turni selezionati", "Precedente", "Avanti", "Ricontrolla la pagina", "Annullati o non disponibili"],
  }[getActiveLanguage()];
  const selected = props.schedule.filter(row => marked.has(row.id) && !row.cancelledAt)
    .sort((a, b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime));
  const count = Math.ceil(selected.length / 5);
  const active = Math.max(0, Math.min(page, count - 1));
  return <details className="event-multi-staffing" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>{title} · {selected.length}</summary>
    {open && <>
      {marked.size > selected.length && <p>{omitted} · {marked.size - selected.length}</p>}
      {count > 1 && <MarkedAvailabilityScan onOpenSlot={props.onOpenSlot} departmentId={props.departmentId} selected={selected}
        key={JSON.stringify(selected.map(event => [event.id, event.rosterRevision, event.eventDate, event.startTime, event.endTime,
          event.isAllDay, event.positions?.map(slot => [slot.name, slot.contactId, slot.responseStatus ?? slot.sourceResponseStatus])]))}
        review={index => { setPage(Math.floor(index / 5)); setRevision(n => n + 1); }} />}
      {count > 0 && <div className="event-actions">
        {count > 1 && <>
          <button className="button button-quiet" type="button" disabled={!active} onClick={() => setPage(active - 1)}>{previous}</button>
          <span aria-live="polite">{active + 1} / {count}</span>
          <button className="button button-quiet" type="button" disabled={active + 1 >= count} onClick={() => setPage(active + 1)}>{next}</button>
        </>}
        <button className="button button-quiet" type="button" onClick={() => setRevision(n => n + 1)}>{refresh}</button>
      </div>}
      {selected.slice(active * 5, active * 5 + 5).map(event =>
        <article key={event.id + ":" + revision}>
          <h3>{formatUserDate(event.eventDate)} {event.isAllDay ? props.t("All day") : event.startTime?.slice(0, 5)}
            {" · "}<span data-no-translate>{event.title}</span></h3>
          <EventVolunteerAvailabilityWarning {...props} event={event} review />
        </article>)}
    </>}
  </details>;
}

export function EventVolunteerAvailabilityWarning({ departmentId, event, schedule, onOpenSlot, onReload, t, review }: ReviewProps & {
  event: ServiceEvent; review?: boolean;
}) {
  const [unverified, setUnverified] = useState(false);
  const [stale, setStale] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [loading, setLoading] = useState(true);
  const eventId = event.id;
  const [retry, setRetry] = useState(0);
  const [incomplete, setIncomplete] = useState(false);
  const [conflicts, setConflicts] = useState<Array<{ positionIndex: number; name: string; contactId?: string; absent?: boolean; overlap?: boolean;
    duties?: { eventId: string; positionIndex: number; name: string }[] }>>([]);
  useEffect(() => {
    const controller = new AbortController();
    setStale(false);
    setUnverified(false);
    setConflicts([]);
    setLoading(true);
    setIncomplete(false);
    void fetch(`/api/events/${eventId}/volunteer-conflicts`, { signal: controller.signal, headers: { "x-department-id": departmentId } })
      .then(async (response) => {
        if (controller.signal.aborted) return;
        if (!response.ok) return setIncomplete(true);
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (event.rosterRevision && data?.rosterRevision && event.rosterRevision !== data.rosterRevision) return setStale(true);
        if (!Array.isArray(data?.conflicts)) return setIncomplete(true);
        const valid = data.conflicts.filter((item: { positionIndex?: number; name?: string } | null) =>
          item && typeof item.name === "string" && typeof item.positionIndex === "number"
          && Number.isSafeInteger(item.positionIndex) && item.positionIndex >= 0);
        setUnverified(data.unverified === true);
        setConflicts(valid);
        setIncomplete(data.incomplete === true || valid.length !== data.conflicts.length);
      }).catch(() => { if (!controller.signal.aborted) setIncomplete(true); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [departmentId, eventId, event, retry]);
  const [warning, tryAgain] = {
    en: ["Some availability checks could not be completed.", "Check availability again"],
    de: ["Die Verfügbarkeit konnte nicht vollständig geprüft werden.", "Verfügbarkeit erneut prüfen"],
    fr: ["La disponibilité n’a pas pu être entièrement vérifiée.", "Revérifier la disponibilité"],
    it: ["Non è stato possibile verificare tutte le disponibilità.", "Ricontrolla disponibilità"],
  }[getActiveLanguage()];
  const [away, overlap] = {
    en: ["Absent", "Overlapping duty"],
    de: ["Abwesend", "Überschneidung mit anderem Dienst"],
    fr: ["Absence", "Autre service en même temps"],
    it: ["Assenza", "Turno sovrapposto"],
  }[getActiveLanguage()];
  const refreshController = useRef<AbortController | null>(null);
  useEffect(() => () => refreshController.current?.abort(), []);
  if (stale) {
    const [message, refresh] = {
      en: ["This event changed. Reload the roster to check availability.", "Reload roster"],
      de: ["Der Anlass wurde geändert. Für die Prüfung den Dienstplan neu laden.", "Dienstplan neu laden"],
      fr: ["Cet événement a changé. Rechargez le planning pour vérifier les disponibilités.", "Recharger le planning"],
      it: ["Evento modificato. Ricarica i turni per verificare le disponibilità.", "Ricarica turni"],
    }[getActiveLanguage()];
    return <p role="status">{message} <button type="button" disabled={refreshing} className="button button-quiet"
      onClick={() => {
        setRefreshing(true);
        refreshController.current = new AbortController();
        void onReload(refreshController.current.signal).finally(() => setRefreshing(false));
      }}>{refresh}</button></p>;
  }
  if (review && (loading || (!incomplete && !unverified && !conflicts.length))) {
    const [checking, clear] = {
      en: ["Checking availability…", "No conflicts found"],
      de: ["Verfügbarkeit wird geprüft…", "Keine Konflikte gefunden"],
      fr: ["Vérification des disponibilités…", "Aucun conflit détecté"],
      it: ["Verifica in corso…", "Nessun conflitto rilevato"],
    }[getActiveLanguage()];
    return <p role="status">{loading ? checking : clear}</p>;
  }
  const limited = {
    en: "Some assignments have no visible linked contact. Their availability could not be checked.",
    de: "Bei einigen Diensten ist kein verknüpfter Kontakt sichtbar. Ihre Verfügbarkeit konnte nicht geprüft werden.",
    fr: "Certaines affectations n’ont pas de contact lié visible. Leur disponibilité n’a pas pu être vérifiée.",
    it: "Alcuni incarichi non hanno un contatto collegato visibile. Non è stato possibile verificarne la disponibilità.",
  }[getActiveLanguage()];
  return incomplete || unverified || conflicts.length ? <section className="event-details-section">
    <h3>{t("Volunteer availability conflicts")}</h3>
    {unverified && <p role="status">{limited}</p>}
    {incomplete && <p role="status">{warning} <button type="button" className="button button-quiet"
      onClick={() => { setIncomplete(false); setRetry(value => value + 1); }}>{tryAgain}</button></p>}
    <ul>{conflicts.map(({ positionIndex, name, contactId, absent: isAway, overlap: doubleBooked, duties }) => {
      const slot = event.positions?.[positionIndex];
      const label = <><span data-no-translate>{name}</span> · {t("slot")} {positionIndex + 1}
        {isAway === true && <> · {away}</>}{doubleBooked === true && <> · {overlap}</>}</>;
      const current = contactId && slot?.contactId === contactId && slot.name === name;
      return <li key={positionIndex}>{current
        ? <button type="button" className="button button-quiet" onClick={() => onOpenSlot(event, positionIndex)}>{label}</button>
        : label}
        {current && doubleBooked === true && Array.isArray(duties) && duties.map(duty => {
          if (!duty || !Number.isSafeInteger(duty.positionIndex) || duty.positionIndex < 0 || duty.eventId === eventId) return null;
          const other = schedule.find(item => item.id === duty.eventId && !item.cancelledAt);
          const role = other?.positions?.[duty.positionIndex];
          if (!other || !role || role.contactId !== contactId || role.name !== duty.name) return null;
          return <div key={other.id + ":" + duty.positionIndex}>
            <button type="button" className="button button-quiet" onClick={() => onOpenSlot(other, duty.positionIndex)}>
              {formatUserDate(other.eventDate)} {other.isAllDay ? t("All day") : other.startTime?.slice(0, 5)}
              {" · "}<span data-no-translate>{other.title} · {role.name}</span> · {t("slot")} {duty.positionIndex + 1}
            </button>
          </div>;
        })}
      </li>;
    })}</ul>
  </section> : null;
}
