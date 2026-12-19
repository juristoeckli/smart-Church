import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { refreshEventStaffing } from "./EventStaffingRefresh";

const labels = {
  en: ["Refresh marked ChurchTools rosters", "Refresh staffing", "Stop after this event", "Skipped"],
  de: ["Markierte ChurchTools-Dienstpläne aktualisieren", "Dienste aktualisieren", "Nach diesem Anlass stoppen", "Übersprungen"],
  fr: ["Actualiser les plannings ChurchTools sélectionnés", "Actualiser les équipes", "Arrêter après cet événement", "Ignoré"],
  it: ["Aggiorna i turni ChurchTools selezionati", "Aggiorna i turni", "Ferma dopo questo evento", "Saltato"],
};

export function MarkedStaffingRefresh({ events, departmentId, csrfToken, t, onRefreshed }: {
  events: ServiceEvent[]; departmentId: string; csrfToken: string;
  t: (key: string) => string; onRefreshed: (signal: AbortSignal) => Promise<void>;
}) {
  const [progress, setProgress] = useState(0);
  const [reports, setReports] = useState<Record<string, string[]>>({});
  const running = useRef<AbortController | null>(null);
  const stop = useRef(false);
  useEffect(() => () => running.current?.abort(), []);
  const targets = events.filter(event => !event.cancelledAt &&
    (event.importedFrom === "churchtools" || event.churchToolsAttachmentSource));
  if (!targets.length) return null;
  const [title, start, halt, skipped] = labels[getActiveLanguage()];
  async function run() {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    stop.current = false;
    setReports({});
    try {
      for (const [index, event] of targets.entries()) {
        if (stop.current || controller.signal.aborted) break;
        setProgress(index + 1);
        let messages: string[];
        try {
          messages = await refreshEventStaffing(event.id, departmentId, csrfToken, t);
        } catch (error) {
          messages = [error instanceof Error ? error.message : t("Could not refresh ChurchTools staffing.")];
        }
        if (controller.signal.aborted) return;
        setReports(previous => ({ ...previous, [event.id]: messages }));
      }
      if (!controller.signal.aborted) await onRefreshed(controller.signal);
    } finally {
      running.current = null;
      setProgress(0);
    }
  }
  return <details className="stack">
    <summary>{title} ({targets.length})</summary>
    {events.length > targets.length && <small>{skipped} · {events.length - targets.length}</small>}
    <ol aria-live="polite">{targets.map(event => <li key={event.id}>
      {formatUserDate(event.eventDate)} · {event.startTime} · <span data-no-translate>{event.title}</span>
      {reports[event.id]?.map((message, index) => <div key={index}>{message}</div>)}
    </li>)}</ol>
    {progress ? <button type="button" className="button button-secondary" onClick={() => { stop.current = true; }}>
      {halt} ({progress}/{targets.length})
    </button> : <button type="button" className="button button-secondary" onClick={() => void run()}>{start}</button>}
  </details>;
}
