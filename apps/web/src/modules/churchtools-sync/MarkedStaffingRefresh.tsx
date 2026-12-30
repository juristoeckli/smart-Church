import { useEffect, useRef, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { downloadServiceCsv } from "../../service-exports";
import { formatUserDate } from "../../date-format";
import { staffingReasonLabels } from "./staffing-review";
import { staffingRoleMatcher, responseChangeLabels, staffingGapCount, staffingGapKinds, compareStaffing, comparisonError, StaffingCsv, StaffingComparison, type Comparison, refreshEventStaffing, type StaffingRefreshReport } from "./EventStaffingRefresh";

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

type RosterTarget = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime" | "cancelledAt" | "importedFrom" | "churchToolsAttachmentSource" | "positions">;

export function MarkedStaffingRefresh<T extends RosterTarget>({ events, departmentId, csrfToken, t, onRefreshed, onOpenPositions, disabled, onBusy }: {
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
  onOpenPositions?: (event: T, trigger: HTMLButtonElement, update: (report: StaffingRefreshReport) => void, index?: number) => void;
  events: T[]; departmentId: string; csrfToken: string;
  t: (key: string) => string; onRefreshed?: (signal: AbortSignal) => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const searching = Boolean(query.trim());
  const matches = staffingRoleMatcher(query);
  const [gap, setGap] = useState("");
  const [heldIds, setHeldIds] = useState(new Set<string>());
  const [reviewed, setReviewed] = useState(false);
  const [progress, setProgress] = useState<{ current: number; total: number }>();
  const [filter, setFilter] = useState<"all" | "review" | "failed" | "pending" | "checked" | "empty" | "changed" | "unchanged" | "moved">("all");
  const [reports, setReports] = useState<Record<string, { comparison?: Comparison; outcome?: StaffingRefreshReport["outcome"]; noVisibleStaffing?: boolean; messages: string[]; failed: boolean; needsReview: boolean }>>({});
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
    setHeldIds(previous => new Set([...previous].filter(id => ids.has(id))));
    if (running.current) stop.current = true;
    setFilter("all");
    setGap("");
    setQuery("");
    setReports(previous => Object.keys(previous).every(id => ids.has(id))
      ? previous : Object.fromEntries(Object.entries(previous).filter(([id]) => ids.has(id))));
  }, [selection]);
  if (!targets.length) return null;
  const [title, start, halt, skipped, retry, resume, failedLabel] = labels[getActiveLanguage()];
  const [results, all, review, pending, checked, recheck] = resultLabels[getActiveLanguage()];
  const groups = {
    all: targets,
    moved: targets.filter(event => reports[event.id]?.comparison?.dateMismatch),
    empty: targets.filter(event => reports[event.id]?.noVisibleStaffing),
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
  const empty = { en: "No visible ChurchTools positions", de: "Keine sichtbaren ChurchTools-Dienste",
    fr: "Aucun poste ChurchTools visible", it: "Nessun ruolo ChurchTools visibile" }[getActiveLanguage()];
  const [moved, held] = {
    en: ["Different dates", "Excluded from bulk updates. Select Different dates to review and apply these rosters separately."],
    de: ["Abweichende Termine", "Von der Sammelaktualisierung ausgeschlossen. Wähle „Abweichende Termine“, um diese Dienstpläne separat zu prüfen und zu übernehmen."],
    fr: ["Dates différentes", "Exclus de la mise à jour groupée. Sélectionnez « Dates différentes » pour vérifier et appliquer ces plannings séparément."],
    it: ["Date diverse", "Esclusi dall’aggiornamento collettivo. Seleziona «Date diverse» per verificare e applicare questi turni separatamente."]
  }[getActiveLanguage()];
  const names = { all, moved, empty, review, failed: failedLabel, pending, checked, changed, unchanged };
  const active = groups[filter].length || gap || searching ? filter : "all";
  const [coverageLabel, positions, assignments, vacant, unverified, wholeEvent] = {
    en: ["Staffing gaps", "Fewer saved positions", "Fewer saved assignments", "Vacant after refresh", "Unverified after refresh", "Applying updates the entire event roster."],
    de: ["Dienstplanlücken", "Weniger gespeicherte Stellen", "Weniger gespeicherte Einteilungen", "Nach Aktualisierung offen", "Nach Aktualisierung ungeprüft", "Die Aktualisierung betrifft den gesamten Dienstplan des Anlasses."],
    fr: ["Écarts de planning", "Moins de postes enregistrés", "Moins d’affectations enregistrées", "Vacants après actualisation", "Non vérifiés après actualisation", "La mise à jour concerne tout le planning de l’événement."],
    it: ["Differenze nei turni", "Meno posti salvati", "Meno incarichi salvati", "Vacanti dopo l’aggiornamento", "Non verificati dopo l’aggiornamento", "L’aggiornamento riguarda tutti i turni dell’evento."],
  }[getActiveLanguage()];
  const gapLabels = { ...responseChangeLabels(), ...staffingReasonLabels(), positions, assignments, vacant, unverified };
  const gaps = new Map<string, { label: string; count: number; ids: Set<string> }>();
  const matching = searching ? groups[active].filter(event => reports[event.id]?.comparison?.roles.some(matches)) : groups[active];
  for (const event of matching) {
    for (const row of reports[event.id]?.comparison?.roles ?? []) {
      if (!matches(row)) continue;
      for (const kind of staffingGapKinds) {
        const count = staffingGapCount(row, kind);
        if (!count) continue;
        const key = JSON.stringify([kind, row.category, row.role]);
        const label = [gapLabels[kind], row.category, row.role].filter(Boolean).join(" · ");
        const entry = gaps.get(key) ?? { label, count: 0, ids: new Set<string>() };
        entry.count += count;
        entry.ids.add(event.id);
        gaps.set(key, entry);
      }
    }
  }
  const visible = gap ? matching.filter(event => gaps.get(gap)?.ids.has(event.id)) : matching;
  const ready = visible.filter(event => reports[event.id]?.comparison?.revision);
  const applicable = active === "moved" ? ready : ready.filter(event => !reports[event.id]?.comparison?.dateMismatch);
  const eventLabel = (item: T) => [item.eventDate, item.startTime, item.title].join(" · ");
  function openPositions(event: T, trigger: HTMLButtonElement, index?: number) {
    onOpenPositions?.(event, trigger, report => {
      if (selected.current.has(event.id)) setReports(previous => ({ ...previous, [event.id]: { ...report, failed: false } }));
    }, index);
  }
  const included = applicable.filter(event => !heldIds.has(event.id));
  const flagged = included.filter(event => reports[event.id]?.needsReview);
  const [deferWarnings, restoreVisible] = {
    en: ["Leave out rosters needing review", "Include all visible eligible rosters"],
    de: ["Prüfbedürftige Dienstpläne auslassen", "Alle sichtbaren zulässigen Dienstpläne einbeziehen"],
    fr: ["Écarter les plannings à vérifier", "Inclure tous les plannings visibles admissibles"],
    it: ["Escludi i turni da verificare", "Includi tutti i turni visibili idonei"],
  }[getActiveLanguage()];
  function setIncluded(batch: T[], include: boolean) {
    setHeldIds(previous => {
      const next = new Set(previous);
      for (const event of batch) {
        if (include) next.delete(event.id);
        else next.add(event.id);
      }
      return next;
    });
  }
  const [includeLabel, heldLabel] = {
    en: ["Include in refresh", "Left out of this refresh"],
    de: ["Bei Aktualisierung berücksichtigen", "Von dieser Aktualisierung ausgenommen"],
    fr: ["Inclure dans l’actualisation", "Exclus de cette actualisation"],
    it: ["Includi nell’aggiornamento", "Esclusi da questo aggiornamento"],
  }[getActiveLanguage()];
  const applyLabel = { en: "Apply compared rosters", de: "Verglichene Dienstpläne übernehmen",
    fr: "Appliquer les plannings comparés", it: "Applica i turni confrontati" }[getActiveLanguage()];
  const [overviewLabel, refreshedLabel, comparedLabel] = {
    en: ["Export event results", "Refreshed", "Compared"],
    de: ["Veranstaltungsergebnisse exportieren", "Aktualisiert", "Verglichen"],
    fr: ["Exporter les résultats par événement", "Actualisé", "Comparé"],
    it: ["Esporta risultati per evento", "Aggiornato", "Confrontato"],
  }[getActiveLanguage()];
  function exportOverview() {
    const selectedIds = new Set(included.map(item => item.id));
    downloadServiceCsv("churchtools-staffing-events.csv", [
      ["Date", "Start", "Event", "Status", "Review", "Refresh selection", "ChurchTools date (if different)",
        "Positions in ChurchTools", "Saved positions", "Proposed positions", "Roster change", "Catalog", "Refresh outcome"],
      ...visible.map(event => {
        const result = reports[event.id];
        const preview = result?.comparison;
        const outcome = result?.outcome;
        const status = !result ? pending : result.failed ? failedLabel : preview ? comparedLabel : refreshedLabel;
        const warnings = [result?.needsReview && review, result?.noVisibleStaffing && empty, preview?.dateMismatch && moved];
        const selection = !preview?.revision ? "" : selectedIds.has(event.id) ? includeLabel : heldLabel;
        return [event.eventDate, event.startTime ?? "", event.title, status, warnings.filter(Boolean).join(" · "), selection,
          preview?.dateMismatch?.sourceDate ?? "", preview?.sourcePositions ?? outcome?.sourcePositions ?? "", preview?.savedPositions ?? outcome?.savedPositions ?? "",
          preview?.proposedPositions ?? "", preview?.positionsChanged === undefined ? "" : preview.positionsChanged ? changed : unchanged,
          preview?.catalog ?? outcome?.catalog ?? "", outcome?.status ?? ""];
      }),
    ]);
  }

  async function run(batch: T[], restart = false, compare = reviewed) {
    if (running.current || disabled || !csrfToken) return;
    onBusy?.(true);
    const controller = new AbortController();
    running.current = controller;
    stop.current = false;
    if (!compare || restart || !(gap || searching)) {
      setFilter("all");
      setGap("");
      setQuery("");
    }
    if (compare) setReviewed(true);
    if (restart) setReports({});
    try {
      for (const [index, event] of batch.entries()) {
        if (stop.current || controller.signal.aborted) break;
        setProgress({ current: index + 1, total: batch.length });
        let failed = false;
        let needsReview = false;
        let noVisibleStaffing = false;
        let comparison: Comparison | undefined;
        let outcome: StaffingRefreshReport["outcome"] | undefined;
        let messages: string[] = [];
        try {
          if (compare) {
            const result = await compareStaffing(event.id, departmentId, controller.signal);
            if (!result.revision) throw new Error();
            comparison = result;
            noVisibleStaffing = result.sourcePositions === 0;
            needsReview = Boolean(result.dateMismatch) || noVisibleStaffing || result.roles.some(row => (row.reviewReasons?.fewerSource ?? 0) > 0)
              || (result.managedBefore ?? 0) > result.sourcePositions || result.reviewRequired > 0 || result.catalog === "limited";
          } else {
            const revision = reports[event.id]?.comparison?.revision;
            if (reviewed && !revision) continue;
            ({ messages, needsReview, noVisibleStaffing, outcome } = await refreshEventStaffing(event.id, departmentId, csrfToken, t, revision));
          }
        } catch (error) {
          failed = true;
          messages = [compare ? comparisonError(error, t) : error instanceof Error ? error.message : t("Could not refresh ChurchTools staffing.")];
        }
        if (controller.signal.aborted) return;
        if (selected.current.has(event.id)) {
          setReports(previous => ({ ...previous, [event.id]: { messages, failed, needsReview, noVisibleStaffing, comparison, outcome } }));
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
    {!progress && visible.length > 0 && remaining.length < targets.length && !searching && !gap &&
      <button type="button" className="button button-secondary staffing-event-results" onClick={exportOverview}>
        {overviewLabel} · CSV ({visible.length})
      </button>}
    {!progress && <StaffingCsv batch t={t} entries={ready.map(item => ({
      event: eventLabel(item), dateMismatch: reports[item.id].comparison!.dateMismatch,
      uncategorized: gap || searching ? undefined : reports[item.id].comparison!.uncategorized,
      roles: reports[item.id].comparison!.roles.filter(matches).filter(row => !gap || staffingGapKinds.some(kind =>
        JSON.stringify([kind, row.category, row.role]) === gap && staffingGapCount(row, kind) > 0))
    }))} />}
    {events.length > targets.length && <small>{skipped} · {events.length - targets.length}</small>}
    {!progress && remaining.length < targets.length && <label>{results}
      <select value={active} onChange={e => { setGap(""); setQuery(""); setFilter(e.currentTarget.value as keyof typeof groups); }}>
        {(Object.keys(groups) as Array<keyof typeof groups>).filter(key =>
          (key !== "moved" && key !== "empty" && key !== "changed" && key !== "unchanged") || key === active || groups[key].length > 0).map(key =>
          <option key={key} value={key} disabled={!groups[key].length}>{names[key]} ({groups[key].length})</option>)}
      </select>
    </label>}
    {!progress && (searching || groups[active].some(event => reports[event.id]?.comparison?.roles.length)) && <label>
      {{ en: "Find services by role or category", de: "Termine nach Dienst oder Kategorie suchen",
        fr: "Rechercher des événements par rôle ou catégorie", it: "Cerca eventi per ruolo o categoria" }[getActiveLanguage()]}
      <input type="search" className="marked-role-search" value={query}
        onChange={e => { setGap(""); setQuery(e.currentTarget.value); }} />
    </label>}
    {!progress && !searching && !gap && (active === "empty" || active === "moved") && <button type="button" className="button button-secondary"
      disabled={disabled} onClick={() => void run(groups[active], false, true)}>{t("Compare ChurchTools staffing")} ({groups[active].length})</button>}
    {!progress && (gaps.size > 0 || gap) && <label>{coverageLabel}
      <select value={gap} onChange={e => setGap(e.currentTarget.value)}>
        <option value="">{all} ({matching.length})</option>
        {gap && !gaps.has(gap) && <option value={gap} disabled>— (0)</option>}
        {[...gaps].sort((a, b) => a[1].label.localeCompare(b[1].label)).map(([key, entry]) =>
          <option key={key} value={key} data-no-translate>{entry.label} ({entry.count})</option>)}
      </select>
    </label>}
    {(gap || searching) && <small>{wholeEvent}</small>}
    {(gap || searching) && <p role="status">{results} ({visible.length})</p>}
    {!progress && reviewed && flagged.length > 0 && <button type="button" className="button button-secondary"
      disabled={disabled} onClick={() => setIncluded(flagged, false)}>{deferWarnings} ({flagged.length})</button>}
    {!progress && reviewed && applicable.length > included.length && <button type="button" className="button button-secondary"
      disabled={disabled} onClick={() => setIncluded(applicable, true)}>{restoreVisible} ({applicable.length})</button>}
    <ol aria-live="polite">{visible.map(event => <li key={event.id}>
      {formatUserDate(event.eventDate)} · {event.startTime} · <span data-no-translate>{event.title}</span>
      {reviewed && !progress && applicable.includes(event) && <label>
        <input type="checkbox" className="staffing-refresh-include" disabled={disabled}
          aria-label={includeLabel + " · " + eventLabel(event)} checked={!heldIds.has(event.id)}
          onChange={e => setIncluded([event], e.currentTarget.checked)} /> {includeLabel}
      </label>}
      {reports[event.id]?.comparison?.positionsChanged !== undefined &&
        <strong> · {reports[event.id].comparison?.positionsChanged ? changed : unchanged}</strong>}
      {reports[event.id]?.comparison && <StaffingComparison eventLabel={eventLabel(event)} comparison={reports[event.id].comparison!} t={t}
        positions={event.positions} disabled={Boolean(progress) || disabled}
        onPosition={onOpenPositions && ((index, trigger) => openPositions(event, trigger, index))} />}
      {onOpenPositions && reports[event.id] && <button type="button" className="button button-quiet"
        disabled={Boolean(progress) || disabled} onClick={e => openPositions(event, e.currentTarget)}>
        {{ en: "Open positions", de: "Dienste öffnen", fr: "Voir les postes", it: "Apri ruoli" }[getActiveLanguage()]}
        <span className="sr-only" data-no-translate> · {formatUserDate(event.eventDate)} · {event.startTime} · {event.title}</span>
      </button>}
      {reports[event.id]?.failed && <strong> · {failedLabel}</strong>}
      {reports[event.id]?.messages.map((message, index) => <div key={index}>{message}</div>)}
    </li>)}</ol>
    {progress ? <button type="button" className="button button-secondary" onClick={() => { stop.current = true; }}>
      {halt} ({progress.current}/{progress.total})
    </button> : <>
      {(gap || searching) && visible.length > 0 && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void run(visible, false, true)}>
        {{ en: "Recheck matching services", de: "Passende Anlässe erneut prüfen",
          fr: "Revérifier les événements correspondants", it: "Ricontrolla gli eventi corrispondenti" }[getActiveLanguage()]} ({visible.length})
      </button>}
      {!gap && !searching && (active === "all" || active === "review") && reviewEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(reviewEvents, false, true)}>{recheck} ({reviewEvents.length})</button>}
      {!gap && !searching && active === "all" && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void run(targets, true, true)}>{t("Compare ChurchTools staffing")} ({targets.length})</button>}
      {ready.length > applicable.length && <p role="status">{moved} ({ready.length - applicable.length}) · {held}</p>}
      {applicable.length > included.length && <p role="status">{heldLabel} ({applicable.length - included.length})</p>}
      {reviewed && included.length > 0 && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => void run(included, false, false)}>{applyLabel} ({included.length})</button>}
      {!searching && !reviewed && active === "all" && <button type="button" className="button button-secondary" disabled={disabled} onClick={() => void run(targets, true)}>{start}</button>}
      {!gap && !searching && (active === "all" || active === "failed") && failedEvents.length > 0 && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(failedEvents)}>{retry} ({failedEvents.length})</button>}
      {!gap && !searching && (active === "all" || active === "pending") && remaining.length > 0 && remaining.length < targets.length && <button type="button" className="button button-secondary"
        disabled={disabled} onClick={() => void run(remaining)}>{resume} ({remaining.length})</button>}
    </>}
  </details>;
}
