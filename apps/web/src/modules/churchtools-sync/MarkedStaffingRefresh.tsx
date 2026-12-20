import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { refreshEventStaffing, type StaffingRefreshReport } from "./EventStaffingRefresh";

const reviewLabels = {
  en: ["Show only events needing review", "Recheck events needing review"],
  de: ["Nur Anlässe mit Prüfbedarf anzeigen", "Diese Anlässe erneut prüfen"],
  fr: ["Afficher uniquement les événements à vérifier", "Revérifier ces événements"],
  it: ["Mostra solo gli eventi da verificare", "Ricontrolla questi eventi"],
};

const labels = {
  en: ["Refresh marked ChurchTools rosters", "Refresh staffing", "Stop after this event", "Skipped", "Retry failed events", "Continue remaining events", "Failed"],
  de: ["Markierte ChurchTools-Dienstpläne aktualisieren", "Dienste aktualisieren", "Nach diesem Anlass stoppen", "Übersprungen", "Fehlgeschlagene Anlässe erneut versuchen", "Verbleibende Anlässe fortsetzen", "Fehlgeschlagen"],
  fr: ["Actualiser les plannings ChurchTools sélectionnés", "Actualiser les équipes", "Arrêter après cet événement", "Ignoré", "Réessayer les échecs", "Continuer les événements restants", "Échec"],
  it: ["Aggiorna i turni ChurchTools selezionati", "Aggiorna i turni", "Ferma dopo questo evento", "Saltato", "Riprova gli eventi non riusciti", "Continua con gli eventi rimanenti", "Errore"],
};

type RosterTarget = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime" | "cancelledAt" | "importedFrom" | "churchToolsAttachmentSource">;

export function MarkedStaffingRefresh<T extends RosterTarget>({ events, departmentId, csrfToken, t, onRefreshed, onOpenPositions, disabled, onBusy }: {
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
  onOpenPositions?: (event: T, trigger: HTMLButtonElement, update: (report: StaffingRefreshReport) => void) => void;
  events: T[]; departmentId: string; csrfToken: string;
  t: (key: string) => string; onRefreshed?: (signal: AbortSignal) => Promise<void>;
}) {
  const [progress, setProgress] = useState<{ current: number; total: number }>();
  const [reviewOnly, setReviewOnly] = useState(false);
  const [reports, setReports] = useState<Record<string, { messages: string[]; failed: boolean; needsReview: boolean }>>({});
  const running = useRef<AbortController | null>(null);
  const stop = useRef(false);
  useEffect(() => () => running.current?.abort(), []);
  const targets = events.filter(event => !event.cancelledAt &&
    (event.importedFrom === "churchtools" || event.churchToolsAttachmentSource));
  if (!targets.length) return null;
  const [title, start, halt, skipped, retry, resume, failedLabel] = labels[getActiveLanguage()];
  const [showReview, recheck] = reviewLabels[getActiveLanguage()];
  const reviewEvents = targets.filter(event => reports[event.id]?.needsReview);
  const filtered = reviewOnly && reviewEvents.length > 0;
  const failedEvents = targets.filter(event => reports[event.id]?.failed);
  const remaining = targets.filter(event => !reports[event.id]);
  async function run(batch: T[], restart = false) {
    if (running.current || disabled || !csrfToken) return;
    onBusy?.(true);
    const controller = new AbortController();
    running.current = controller;
    stop.current = false;
    setReviewOnly(false);
    if (restart) setReports({});
    try {
      for (const [index, event] of batch.entries()) {
        if (stop.current || controller.signal.aborted) break;
        setProgress({ current: index + 1, total: batch.length });
        let failed = false;
        let needsReview = false;
        let messages: string[];
        try {
          ({ messages, needsReview } = await refreshEventStaffing(event.id, departmentId, csrfToken, t));
        } catch (error) {
          failed = true;
          messages = [error instanceof Error ? error.message : t("Could not refresh ChurchTools staffing.")];
        }
        if (controller.signal.aborted) return;
        setReports(previous => ({ ...previous, [event.id]: { messages, failed, needsReview } }));
      }
      if (!controller.signal.aborted) await onRefreshed?.(controller.signal);
    } finally {
      running.current = null;
      onBusy?.(false);
      setProgress(undefined);
    }
  }
  return <details className="stack">
    <summary>{title} ({targets.length})</summary>
    {events.length > targets.length && <small>{skipped} · {events.length - targets.length}</small>}
    {!progress && reviewEvents.length > 0 && <label className="event-all-day-toggle">
      <input type="checkbox" checked={filtered} onChange={e => setReviewOnly(e.currentTarget.checked)} />
      {showReview} ({reviewEvents.length})
    </label>}
    <ol aria-live="polite">{(filtered ? reviewEvents : targets).map(event => <li key={event.id}>
      {formatUserDate(event.eventDate)} · {event.startTime} · <span data-no-translate>{event.title}</span>
      {onOpenPositions && reports[event.id] && <button type="button" className="button button-quiet"
        disabled={Boolean(progress)} onClick={e => onOpenPositions(event, e.currentTarget, report => {
          setReports(previous => ({ ...previous, [event.id]: { ...report, failed: false } }));
        })}>
        {{ en: "Open positions", de: "Dienste öffnen", fr: "Voir les postes", it: "Apri ruoli" }[getActiveLanguage()]}
        <span className="sr-only" data-no-translate> · {formatUserDate(event.eventDate)} · {event.startTime} · {event.title}</span>
      </button>}
      {reports[event.id]?.failed && <strong> · {failedLabel}</strong>}
      {reports[event.id]?.messages.map((message, index) => <div key={index}>{message}</div>)}
    </li>)}</ol>
    {progress ? <button type="button" className="button button-secondary" onClick={() => { stop.current = true; }}>
      {halt} ({progress.current}/{progress.total})
    </button> : <>
      {reviewEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(reviewEvents)}>{recheck} ({reviewEvents.length})</button>}
      {!filtered && <button type="button" className="button button-secondary" disabled={disabled} onClick={() => void run(targets, true)}>{start}</button>}
      {!filtered && failedEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(failedEvents)}>{retry} ({failedEvents.length})</button>}
      {!filtered && remaining.length > 0 && remaining.length < targets.length && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(remaining)}>{resume} ({remaining.length})</button>}
    </>}
  </details>;
}
