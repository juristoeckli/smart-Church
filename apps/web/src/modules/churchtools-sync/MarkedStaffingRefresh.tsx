import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { refreshEventStaffing } from "./EventStaffingRefresh";

const labels = {
  en: ["Refresh marked ChurchTools rosters", "Refresh staffing", "Stop after this event", "Skipped", "Retry failed events", "Continue remaining events", "Failed"],
  de: ["Markierte ChurchTools-Dienstpläne aktualisieren", "Dienste aktualisieren", "Nach diesem Anlass stoppen", "Übersprungen", "Fehlgeschlagene Anlässe erneut versuchen", "Verbleibende Anlässe fortsetzen", "Fehlgeschlagen"],
  fr: ["Actualiser les plannings ChurchTools sélectionnés", "Actualiser les équipes", "Arrêter après cet événement", "Ignoré", "Réessayer les échecs", "Continuer les événements restants", "Échec"],
  it: ["Aggiorna i turni ChurchTools selezionati", "Aggiorna i turni", "Ferma dopo questo evento", "Saltato", "Riprova gli eventi non riusciti", "Continua con gli eventi rimanenti", "Errore"],
};

export function MarkedStaffingRefresh({ events, departmentId, csrfToken, t, onRefreshed }: {
  events: ServiceEvent[]; departmentId: string; csrfToken: string;
  t: (key: string) => string; onRefreshed: (signal: AbortSignal) => Promise<void>;
}) {
  const [progress, setProgress] = useState<{ current: number; total: number }>();
  const [reports, setReports] = useState<Record<string, { messages: string[]; failed: boolean }>>({});
  const running = useRef<AbortController | null>(null);
  const stop = useRef(false);
  useEffect(() => () => running.current?.abort(), []);
  const targets = events.filter(event => !event.cancelledAt &&
    (event.importedFrom === "churchtools" || event.churchToolsAttachmentSource));
  if (!targets.length) return null;
  const [title, start, halt, skipped, retry, resume, failedLabel] = labels[getActiveLanguage()];
  const failedEvents = targets.filter(event => reports[event.id]?.failed);
  const remaining = targets.filter(event => !reports[event.id]);
  async function run(batch: ServiceEvent[], restart = false) {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    stop.current = false;
    if (restart) setReports({});
    try {
      for (const [index, event] of batch.entries()) {
        if (stop.current || controller.signal.aborted) break;
        setProgress({ current: index + 1, total: batch.length });
        let failed = false;
        let messages: string[];
        try {
          messages = await refreshEventStaffing(event.id, departmentId, csrfToken, t);
        } catch (error) {
          failed = true;
          messages = [error instanceof Error ? error.message : t("Could not refresh ChurchTools staffing.")];
        }
        if (controller.signal.aborted) return;
        setReports(previous => ({ ...previous, [event.id]: { messages, failed } }));
      }
      if (!controller.signal.aborted) await onRefreshed(controller.signal);
    } finally {
      running.current = null;
      setProgress(undefined);
    }
  }
  return <details className="stack">
    <summary>{title} ({targets.length})</summary>
    {events.length > targets.length && <small>{skipped} · {events.length - targets.length}</small>}
    <ol aria-live="polite">{targets.map(event => <li key={event.id}>
      {formatUserDate(event.eventDate)} · {event.startTime} · <span data-no-translate>{event.title}</span>
      {reports[event.id]?.failed && <strong> · {failedLabel}</strong>}
      {reports[event.id]?.messages.map((message, index) => <div key={index}>{message}</div>)}
    </li>)}</ol>
    {progress ? <button type="button" className="button button-secondary" onClick={() => { stop.current = true; }}>
      {halt} ({progress.current}/{progress.total})
    </button> : <>
      <button type="button" className="button button-secondary" onClick={() => void run(targets, true)}>{start}</button>
      {failedEvents.length > 0 && <button type="button" className="button button-secondary"
        onClick={() => void run(failedEvents)}>{retry} ({failedEvents.length})</button>}
      {remaining.length > 0 && remaining.length < targets.length && <button type="button" className="button button-secondary"
        onClick={() => void run(remaining)}>{resume} ({remaining.length})</button>}
    </>}
  </details>;
}
