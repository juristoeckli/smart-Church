import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { downloadServiceCsv } from "./service-exports";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";

import { OverlappingDutyLinks, type DutyReference } from "./OverlappingDutyLinks";

type Conflict = { duties: DutyReference[]; index: number; absent: boolean; overlap: boolean };
type Result = { conflicts: Conflict[]; unverified?: boolean; unverifiedSlots?: number[]; issue?: "stale" | "unlinked" | "denied" | "failed" | "partial" };
const followUp = {
  en: { resume: "Resume unchecked events", retry: "Retry incomplete checks", stale: "Roster changed. Reload the roster.", unlinked: "Missing linked contact", denied: "Access denied", failed: "Check failed", partial: "Some duties could not be checked" },
  de: { resume: "Ungeprüfte Veranstaltungen prüfen", retry: "Unvollständige Prüfungen wiederholen", stale: "Dienstplan geändert. Bitte neu laden.", unlinked: "Kontaktverknüpfung fehlt", denied: "Zugriff verweigert", failed: "Prüfung fehlgeschlagen", partial: "Einige Dienste konnten nicht geprüft werden" },
  fr: { resume: "Reprendre les vérifications restantes", retry: "Réessayer les vérifications incomplètes", stale: "Planning modifié. Rechargez-le.", unlinked: "Contact non lié", denied: "Accès refusé", failed: "Échec de la vérification", partial: "Certains services n’ont pas pu être vérifiés" },
  it: { resume: "Riprendi le verifiche rimanenti", retry: "Riprova le verifiche incomplete", stale: "Turni modificati. Ricarica i turni.", unlinked: "Contatto non collegato", denied: "Accesso negato", failed: "Verifica non riuscita", partial: "Alcuni servizi non sono stati verificati" },
};
const labels = {
  en: ["Check all marked events", "Stop", "Last scan", "Events with conflicts", "Incomplete checks", "Review page"],
  de: ["Alle markierten Veranstaltungen prüfen", "Stoppen", "Letzte Prüfung", "Veranstaltungen mit Konflikten", "Unvollständige Prüfungen", "Seite prüfen"],
  fr: ["Vérifier tous les événements sélectionnés", "Arrêter", "Dernière vérification", "Événements avec conflits", "Vérifications incomplètes", "Voir la page"],
  it: ["Controlla tutti gli eventi selezionati", "Interrompi", "Ultima verifica", "Eventi con conflitti", "Verifiche incomplete", "Verifica pagina"],
};

export async function checkEventAvailability(event: ServiceEvent, departmentId: string, signal: AbortSignal): Promise<Result> {
  try {
    const response = await fetch("/api/events/" + event.id + "/volunteer-conflicts", {
      headers: { "x-department-id": departmentId }, signal,
    });
    if (response.status === 403) return { conflicts: [], issue: "denied" };
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!Array.isArray(data.conflicts)) throw Error();
    if (event.rosterRevision && event.rosterRevision !== data.rosterRevision) return { conflicts: [], issue: "stale" };
    const affected = new Map<number, Conflict>();
    let issue: Result["issue"] = data.incomplete !== false ? "partial" : data.unverified === true ? "unlinked" : undefined;
    for (const item of data.conflicts) {
      const index = item?.positionIndex;
      const slot = event.positions?.[index];
      if (!Number.isSafeInteger(index) || !slot?.contactId || slot.contactId !== item.contactId ||
          slot.name !== item.name || (slot.responseStatus ?? slot.sourceResponseStatus) === "declined" ||
          !(item.absent === true || item.overlap === true)) {
        issue = "partial";
        continue;
      }
      const prior = affected.get(index);
      const duties = prior?.duties ?? [];
      if (item.overlap === true && Array.isArray(item.duties)) for (const duty of item.duties) duties.push(duty);
      affected.set(index, { index, duties, absent: prior?.absent || item.absent === true, overlap: prior?.overlap || item.overlap === true });
    }
    const unverifiedSlots = new Set<number>();
    if (data.unverified === true && event.rosterRevision && Array.isArray(data.unverifiedSlots)) {
      for (const index of data.unverifiedSlots) {
        const slot = event.positions?.[index];
        if (Number.isSafeInteger(index) && slot && (slot.responseStatus ?? slot.sourceResponseStatus) !== "declined")
          unverifiedSlots.add(index);
      }
    }
    return { conflicts: [...affected.values()], issue, unverified: data.unverified === true, unverifiedSlots: [...unverifiedSlots] };
  } catch {
    return { conflicts: [], issue: "failed" };
  }
}

