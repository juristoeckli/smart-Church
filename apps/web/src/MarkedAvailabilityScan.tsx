import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";

type Result = { event: ServiceEvent; conflicts: number; incomplete: boolean };
const labels = {
  en: ["Check all marked events", "Stop", "Last scan", "Events with conflicts", "Incomplete checks", "Review page"],
  de: ["Alle markierten Veranstaltungen prüfen", "Stoppen", "Letzte Prüfung", "Veranstaltungen mit Konflikten", "Unvollständige Prüfungen", "Seite prüfen"],
  fr: ["Vérifier tous les événements sélectionnés", "Arrêter", "Dernière vérification", "Événements avec conflits", "Vérifications incomplètes", "Voir la page"],
  it: ["Controlla tutti gli eventi selezionati", "Interrompi", "Ultima verifica", "Eventi con conflitti", "Verifiche incomplete", "Verifica pagina"],
};

async function checkEvent(event: ServiceEvent, departmentId: string, signal: AbortSignal): Promise<Result> {
  try {
    const response = await fetch("/api/events/" + event.id + "/volunteer-conflicts", {
      headers: { "x-department-id": departmentId }, signal,
    });
    if (!response.ok) throw Error();
    const data = await response.json();
    if (!Array.isArray(data.conflicts) || (event.rosterRevision && event.rosterRevision !== data.rosterRevision)) throw Error();
    const affected = new Set<number>();
    let incomplete = data.incomplete !== false || data.unverified === true;
    for (const item of data.conflicts) {
      const index = item?.positionIndex;
      const slot = event.positions?.[index];
      if (!Number.isSafeInteger(index) || !slot?.contactId || slot.contactId !== item.contactId ||
          slot.name !== item.name || (slot.responseStatus ?? slot.sourceResponseStatus) === "declined" ||
          !(item.absent === true || item.overlap === true)) {
        incomplete = true;
      } else affected.add(index);
    }
    return { event, conflicts: affected.size, incomplete };
  } catch {
    return { event, conflicts: 0, incomplete: true };
  }
}

export function MarkedAvailabilityScan({ selected, departmentId, review }: {
  selected: ServiceEvent[]; departmentId: string; review: (index: number) => void;
}) {
  const [start, stop, last, conflicts, incomplete, page] = labels[getActiveLanguage()];
  const controller = useRef<AbortController | null>(null);
  const [running, setRunning] = useState(false);
  const [results, setResults] = useState(new Map<string, Result>());
  useEffect(() => () => controller.current?.abort(), []);
  async function scan() {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setRunning(true);
    setResults(new Map());
    let cursor = 0;
    async function worker() {
      while (!request.signal.aborted && cursor < selected.length) {
        const event = selected[cursor++];
        const result = await checkEvent(event, departmentId, request.signal);
        if (!request.signal.aborted) setResults(previous => new Map(previous).set(event.id, result));
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (!request.signal.aborted) setRunning(false);
  }

  const rows = Array.from(results.values());
  return <section className="marked-availability-scan">
    <button className="button button-secondary" type="button" onClick={() => {
      if (running) { controller.current?.abort(); setRunning(false); }
      else void scan();
    }}>{running ? stop : start}</button>
    {(running || results.size > 0) && <p role="status">{last} · {results.size} / {selected.length}
      {" · "}{conflicts} · {rows.filter(row => row.conflicts).length}
      {" · "}{incomplete} · {rows.filter(row => row.incomplete).length}</p>}
    <ul>{selected.map((event, index) => {
      const row = results.get(event.id);
      if (!row || (!row.conflicts && !row.incomplete)) return null;
      return <li key={event.id}>
        <button type="button" className="button button-quiet" onClick={() => review(index)}>
          {formatUserDate(event.eventDate)} {event.startTime?.slice(0, 5)} · <span data-no-translate>{event.title}</span>
          {row.conflicts > 0 && " · " + row.conflicts}{row.incomplete && " · " + incomplete} · {page}
        </button>
      </li>;
    })}</ul>
  </section>;
}
