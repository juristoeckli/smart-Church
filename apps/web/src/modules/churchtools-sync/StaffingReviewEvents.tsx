import { useEffect, useRef, useState } from "react";
import { EventStaffingRefresh } from "./EventStaffingRefresh";
import { downloadServiceCsv } from "../../service-exports";
import { formatUserDate } from "../../date-format";
import { getActiveLanguage } from "../../i18n";

type RoleCount = { name: string; category?: string; count: number };
export type ReviewEvent = { id: string; title: string; date: string; time: string; unmatched: number; roles?: RoleCount[] | null };
export type ReviewService = Pick<ReviewEvent, "id" | "date" | "time" | "title">;

export function ReviewServiceLink({ event, onOpenEvent, children }: {
  event: ReviewService; onOpenEvent?: (id: string) => void; children?: React.ReactNode;
}) {
  const label = <span data-no-translate>{formatUserDate(event.date)} {event.time} · {event.title}{children}</span>;
  return onOpenEvent ? <button className="button button-secondary" type="button"
    onClick={() => onOpenEvent(event.id)}>{label}</button> : label;
}

const reviewLabels = {
  en: { total: "Assignments without names", top: "Most frequent roles (up to 20)", exact: "Exact role" },
  de: { total: "Einsätze ohne Namen", top: "Häufigste Rollen (bis zu 20)", exact: "Exakte Rolle" },
  fr: { total: "Affectations sans nom", top: "Rôles les plus fréquents (20 maximum)", exact: "Rôle exact" },
  it: { total: "Incarichi senza nome", top: "Ruoli più frequenti (fino a 20)", exact: "Ruolo esatto" },
};
type Page = { reviewSlots?: number; reviewRoles?: RoleCount[]; reviewEvents?: ReviewEvent[]; reviewTotal?: number };
export const staffingListLabels = {
  en: { title: "Title", date: "Date", search: "Search", clear: "Clear", empty: "No matching events.", previous: "Previous", next: "Next", error: "Could not load events. Try again.", events: "Events" },
  de: { title: "Titel", date: "Datum", search: "Suchen", clear: "Zurücksetzen", empty: "Keine passenden Veranstaltungen.", previous: "Zurück", next: "Weiter", error: "Veranstaltungen konnten nicht geladen werden. Bitte erneut versuchen.", events: "Veranstaltungen" },
  fr: { title: "Titre", date: "Date", search: "Rechercher", clear: "Effacer", empty: "Aucun événement correspondant.", previous: "Précédent", next: "Suivant", error: "Impossible de charger les événements. Réessayez.", events: "Événements" },
  it: { title: "Titolo", date: "Data", search: "Cerca", clear: "Azzera", empty: "Nessun evento trovato.", previous: "Indietro", next: "Avanti", error: "Impossibile caricare gli eventi. Riprova.", events: "Eventi" },
};

const roleLabels = { en: "Role", de: "Dienst", fr: "Rôle", it: "Ruolo" };
const unresolvedLabels = { en: "Events with unresolved assignees", de: "Anlässe mit ungeklärten Zuweisungen", fr: "Événements avec des affectations non résolues", it: "Eventi con assegnazioni non risolte" };

