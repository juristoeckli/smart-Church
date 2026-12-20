import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { compareStaffing, StaffingComparison, type Comparison, refreshEventStaffing, type StaffingRefreshReport } from "./EventStaffingRefresh";

const resultLabels = {
  en: ["Staffing results", "All events", "Needs review", "Not checked", "Checked", "Recheck events needing review"],
  de: ["Ergebnisse der Dienstplanung", "Alle Anlässe", "Prüfbedarf", "Noch nicht geprüft", "Geprüft", "Diese Anlässe erneut prüfen"],
  fr: ["Résultats des affectations", "Tous les événements", "À vérifier", "Non vérifiés", "Vérifiés", "Revérifier ces événements"],
  it: ["Risultati dei turni", "Tutti gli eventi", "Da verificare", "Non controllati", "Controllati", "Ricontrolla questi eventi"],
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
  const [reviewed, setReviewed] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>();
  const [filter, setFilter] = useState<"all" | "review" | "failed" | "pending" | "checked" | "changed" | "unchanged">("all");
  const [reports, setReports] = useState<Record<string, { comparison?: Comparison; messages: string[]; failed: boolean; needsReview: boolean }>>({});
  const running = useRef<AbortController | null>(null);
  const stop = useRef(false);
  useEffect(() => () => running.current?.abort(), []);
  const targets = events.filter(event => !event.cancelledAt &&
    (event.importedFrom === "churchtools" || event.churchToolsAttachmentSource));
  const selection = JSON.stringify(targets.map(event => event.id).sort());
  const selected = useRef(new Set<string>());
  useEffect(() => {
    // Keep completed checks for the overlap. Finish any in-flight request, but
    // never continue a queued batch after its selection has changed.
    const ids = new Set<string>(JSON.parse(selection));
    selected.current = ids;
    if (running.current) stop.current = true;
    setFilter("all");
    setReports(previous => Object.keys(previous).every(id => ids.has(id))
      ? previous : Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
  }, [selection]);
  if (!targets.length) return null;
  const [title, start, halt, skipped, retry, resume, failedLabel] = labels[getActiveLanguage()];
  const [results, all, review, pending, checked, recheck] = resultLabels[getActiveLanguage()];
  const groups = {
    all: targets,
    changed: targets.filter(event => reports[event.id]?.comparison?.positionsChanged === true),
    unchanged: targets.filter(event => reports[event.id]?.comparison?.positionsChanged === false),
    review: targets.filter(event => reports[event.id]?.needsReview),
    failed: targets.filter(event => reports[event.id]?.failed),
    pending: targets.filter(event => !reports[event.id]),
    checked: targets.filter(event => {
      const report = reports[event.id];
      return report && !report.failed && !report.needsReview;
    }),
  };
  const { review: reviewEvents, failed: failedEvents, pending: remaining } = groups;
  const [changed, unchanged] = {
    en: ["Position changes", "No position changes"],
    de: ["Dienständerungen", "Keine Dienständerungen"],
    fr: ["Postes modifiés", "Postes inchangés"],
    it: ["Turni modificati", "Turni invariati"],
  }[getActiveLanguage()];
  const names = { all, review, failed: failedLabel, pending, checked, changed, unchanged };
  const active = groups[filter].length ? filter : "all";
  const ready = groups[active].filter(event => reports[event.id]?.comparison?.revision);
  const applyLabel = { en: "Apply compared rosters", de: "Verglichene Dienstpläne übernehmen",
    fr: "Appliquer les plannings comparés", it: "Applica i turni confrontati" }[getActiveLanguage()];
  async function run(batch: T[], restart = false, compare = reviewed) {
    if (running.current || disabled || !csrfToken) return;
    onBusy?.(true);
    const controller = new AbortController();
    running.current = controller;
    stop.current = false;
    setFilter("all");
    if (compare) setReviewed(true);
    if (restart) setReports({});
    try {
      for (const [index, event] of batch.entries()) {
        if (stop.current || controller.signal.aborted) break;
        setProgress({ current: index + 1, total: batch.length });
        let failed = false;
        let needsReview = false;
        let comparison: Comparison | undefined;
        let messages: string[] = [];
        try {
          if (compare) {
            const result = await compareStaffing(event.id, departmentId, controller.signal);
            if (!result.revision) throw new Error();
            comparison = result;
            needsReview = result.reviewRequired > 0 || result.catalog === "limited";
          } else {
            const revision = reports[event.id]?.comparison?.revision;
            if (reviewed && !revision) continue;
            ({ messages, needsReview } = await refreshEventStaffing(event.id, departmentId, csrfToken, t, revision));
          }
        } catch (error) {
          failed = true;
          messages = [compare ? t("Could not compare ChurchTools staffing.") : error instanceof Error ? error.message : t("Could not refresh ChurchTools staffing.")];
        }
        if (controller.signal.aborted) return;
        if (selected.current.has(event.id)) {
          setReports(previous => ({ ...previous, [event.id]: { messages, failed, needsReview, comparison } }));
        }
      }
      if (!compare && !controller.signal.aborted) await onRefreshed?.(controller.signal);
    } finally {
      running.current = null;
      onBusy?.(false);
      setProgress(undefined);
    }
  }
  return <details className="stack">
    <summary>{title} ({targets.length})</summary>
    {events.length > targets.length && <small>{skipped} · {events.length - targets.length}</small>}
    {!progress && remaining.length < targets.length && <label>{results}
      <select value={active} onChange={e => setFilter(e.currentTarget.value as keyof typeof groups)}>
        {(Object.keys(groups) as Array<keyof typeof groups>).filter(key =>
          (key !== "changed" && key !== "unchanged") || groups[key].length > 0).map(key =>
          <option key={key} value={key} disabled={!groups[key].length}>{names[key]} ({groups[key].length})</option>)}
      </select>
    </label>}
    <ol aria-live="polite">{groups[active].map(event => <li key={event.id}>
      {formatUserDate(event.eventDate)} · {event.startTime} · <span data-no-translate>{event.title}</span>
      {reports[event.id]?.comparison?.positionsChanged !== undefined &&
        <strong> · {reports[event.id].comparison?.positionsChanged ? changed : unchanged}</strong>}
      {reports[event.id]?.comparison && <StaffingComparison comparison={reports[event.id].comparison!} t={t} />}
      {onOpenPositions && reports[event.id] && !reports[event.id].comparison && <button type="button" className="button button-quiet"
        disabled={Boolean(progress)} onClick={e => onOpenPositions(event, e.currentTarget, report => {
          if (selected.current.has(event.id)) setReports(previous => ({ ...previous, [event.id]: { ...report, failed: false } }));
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
      {(active === "all" || active === "review") && reviewEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(reviewEvents)}>{recheck} ({reviewEvents.length})</button>}
      {active === "all" && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void run(targets, true, true)}>{t("Compare ChurchTools staffing")} ({targets.length})</button>}
      {reviewed && ready.length > 0 && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void run(ready, false, false)}>{applyLabel} ({ready.length})</button>}
      {!reviewed && active === "all" && <button type="button" className="button button-secondary" disabled={disabled} onClick={() => void run(targets, true)}>{start}</button>}
      {(active === "all" || active === "failed") && failedEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(failedEvents)}>{retry} ({failedEvents.length})</button>}
      {(active === "all" || active === "pending") && remaining.length > 0 && remaining.length < targets.length && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(remaining)}>{resume} ({remaining.length})</button>}
    </>}
  </details>;
}