export function MarkedAvailabilityScan({ selected, departmentId, review, onOpenSlot, schedule, allDay }: {
  schedule: readonly ServiceEvent[]; allDay: string;
  onOpenSlot: (event: ServiceEvent, index: number) => void;
  selected: ServiceEvent[]; departmentId: string; review: (index: number) => void;
}) {
  const [start, stop, last, conflicts, incomplete, page] = labels[getActiveLanguage()];
  const [all, absent, overlap] = {
    en: ["All results", "Absent", "Overlapping duty"],
    de: ["Alle Ergebnisse", "Abwesend", "Zeitgleicher Dienst"],
    fr: ["Tous les résultats", "Absence", "Service simultané"],
    it: ["Tutti i risultati", "Assente", "Servizio simultaneo"],
  }[getActiveLanguage()];
  const [filter, setFilter] = useState("all");
  const [role, setRole] = useState("");
  const controller = useRef<AbortController | null>(null);
  const [started, setStarted] = useState(false);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState(new Map<string, Result>());
  useEffect(() => () => controller.current?.abort(), []);
  const text = followUp[getActiveLanguage()];
  const unchecked = selected.filter(event => !results.has(event.id));
  const unfinished = selected.filter(event => results.get(event.id)?.issue);
  async function scan(queue: ServiceEvent[]) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setStarted(true);
    setRunning(true);
    setFilter("all");
    setRole("");
    setResults(previous => {
      const retained = new Map(previous);
      for (const event of queue) retained.delete(event.id);
      return retained;
    });
    let cursor = 0;
    async function worker() {
      while (!request.signal.aborted && cursor < queue.length) {
        const event = queue[cursor++];
        const result = await checkEventAvailability(event, departmentId, request.signal);
        if (!request.signal.aborted) setResults(previous => new Map(previous).set(event.id, result));
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (!request.signal.aborted) setRunning(false);
  }

  const rows = Array.from(results.values());
  const unlinkedOnly = filter === "unlinked";
  const allRoles = unlinkedOnly ? {
    en: "All unlinked roles", de: "Alle Dienste ohne Kontakt", fr: "Tous les rôles sans contact", it: "Tutti i ruoli senza contatto",
  }[getActiveLanguage()] : { en: "All conflict roles", de: "Alle Dienste mit Konflikten",
    fr: "Tous les rôles en conflit", it: "Tutti i ruoli in conflitto" }[getActiveLanguage()];
  const roleParts = (event: ServiceEvent, index: number) => {
    const position = event.positions?.[index];
    return [position?.category?.trim() ?? "", position?.name?.trim() ?? ""];
  };
  const roleKey = (parts: string[]) => JSON.stringify(parts.map(part => part.normalize("NFC").toLowerCase()));
  const roles = new Map<string, { label: string; count: number }>();
  for (const event of selected) {
    const result = results.get(event.id);
    const indexes = unlinkedOnly ? result?.unverifiedSlots : result?.conflicts.map(item => item.index);
    for (const index of indexes ?? []) {
      const parts = roleParts(event, index);
      const key = roleKey(parts);
      const entry = roles.get(key) ?? { label: parts.filter(Boolean).join(" · "), count: 0 };
      entry.count++;
      roles.set(key, entry);
    }
  }
  const [notChecked, clear, checkStatus] = {
    en: ["Not checked", "No conflicts reported", "Check status"],
    de: ["Nicht geprüft", "Keine Konflikte gemeldet", "Prüfstatus"],
    fr: ["Non vérifié", "Aucun conflit signalé", "État de la vérification"],
    it: ["Non verificato", "Nessun conflitto segnalato", "Stato della verifica"],
  }[getActiveLanguage()];
  const eventOnly = (value: string) => ["incomplete", "unchecked", "clear"].includes(value);
  const isClear = (row: Result) => !row.issue && !row.conflicts.length;
  const visible = selected.flatMap((event, index) => {
    const row = results.get(event.id);
    if (filter === "unchecked") return row ? [] : [{event, index, status: notChecked, unlinked: [] as number[], matches: [] as Conflict[]}];
    if (filter === "clear") return row && isClear(row) ? [{event, index, status: clear, unlinked: [] as number[], matches: [] as Conflict[]}] : [];
    if (!row || (filter === "incomplete" && !row.issue)) return [];
    const unlinked = unlinkedOnly || (!role && ["all", "incomplete"].includes(filter))
      ? (row.unverifiedSlots ?? []).filter(position => !role || roleKey(roleParts(event, position)) === role) : [];
    if (unlinkedOnly) return row.unverified && (!role || unlinked.length > 0)
      ? [{event, index, status: text.unlinked, unlinked, matches: [] as Conflict[]}] : [];
    const matches = row.conflicts.filter(item => (!role || roleKey(roleParts(event, item.index)) === role)
      && (filter === "absent" ? item.absent : filter === "overlap" ? item.overlap : true));
    if (!matches.length && (role || !row.issue || filter === "absent" || filter === "overlap")) return [];
    return [{event, index, status: row.issue ? text[row.issue] : "", unlinked, matches}];
  });
  const [exportLabel, ...headings] = {
    en: ["Export results", "Date", "Time", "Event", "Team", "Role", "Position"],
    de: ["Ergebnisse exportieren", "Datum", "Zeit", "Anlass", "Team", "Dienst", "Position"],
    fr: ["Exporter les résultats", "Date", "Heure", "Événement", "Équipe", "Rôle", "Poste"],
    it: ["Esporta risultati", "Data", "Ora", "Evento", "Squadra", "Ruolo", "Posizione"],
  }[getActiveLanguage()];
  function exportResults() {
    const table: (string | number)[][] = [[...headings, absent, overlap, checkStatus]];
    for (const {event, status: issue, matches, unlinked} of visible) {
      const details = [event.eventDate, event.isAllDay ? allDay : event.startTime?.slice(0, 5) ?? "", event.title];
      for (const index of unlinked)
        table.push([...details, ...roleParts(event, index), index + 1, "", "", text.unlinked]);
      if (!matches.length && !unlinked.length) table.push([...details, "", "", "", "", "", issue]);
      for (const item of matches) table.push([...details, ...roleParts(event, item.index),
        item.index + 1, Number(item.absent), Number(item.overlap), issue]);
    }
    downloadServiceCsv("marked-availability.csv", table);
  }
  return <section className="marked-availability-scan">
    <button className="button button-secondary" type="button" onClick={() => {
      if (running) { controller.current?.abort(); setRunning(false); }
      else void scan(selected);
    }}>{running ? stop : start}</button>
    {!running && started && unchecked.length > 0 &&
      <button className="button button-quiet" type="button" onClick={() => void scan(unchecked)}>{text.resume} ({unchecked.length})</button>}
    {!running && unfinished.length > 0 &&
      <button className="button button-quiet" type="button" onClick={() => void scan(unfinished)}>{text.retry} ({unfinished.length})</button>}
    {(running || started) && <p role="status">{last} · {results.size} / {selected.length}
      {" · "}{conflicts} · {rows.filter(row => row.conflicts.length).length}
      {" · "}{incomplete} · {unfinished.length}</p>}
    {started && <label>{last}
      <select value={filter} onChange={event => {
        const next = event.currentTarget.value;
        if (eventOnly(next) || unlinkedOnly !== (next === "unlinked")) setRole("");
        setFilter(next);
      }}>
        <option value="all">{all}</option>
        <option value="absent">{absent} ({rows.filter(row => row.conflicts.some(item => item.absent)).length})</option>
        <option value="overlap">{overlap} ({rows.filter(row => row.conflicts.some(item => item.overlap)).length})</option>
        <option value="unchecked">{notChecked} ({unchecked.length})</option>
        <option value="clear">{clear} ({rows.filter(isClear).length})</option>
        <option value="unlinked">{text.unlinked} ({rows.filter(row => row.unverified).length})</option>
        <option value="incomplete">{incomplete} ({unfinished.length})</option>
      </select>
    </label>}
    {roles.size > 0 && !eventOnly(filter) && <select aria-label={allRoles} value={role} onChange={event => setRole(event.currentTarget.value)}>
      <option value="">{allRoles}</option>
      {[...roles].map(([key, entry]) => <option key={key} value={key} data-no-translate>{entry.label} ({entry.count})</option>)}
    </select>}
    {unlinkedOnly && !running && visible.length > 0 &&
      <button type="button" className="button button-quiet retry-unlinked" onClick={() => void scan(visible.map(item => item.event))}>
        {{ en: "Recheck matching events", de: "Passende Anlässe erneut prüfen", fr: "Revérifier les événements affichés", it: "Ricontrolla eventi visualizzati" }[getActiveLanguage()]} ({visible.length})
      </button>}
    {started && <button type="button" className="button button-secondary availability-csv"
      disabled={running || !visible.length} onClick={exportResults}>{exportLabel} CSV ({visible.length})</button>}
    <ul>{visible.map(({event, index, status, matches, unlinked}) => {
      return <li key={event.id}>
        <button type="button" className="button button-quiet" onClick={() => review(index)}>
          {formatUserDate(event.eventDate)} {event.startTime?.slice(0, 5)} · <span data-no-translate>{event.title}</span>
          {matches.length > 0 && " · " + matches.length}{status && " · " + status} · {page}
        </button>
        {unlinked.map(position => <div key={"unlinked-" + position}>
          <button type="button" className="unverified-slot-link button button-quiet" onClick={() => onOpenSlot(event, position)}>
            <span data-no-translate>{roleParts(event, position).filter(Boolean).join(" · ")}</span> · #{position + 1} · {text.unlinked}
          </button>
        </div>)}
        {matches.map(item => <div key={item.index}>
          <button type="button" className="staffing-person-link" onClick={() => onOpenSlot(event, item.index)}>
            <span data-no-translate>{event.positions?.[item.index]?.name}</span> · #{item.index + 1}
            {item.absent && " · " + absent}{item.overlap && " · " + overlap}
          </button>
          {item.overlap && <OverlappingDutyLinks event={event} positionIndex={item.index}
            schedule={schedule} duties={item.duties} onOpenSlot={onOpenSlot} allDay={allDay} />}
        </div>)}
      </li>;
    })}</ul>
  </section>;
}