export function StaffingReviewEvents({ unresolved = false, repair, departmentId, initial, onOpenEvent, lastSyncAt, reload }: {
  repair?: { csrfToken: string; t: (message: string) => string };
  unresolved?: boolean; departmentId: string; initial: Page; onOpenEvent?: (id: string) => void;
  lastSyncAt?: string | null; reload: () => Promise<void>;
}) {
  const t = staffingListLabels[getActiveLanguage()];
  const [current, setCurrent] = useState<{ page: number; data: Page; sync?: string | null }>();
  const [title, setTitle] = useState("");
  const review = reviewLabels[getActiveLanguage()];
  const [exact, setExact] = useState(false);
  const [role, setRole] = useState("");
  const [team, setTeam] = useState<string | null>("");
  const [teamLabel, noTeam] = {
    en: ["Exact team", "No team"], de: ["Exaktes Team", "Ohne Team"],
    fr: ["Équipe exacte", "Sans équipe"], it: ["Squadra esatta", "Senza squadra"],
  }[getActiveLanguage()];
  const roleText = (item: RoleCount) => [item.category, item.name].filter(Boolean).join(" · ");
  const [date, setDate] = useState("");
  const [through, setThrough] = useState("");
  const [applied, setApplied] = useState("");
  const [outcomes, setOutcomes] = useState<Map<string, string[]>>(new Map());
  const [repairing,setRepairing] = useState(false);
  const [notice,setNotice] = useState<{ title: string; messages: string[] }>();
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  const data = current?.data ?? initial;
  const events = data.reviewEvents ?? [];
  const total = data.reviewTotal ?? events.length;
  const page = current?.page ?? 1;
  const start = (page - 1) * 50;
  const [exportLabel, ...headings] = {
    en: ["Export matching events (CSV)", "Date", "Time", "Event", "Team", "Role", "Positions"],
    de: ["Passende Anlässe exportieren (CSV)", "Datum", "Zeit", "Anlass", "Team", "Dienst", "Positionen"],
    fr: ["Exporter les événements filtrés (CSV)", "Date", "Heure", "Événement", "Équipe", "Rôle", "Postes"],
    it: ["Esporta eventi filtrati (CSV)", "Data", "Ora", "Evento", "Squadra", "Ruolo", "Posti"],
  }[getActiveLanguage()];
  async function readPage(target: number, filters: string, signal: AbortSignal) {
    const response = await fetch("/api/modules/sync/churchtools?reviewPage=" + target + filters + (unresolved ? "&unresolved=true" : ""), {
      headers: { "x-department-id": departmentId }, signal, cache: "no-store",
    });
    if (!response.ok) throw new Error();
    return await response.json() as { staffing?: Page; lastSyncAt?: string | null };
  }
  async function exportReview() {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      setExportFailed(false);
      const table: (string | number)[][] = [headings];
      const seen = new Set<string>();
      let slots = 0;
      for (let offset = 0; offset < total; offset += 50) {
        const result = await readPage(1 + offset / 50, applied, controller.signal);
        if (controller.signal.aborted) return;
        const batch = result.staffing;
        if (result.lastSyncAt !== (current ? current.sync : lastSyncAt) || batch?.reviewTotal !== total ||
            batch.reviewSlots !== data.reviewSlots || batch.reviewEvents?.length !== Math.min(50, total - offset)) throw new Error();
        for (const event of batch.reviewEvents) {
          if (seen.has(event.id)) throw new Error();
          seen.add(event.id);
          slots += event.unmatched;
          const fields = [event.date, event.time, event.title];
          let remaining = event.unmatched;
          for (const role of event.roles ?? []) {
            table.push([...fields, role.category ?? "", role.name, role.count]);
            remaining -= role.count;
          }
          if (remaining < 0) throw new Error();
          if (remaining) table.push([...fields, "", "", remaining]);
        }
      }
      if (data.reviewSlots !== undefined && slots !== data.reviewSlots) throw new Error();
      downloadServiceCsv(unresolved ? "unresolved-duties.csv" : "mixed-rosters.csv", table);
    } catch {
      if (!controller.signal.aborted) setExportFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  async function move(target: number, filters = applied) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      setExportFailed(false);
      const result = await readPage(target, filters, controller.signal);
      if (controller.signal.aborted) return;
      if (unresolved && !result.staffing) throw new Error();
      if (!unresolved && (result.lastSyncAt !== lastSyncAt || !result.staffing || (!result.staffing.reviewEvents?.length && (target > 1 || !filters)))) {
        setCurrent(undefined);
        await reload();
        return;
      }
      if (!result.staffing) return;
      if (unresolved && target > 1 && !result.staffing.reviewEvents?.length) { void move(1,filters); return; }
      setApplied(filters);
      setCurrent({ page: target, data: result.staffing, sync: result.lastSyncAt });
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  if (!unresolved && !initial.reviewEvents?.length) return null;
  return <details onToggle={event => { if (unresolved && !repairing && event.currentTarget.open) void move(1); }}>
    <summary>{unresolved ? unresolvedLabels[getActiveLanguage()] : t.events}{unresolved && !current ? "" : " · " + (events.length ? `${start + 1}–${start + events.length} / ${total}` : 0)}</summary>
    <form className="form-actions" onSubmit={event => {
      event.preventDefault();
      if (repairing || loading) return;
      const params = new URLSearchParams();
      if (title.trim()) params.set("reviewTitle", title.trim());
      if (role.trim()) params.set("reviewRole", role.trim());
      if (team === null || team.trim()) params.set("reviewTeam", team?.trim() ?? "");
      if (exact && role.trim()) params.set("reviewExactRole", "true");
      if (date) params.set("reviewDate", date);
      if (date && through) params.set("reviewThrough", through);
      void move(1, params.size ? "&" + params.toString() : "");
    }}>
      <label>{t.title}<input type="search" maxLength={200} value={title} onChange={event => setTitle(event.target.value)} /></label>
      <label>{roleLabels[getActiveLanguage()]}<input type="search" maxLength={160} value={role} onChange={event => setRole(event.target.value)} /></label>
      <label>{teamLabel}<input type="search" maxLength={80} value={team ?? ""} disabled={team === null}
        onChange={event => setTeam(event.target.value)} /></label>
      <label><input type="checkbox" checked={team === null} onChange={event => setTeam(event.target.checked ? null : "")} />{noTeam}</label>
      <label><input type="checkbox" checked={exact} onChange={event => setExact(event.target.checked)} />{review.exact}</label>
      {!unresolved && <small>{{ en: "Role search covers verified service names from the last sync.", de: "Die Suche berücksichtigt bestätigte Dienstnamen der letzten Synchronisierung.", fr: "La recherche porte sur les noms de services vérifiés lors de la dernière synchronisation.", it: "La ricerca include i nomi dei servizi verificati durante l’ultima sincronizzazione." }[getActiveLanguage()]}</small>}
      <label>{t.date}<input type="date" value={date} onChange={event => {
        setDate(event.target.value);
        if (!event.target.value) setThrough("");
      }} /></label>
      <label>{({ en: "Through (optional)", de: "Bis (optional)", fr: "Jusqu’au (facultatif)", it: "Fino al (facoltativo)" })[getActiveLanguage()]}
        <input type="date" disabled={!date} min={date || undefined} value={through} onChange={event => setThrough(event.target.value)} />
      </label>
      <button type="submit" className="button button-secondary" disabled={loading || repairing}>{t.search}</button>
      <button type="button" className="button button-secondary" disabled={loading || repairing} onClick={() => {
        setTitle(""); setRole(""); setTeam(""); setExact(false); setDate(""); setThrough(""); setApplied(""); setCurrent(undefined); setFailed(false); setExportFailed(false);
        if (unresolved) void move(1,"");
      }}>{t.clear}</button>
    </form>
    {unresolved && data.reviewSlots !== undefined && <p role="status">{review.total} · {data.reviewSlots}</p>}
    {unresolved && !!data.reviewRoles?.length && <fieldset disabled={loading || repairing}>
      <legend>{review.top}</legend>
      <div className="form-actions">{data.reviewRoles.map(item => <button key={JSON.stringify([item.category, item.name])} type="button"
        className="button button-secondary" data-no-translate disabled={item.name.length > 160}
        onClick={() => {
          const params = new URLSearchParams(applied.replace(/^&/, ""));
          params.set("reviewRole", item.name);
          params.set("reviewTeam", item.category ?? "");
          setTeam(item.category ?? null);
          params.set("reviewExactRole", "true");
          setTitle(params.get("reviewTitle") ?? "");
          setDate(params.get("reviewDate") ?? "");
          setThrough(params.get("reviewThrough") ?? "");
          setRole(item.name);
          setExact(true);
          void move(1, "&" + params.toString());
        }}>{roleText(item)} × {item.count}</button>)}</div>
    </fieldset>}
    {!events.length && !loading && !failed && <p role="status">{t.empty}</p>}
    {(page > 1 || total > 50) && <div className="form-actions">
      <button type="button" className="button button-secondary" disabled={loading || repairing || page === 1} onClick={() => void move(page - 1)}>{t.previous}</button>
      <button type="button" className="button button-secondary" disabled={loading || repairing || start + events.length >= total} onClick={() => void move(page + 1)}>{t.next}</button>
    </div>}
    {total > 0 && <button className="button button-secondary" type="button" disabled={loading || repairing}
      onClick={() => void exportReview()}>{exportLabel}</button>}
    {exportFailed && <p role="alert">{({
      en: "Could not export a consistent list. Refresh the results and try again.",
      de: "Die Liste konnte nicht vollständig exportiert werden. Ergebnisse aktualisieren und erneut versuchen.",
      fr: "Exportation incomplète. Actualisez les résultats et réessayez.",
      it: "Esportazione incompleta. Aggiorna i risultati e riprova.",
    })[getActiveLanguage()]}</p>}
    {failed && <p role="alert">{t.error}</p>}
    {notice && <div role="status"><strong data-no-translate>{notice.title}</strong>
      {notice.messages.map(message => <p key={message}>{message}</p>)}</div>}
    <ul aria-busy={loading || repairing}>{events.map(event => {
      return <li key={event.id}><ReviewServiceLink event={event} onOpenEvent={onOpenEvent}> ({event.unmatched})
        {event.roles?.length ? <small> · {event.roles.map(item => item.count > 1 ? roleText(item) + " × " + item.count : roleText(item)).join(", ")}</small> : null}
      </ReviewServiceLink>
        {repair?.csrfToken && <EventStaffingRefresh eventId={event.id} departmentId={departmentId}
          csrfToken={repair.csrfToken} t={repair.t} disabled={loading || repairing}
          eventLabel={event.title + " " + event.date + " " + event.time}
          onBusy={busy => {
            setRepairing(busy);
            if (!busy) return;
            setNotice(undefined);
            if (!unresolved) setOutcomes(previous => {
              const next = new Map(previous);
              next.delete(event.id);
              return next;
            });
          }}
          onMessages={messages => {
            if (unresolved) setNotice({title:event.title + " · " + formatUserDate(event.date) + " " + event.time,messages});
            else setOutcomes(previous => new Map(previous).set(event.id, messages));
          }}
          onRefreshed={async () => { if (unresolved) await move(page, applied); }} />}
        {!unresolved && outcomes.has(event.id) && <div role="status">
          {outcomes.get(event.id)?.map(message => <p key={message}>{message}</p>)}
        </div>}
      </li>;
    })}</ul>
  </details>;
}
