import { printAgendaView } from "../../print-agenda-view";
import { downloadServiceCsv } from "../../service-exports";
import { getActiveLanguage } from "../../i18n";
import { staffingPositionCounts, staffingReviewReasons, staffingReasonKeys, staffingReasonLabels } from "./staffing-review";
import { useState, useEffect } from "react";

type ServiceDates = { sourceDate: string; savedDate: string };

function dateWarning({ sourceDate, savedDate }: ServiceDates) {
  return {
    en: `ChurchTools lists this service on ${sourceDate}. Smart-Church lists it on ${savedDate}. Compare the roster before refreshing. Refreshing only updates staffing.`,
    de: `ChurchTools führt den Anlass am ${sourceDate}, Smart-Church am ${savedDate}. Vergleiche zuerst den Dienstplan. Nur die Dienste werden aktualisiert.`,
    fr: `La date est le ${sourceDate} dans ChurchTools et le ${savedDate} dans Smart-Church. Comparez le planning avant de mettre à jour les affectations. La date restera inchangée.`,
    it: `La data è ${sourceDate} in ChurchTools e ${savedDate} in Smart-Church. Confronta i turni prima di aggiornare gli incarichi. La data rimarrà invariata.`
  }[getActiveLanguage()];
}

type StaffingRefreshResult = {
  sourceEventId?: string;
  dateMismatch?: ServiceDates;
  managedBefore?: number;
  roleShortages?: { category: string; role: string; count: number }[];
  sourcePositions?: number;
  savedPositions?: number;
  imported?: number;
  filled?: number;
  contactsLinked?: number;
  responsesUpdated?: number;
  reopened?: number;
  redacted?: number;
  reviewRequired?: number;
  reviewReasons?: Record<string, number>;
  catalog?: "complete" | "limited";
  status?: "updated" | "current" | "no_visible_staffing" | "review_required";
  error?: string;
  code?: string;
};

function shorterRoster({ managedBefore, sourcePositions }: Pick<StaffingRefreshResult, "managedBefore" | "sourcePositions">) {
  if (!managedBefore || !sourcePositions || sourcePositions >= managedBefore) return "";
  return ({
    en: `ChurchTools returned ${sourcePositions} active positions. Previously imported positions: ${managedBefore}. Check for removed duties or changes in access.`,
    de: `ChurchTools liefert ${sourcePositions} aktive Dienste. Zuvor importierte Dienste: ${managedBefore}. Prüfe entfernte Dienste und Zugriffsrechte.`,
    fr: `ChurchTools renvoie ${sourcePositions} postes actifs. Postes importés auparavant : ${managedBefore}. Vérifiez les postes supprimés et les droits d’accès.`,
    it: `ChurchTools restituisce ${sourcePositions} incarichi attivi. Incarichi importati in precedenza: ${managedBefore}. Verifica gli incarichi rimossi e i permessi.`,
  })[getActiveLanguage()];
}

function omittedRosterAdvice(id?: string) {
  const omitted = {
    en: "ChurchTools omitted the roster. Saved assignments are unchanged.",
    de: "ChurchTools hat keinen Dienstplan übermittelt. Gespeicherte Einteilungen bleiben unverändert.",
    fr: "ChurchTools n’a pas transmis le planning. Les affectations enregistrées restent inchangées.",
    it: "ChurchTools non ha inviato i turni. Gli incarichi salvati restano invariati.",
  }[getActiveLanguage()];
  return [sourceEventLabel(id), omitted, staffingAccessAdvice()].filter(Boolean).join(" ");
}

function staffingAccessAdvice() {
  return ({
  en: "Check the event’s duty roster and the integration account’s access in ChurchTools.",
  de: "Prüfe den Dienstplan des Anlasses und die Zugriffsrechte des Integrationskontos in ChurchTools.",
  fr: "Vérifiez le planning de l’événement et les droits du compte d’intégration dans ChurchTools.",
  it: "Verifica i turni dell’evento e i permessi dell’account di integrazione in ChurchTools."
})[getActiveLanguage()];
}

export async function refreshEventStaffing(eventId: string, departmentId: string, csrfToken: string, t: (key: string) => string, revision?: string) {
  const response = await fetch("/api/modules/sync/churchtools/events/" + encodeURIComponent(eventId) + (revision ? "/staffing/reviewed" : "/staffing"), {
    method: "POST",
    headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(revision ? { "x-staffing-revision": revision } : {}) },
  });
  const result = await response.json().catch(() => null) as StaffingRefreshResult | null;
  if (!response.ok || !result) {
    if (result?.code === "roster_omitted") throw new Error(omittedRosterAdvice(result.sourceEventId));
    if (result?.code === "staffing_date_changed" && result.dateMismatch) throw new Error(dateWarning(result.dateMismatch));
    if (result?.code === "staffing_changed") throw new Error({
      en: "The roster changed. Compare again before refreshing.",
      de: "Der Dienstplan wurde geändert. Vor dem Aktualisieren erneut vergleichen.",
      fr: "Le planning a changé. Comparez à nouveau avant la mise à jour.",
      it: "I turni sono cambiati. Confrontali di nuovo prima di aggiornare.",
    }[getActiveLanguage()]);
    throw new Error(result?.code === "role_catalog_unavailable"
      ? t("The ChurchTools role catalog is unavailable. Check the integration account’s service permissions.")
      : result?.error ?? t("Could not refresh ChurchTools staffing."));
  }

  const noVisibleStaffing = result.status === "no_visible_staffing" || result.sourcePositions === 0;
  const added = result.imported ?? 0;
  const filled = result.filled ?? 0;
  const redacted = result.redacted ?? 0;
  const review = result.reviewRequired ?? 0;
  const warning = shorterRoster(result);
  const updates: string[] = warning ? [warning] : [];
  if (result.roleShortages?.length) {
    const roles = result.roleShortages.map(({ category, role, count }) =>
      [category, role].filter(Boolean).join(" · ") + " (" + count + ")");
    updates.push([staffingReasonLabels().fewerSource, ...roles].join(" — "));
  }
  if (added) updates.push(t("Added {count} ChurchTools staffing positions.").replace("{count}", String(added)));
  if (filled) updates.push(t("Filled {count} existing ChurchTools staffing positions.").replace("{count}", String(filled)));
  if (result.contactsLinked) updates.push(t("Linked {count} ChurchTools assignments to local contacts.").replace("{count}", String(result.contactsLinked)));
  if (result.reopened) updates.push(t("ChurchTools marked {count} previously unresolved positions as vacant.").replace("{count}", String(result.reopened)));
  if (result.responsesUpdated) updates.push(t("Updated {count} ChurchTools staffing responses.").replace("{count}", String(result.responsesUpdated)));
  if (redacted) updates.push(t("Updated {count} positions with concealed assignees.").replace("{count}", String(redacted)));
  if (review) updates.push(t("Some ChurchTools staffing positions need review ({count}).").replace("{count}", String(review)));
  if (review) updates.push(...staffingReviewReasons(result.reviewReasons));
  if (result.catalog === "limited") {
    updates.push(t("ChurchTools returned an incomplete role catalog. Some positions may be missing details."));
  }
  if (!noVisibleStaffing && result.status === "current" && !updates.length) updates.push(t("All visible ChurchTools staffing positions are already represented."));
  const unknown = !result.status && result.sourcePositions == null && !added && !filled && !redacted
    && !result.contactsLinked && !result.reopened && !result.responsesUpdated;
  if (unknown) {
    updates.push({
      en: "The refresh did not confirm whether positions are visible. Compare staffing to verify the roster.",
      de: "Die Aktualisierung hat die Sichtbarkeit der Dienste nicht bestätigt. Vergleiche den Dienstplan.",
      fr: "La mise à jour n’a pas confirmé la visibilité des services. Comparez le planning.",
      it: "L’aggiornamento non ha confermato la visibilità degli incarichi. Confronta i turni."
    }[getActiveLanguage()]);
  }
  if (noVisibleStaffing) {
    updates.push(t("ChurchTools returned no visible staffing positions for this event."), staffingAccessAdvice());
  }
  if (typeof result.sourcePositions === "number" && typeof result.savedPositions === "number") {
    updates.push(staffingPositionCounts(result.sourcePositions, result.savedPositions));
  }
  return {
    messages: updates, noVisibleStaffing,
    outcome: { status: result.status, sourcePositions: result.sourcePositions,
      savedPositions: result.savedPositions, catalog: result.catalog },
    needsReview: Boolean(warning || result.roleShortages?.length) || review > 0 || result.catalog === "limited" || result.status === "review_required"
      || noVisibleStaffing || unknown,
  };
}

export type StaffingRefreshReport = Awaited<ReturnType<typeof refreshEventStaffing>>;

type Coverage = { assigned: number; vacant: number; unverified: number; pending?: number; accepted?: number };

function responseLabels() {
  return {
    en: ["Pending", "Accepted"], de: ["Angefragt", "Zugesagt"],
    fr: ["En attente", "Accepté"], it: ["In attesa", "Accettato"]
  }[getActiveLanguage()];
}

function missingResponses(coverage?: Coverage) {
  if (coverage?.assigned == null || coverage.pending == null || coverage.accepted == null) return undefined;
  return Math.max(0, coverage.assigned - coverage.pending - coverage.accepted);
}

function missingResponseLabel() {
  return { en: "Response unavailable", de: "Antwort nicht verfügbar",
    fr: "Réponse indisponible", it: "Risposta non disponibile" }[getActiveLanguage()];
}

function coverageCell(total: number, coverage?: Coverage) {
  const [assigned, vacant, unverified] = {
    en: ["assigned", "vacant", "unverified"],
    de: ["besetzt", "offen", "nicht verifiziert"],
    fr: ["attribués", "vacants", "non vérifiés"],
    it: ["assegnati", "liberi", "non verificati"],
  }[getActiveLanguage()];
  const [pending, accepted] = responseLabels();
  const missing = missingResponses(coverage);
  const details = coverage && [
    coverage.assigned && coverage.assigned + " " + assigned,
    coverage.pending && coverage.pending + " " + pending,
    coverage.accepted && coverage.accepted + " " + accepted,
    missing && missing + " " + missingResponseLabel(),
    coverage.vacant && coverage.vacant + " " + vacant,
    coverage.unverified && coverage.unverified + " " + unverified,
  ].filter(Boolean).join(" · ");
  return <td>{total}{details && <small style={{display:"block"}}>{details}</small>}</td>;
}

export type Comparison = {
  positionsChanged?: boolean;
  reopened?: number;
  revision?: string;
  uncategorized?: Record<string, number>;
  roles: { responseChanges?: number; role: string; category: string; source: number; saved: number; proposed: number;
    reviewReasons?: Record<string, number>;
    coverage?: Record<"source" | "saved" | "proposed", Coverage> }[];
  managedBefore?: number;
  dateMismatch?: ServiceDates; sourceEventId?: string; sourcePositions: number; savedPositions: number; proposedPositions: number; catalog: string;
  filled: number; imported: number; reviewRequired: number; contactsLinked: number; responsesUpdated: number; redacted: number;
};

type PositionLinks = {
  positions?: readonly { name: string; category?: string | null }[];
  onPosition?: (index: number, trigger: HTMLButtonElement) => void;
  disabled?: boolean;
};

export function EventStaffingRefresh(props: Parameters<typeof ScopedStaffingRefresh>[0]) {
  return <ScopedStaffingRefresh key={props.departmentId + ":" + props.eventId} {...props} />;
}

function ScopedStaffingRefresh({ eventId, departmentId, csrfToken, onRefreshed, t, disabled, eventLabel, onBusy, onMessages, positions, onPosition }: PositionLinks & {
  eventLabel?: string; onBusy?: (busy: boolean) => void; onMessages?: (messages: string[]) => void;
  eventId: string;
  departmentId: string;
  csrfToken: string;
  onRefreshed?: (report: StaffingRefreshReport) => Promise<void>;
  t: (key: string) => string;
}) {
  const [busy, setBusy] = useState(false);
  const [comparison, setComparison] = useState<Comparison>();
  const [reviewRequired, setReviewRequired] = useState(false);
  const [comparing, setComparing] = useState(false);
  useEffect(() => {
    if (!comparing) return;
    const controller = new AbortController();
    async function compare() {
      try {
        const result = await compareStaffing(eventId, departmentId, controller.signal);
        if (!controller.signal.aborted) setComparison(result);
      } catch (error) {
        if (!controller.signal.aborted) setError(comparisonError(error, key => key));
      } finally {
        if (!controller.signal.aborted) setComparing(false);
      }
    }
    void compare();
    return () => controller.abort();
  }, [comparing, departmentId, eventId]);
  const [messages, setMessages] = useState<string[]>([]);
  const [error, setError] = useState("");

  async function refresh() {
    if (busy || disabled || comparing || (reviewRequired && !comparison?.revision)) return;
    setComparison(undefined);
    onBusy?.(true);
    setBusy(true);
    setMessages([]);
    setError("");
    try {
      const report = await refreshEventStaffing(eventId, departmentId, csrfToken, t, comparison?.revision);
      setReviewRequired(false);
      // A scheduled sync or another administrator may have updated this event already.
      onMessages?.(report.messages);
      await onRefreshed?.(report);
      if (!onMessages) setMessages(report.messages);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("Could not refresh ChurchTools staffing."));
    } finally {
      onBusy?.(false);
      setBusy(false);
    }
  }

  return <div className="stack">
    <button type="button" className="button button-secondary" disabled={busy || disabled || comparing}
      aria-label={eventLabel ? t("Compare ChurchTools staffing") + " · " + eventLabel : undefined}
      onClick={() => { setComparison(undefined); setError(""); setMessages([]); setReviewRequired(true); setComparing(true); }}>
      {t(comparing ? "Comparing staffing…" : "Compare ChurchTools staffing")}
    </button>
    {comparison && !comparison.revision && <p role="alert">{t("Refresh unavailable. Compare again after updating the server.")}</p>}
    {comparison && <StaffingComparison positions={positions} onPosition={onPosition} disabled={disabled || busy || comparing}
      eventLabel={eventLabel ?? eventId} comparison={comparison} t={t} />}
    <button type="button" className="button button-secondary" disabled={busy || disabled || comparing || (reviewRequired && !comparison?.revision)} aria-label={eventLabel ? t("Refresh ChurchTools staffing") + " · " + eventLabel : undefined}
      onClick={() => void refresh()}>{t(busy ? "Refreshing staffing…" : "Refresh ChurchTools staffing")}</button>
    {messages.length > 0 && <ul role="status">{messages.map(message => <li key={message}>{message}</li>)}</ul>}
    {error && <p role="alert">{t(error)}</p>}
  </div>;
}

function sourceEventLabel(id?: string) {
  if (typeof id !== "string" || !/^[1-9][0-9]{0,15}$/.test(id)) return "";
  return { en: "ChurchTools event", de: "ChurchTools-Termin", fr: "Événement ChurchTools", it: "Evento ChurchTools" }[getActiveLanguage()] + " #" + id;
}

class ComparisonFailure extends Error {}

export function comparisonError(error: unknown, t: (key: string) => string) {
  return error instanceof ComparisonFailure ? error.message : t("Could not compare ChurchTools staffing.");
}

export async function compareStaffing(eventId: string, departmentId: string, signal: AbortSignal): Promise<Comparison> {
  const response = await fetch("/api/modules/sync/churchtools/events/" + encodeURIComponent(eventId) + "/staffing/comparison", {
    headers: { "x-department-id": departmentId }, cache: "no-store", signal,
  });
  const result = await response.json();
  if (!response.ok && result?.code === "roster_omitted") {
    throw new ComparisonFailure(omittedRosterAdvice(result.sourceEventId));
  }
  if (!response.ok && result?.code === "role_catalog_unavailable") throw new ComparisonFailure(
    "The ChurchTools role catalog is unavailable. Check the integration account’s service permissions.");
  if (!response.ok || !Array.isArray(result?.roles)) throw new Error();
  return result;
}

export function responseChangeLabels() {
  const [moreAccepted, fewerAccepted, morePending, fewerPending] = {
    en: ["More acceptances after refresh", "Fewer acceptances after refresh", "More pending after refresh", "Fewer pending after refresh"],
    de: ["Mehr Zusagen nach Aktualisierung", "Weniger Zusagen nach Aktualisierung", "Mehr offene Anfragen nach Aktualisierung", "Weniger offene Anfragen nach Aktualisierung"],
    fr: ["Plus de confirmations après actualisation", "Moins de confirmations après actualisation", "Plus de demandes en attente après actualisation", "Moins de demandes en attente après actualisation"],
    it: ["Più conferme dopo l’aggiornamento", "Meno conferme dopo l’aggiornamento", "Più richieste in sospeso dopo l’aggiornamento", "Meno richieste in sospeso dopo l’aggiornamento"]
  }[getActiveLanguage()];
  const responseChanges = { en: "Response changes", de: "Antwortänderungen", fr: "Changements de réponse", it: "Modifiche alle risposte" }[getActiveLanguage()];
  const [moreAssigned, fewerAssigned, moreVacant, fewerVacant, moreUnverified, fewerUnverified] = {
    en: ["More assignments after refresh", "Fewer assignments after refresh", "More vacancies after refresh", "Fewer vacancies after refresh", "More unverified after refresh", "Fewer unverified after refresh"],
    de: ["Mehr Besetzungen nach Aktualisierung", "Weniger Besetzungen nach Aktualisierung", "Mehr offene Dienste nach Aktualisierung", "Weniger offene Dienste nach Aktualisierung", "Mehr ungeprüfte Dienste nach Aktualisierung", "Weniger ungeprüfte Dienste nach Aktualisierung"],
    fr: ["Plus d’affectations après actualisation", "Moins d’affectations après actualisation", "Plus de postes vacants après actualisation", "Moins de postes vacants après actualisation", "Plus de postes non vérifiés après actualisation", "Moins de postes non vérifiés après actualisation"],
    it: ["Più assegnazioni dopo l’aggiornamento", "Meno assegnazioni dopo l’aggiornamento", "Più posti vacanti dopo l’aggiornamento", "Meno posti vacanti dopo l’aggiornamento", "Più incarichi non verificati dopo l’aggiornamento", "Meno incarichi non verificati dopo l’aggiornamento"],
  }[getActiveLanguage()];
  return { moreAssigned, fewerAssigned, moreVacant, fewerVacant, moreUnverified, fewerUnverified, missingResponses: missingResponseLabel() + " · ChurchTools", responseChanges, moreAccepted, fewerAccepted, morePending, fewerPending };
}

const coverageChanges = {
  moreAccepted: "accepted", fewerAccepted: "accepted", morePending: "pending", fewerPending: "pending",
  moreAssigned: "assigned", fewerAssigned: "assigned", moreVacant: "vacant", fewerVacant: "vacant",
  moreUnverified: "unverified", fewerUnverified: "unverified",
} as const satisfies Record<string, keyof Coverage>;
export const staffingGapKinds = ["positions", "assignments", "vacant", "unverified", "missingResponses", "responseChanges", ...Object.keys(coverageChanges) as (keyof typeof coverageChanges)[], ...staffingReasonKeys] as const;

export function staffingGapCount(row: Comparison["roles"][number], kind: typeof staffingGapKinds[number]) {
  if (kind === "missingResponses") return missingResponses(row.coverage?.source) ?? 0;
  if (kind === "responseChanges") return row.responseChanges ?? 0;
  if (kind === "positions") return Math.max(0, row.source - row.saved);
  if (kind === "assignments") {
    const source = row.coverage?.source?.assigned;
    const saved = row.coverage?.saved?.assigned;
    return source == null || saved == null ? 0 : Math.max(0, source - saved);
  }
  if (kind === "vacant" || kind === "unverified") return row.coverage?.proposed?.[kind] ?? 0;
  if (Object.hasOwn(coverageChanges, kind)) {
    const field = coverageChanges[kind as keyof typeof coverageChanges];
    const saved = row.coverage?.saved?.[field];
    const proposed = row.coverage?.proposed?.[field];
    if (saved == null || proposed == null) return 0;
    return Math.max(0, kind.startsWith("more") ? proposed - saved : saved - proposed);
  }
  const count = row.reviewReasons?.[kind];
  return count && Number.isInteger(count) && count > 0 ? count : 0;
}

export function StaffingCsv({ entries, t, batch = false }: {
  entries: { event: string; dateMismatch?: ServiceDates; roles: Comparison["roles"]; uncategorized?: Comparison["uncategorized"] }[];
  t: (key: string) => string;
  batch?: boolean;
}) {
  const [single, multiple, assigned, vacant, unknown] = {
    en: ["Export visible roles", "Export matching roles across events", "Assigned", "Vacant", "Unverified"],
    de: ["Sichtbare Dienste exportieren", "Passende Dienste aller Termine exportieren", "Besetzt", "Offen", "Ungeprüft"],
    fr: ["Exporter les rôles visibles", "Exporter les rôles correspondants des événements", "Attribués", "Vacants", "Non vérifiés"],
    it: ["Esporta ruoli visibili", "Esporta ruoli corrispondenti degli eventi", "Assegnati", "Vacanti", "Non verificati"]
  }[getActiveLanguage()];
  if (!entries.some(entry => entry.roles.length || staffingReviewReasons(entry.uncategorized).length)) return null;
  const [printLabel, blocked] = {
    en: ["Print visible roles", "Allow pop-ups to print the comparison."],
    de: ["Sichtbare Dienste drucken", "Für den Vergleich bitte Pop-ups erlauben."],
    fr: ["Imprimer les rôles visibles", "Autorisez les fenêtres contextuelles pour imprimer la comparaison."],
    it: ["Stampa ruoli visibili", "Consenti i popup per stampare il confronto."],
  }[getActiveLanguage()];
  const stages = ["source", "saved", "proposed"] as const;
  function exportComparison(print = false) {
    const labels = { source: "ChurchTools", saved: t("Saved"), proposed: t("After refresh") };
    const columns = stages.flatMap(stage => [t("Positions"), assigned, vacant, unknown].map(label => labels[stage] + " · " + label));
    const dateColumns = entries.some(entry => entry.dateMismatch) ? {
      en: ["Conflicting Smart-Church date", "Conflicting ChurchTools date"],
      de: ["Abweichendes Smart-Church-Datum", "Abweichendes ChurchTools-Datum"],
      fr: ["Date Smart-Church différente", "Date ChurchTools différente"],
      it: ["Data Smart-Church diversa", "Data ChurchTools diversa"]
    }[getActiveLanguage()] : [];
    const dates = (entry: typeof entries[number]) => dateColumns.length
      ? [entry.dateMismatch?.savedDate ?? "", entry.dateMismatch?.sourceDate ?? ""] : [];
    const unclassifiedCount = (entry: typeof entries[number]) => staffingReasonKeys.reduce((sum, key) => {
      const value = entry.uncategorized?.[key] ?? 0;
      return sum + (Number.isInteger(value) && value > 0 ? value : 0);
    }, 0);
    if (print) {
      const table = document.createElement("table");
      const header = table.createTHead().insertRow();
      for (const label of [t("Event"), t("Role"), ...stages.map(stage => labels[stage]), t("Needs review")]) {
        const cell = document.createElement("th");
        cell.textContent = label;
        header.append(cell);
      }
      const body = table.createTBody();
      const counts = [t("Positions"), assigned, vacant, unknown, ...responseLabels(), missingResponseLabel()];
      const metric = (label: string, value: string | number) => value === "" ? "" : label + " · " + value;
      for (const entry of entries) {
        const datesText = dates(entry).map((value, i) => metric(dateColumns[i], value));
        const event = [entry.event, ...datesText].filter(Boolean).join("\n");
        function addRow(values: string[]) {
          const tr = body.insertRow();
          for (const value of values) tr.insertCell().textContent = value;
        }
        for (const role of entry.roles) {
          const details = stages.map(stage => {
            const coverage = role.coverage?.[stage];
            return [role[stage], coverage?.assigned, coverage?.vacant, coverage?.unverified, coverage?.pending, coverage?.accepted, missingResponses(coverage)]
              .map((value, i) => metric(counts[i], value ?? "")).filter(Boolean).join("\n");
          });
          const reasons = [...staffingReviewReasons(role.reviewReasons),
            metric(responseChangeLabels().responseChanges, role.responseChanges ?? "")];
          addRow([event, [role.category, role.role].filter(Boolean).join("\n"), ...details, reasons.filter(Boolean).join("\n")]);
        }
        const other = staffingReviewReasons(entry.uncategorized);
        if (other.length) addRow([event, "", metric(t("Positions"), unclassifiedCount(entry)), "", "", other.join("\n")]);
      }
      if (!printAgendaView(table, printLabel, "ChurchTools · " + body.rows.length)) window.alert(blocked);
      return;
    }
    const rows = entries.flatMap(entry => entry.roles.map(row => [
      entry.event, row.category ?? "", row.role, ...stages.flatMap(stage => {
        const counts = row.coverage?.[stage];
        return [row[stage], counts?.assigned ?? "", counts?.vacant ?? "", counts?.unverified ?? ""];
      }), staffingReviewReasons(row.reviewReasons).join(" · "),
      row.responseChanges ?? "", ...stages.flatMap(stage => [row.coverage?.[stage]?.pending ?? "", row.coverage?.[stage]?.accepted ?? ""]), ...stages.map(stage => missingResponses(row.coverage?.[stage]) ?? ""), ...dates(entry)
    ]));
    // Assignments without a role have no reliable saved or proposed counterpart.
    for (const entry of entries) {
      const reasons = staffingReviewReasons(entry.uncategorized);
      if (!reasons.length) continue;
      const count = unclassifiedCount(entry);
      rows.push([entry.event, "", "", count, ...columns.slice(1).map(() => ""),
        reasons.join(" · "), "", ...stages.flatMap(() => ["", "", ""]), ...dates(entry)]);
    }
    downloadServiceCsv("churchtools-staffing.csv", [
      [t("Event"), t("Category"), t("Role"), ...columns, t("Needs review"),
        responseChangeLabels().responseChanges, ...stages.flatMap(stage => responseLabels().map(label => labels[stage] + " · " + label)), ...stages.map(stage => labels[stage] + " · " + missingResponseLabel()), ...dateColumns], ...rows
    ]);
  }
  return <>
    <button type="button" className="button button-secondary" onClick={() => exportComparison()}>{batch ? multiple : single} (CSV)</button>
    <button type="button" className="button button-secondary" onClick={() => exportComparison(true)}>{printLabel}</button>
  </>;
}

export function staffingRoleMatcher(query: string) {
  const terms = query.normalize("NFC").toLowerCase().split(/\s+/u).filter(Boolean);
  return (row: Comparison["roles"][number]) => {
    const text = [row.category, row.role].join(" ").normalize("NFC").toLowerCase();
    return terms.every(term => text.includes(term));
  };
}

export function StaffingComparison({ comparison, t, eventLabel, positions, onPosition, disabled }: PositionLinks & {
  eventLabel: string; comparison: Comparison; t: (key: string) => string }) {
  const [roleSearch, setRoleSearch] = useState("");
  const [issuesOnly, setIssuesOnly] = useState(false);
  const [gap, setGap] = useState("");
  const [all, fewer, fewerAssigned, vacant, unknown, scope, empty] = {
    en: ["All staffing roles", "Fewer saved positions", "Fewer saved assignments", "Vacant after refresh", "Unverified after refresh", "Refresh applies to the whole event.", "No matching roles."],
    de: ["Alle Dienste", "Weniger gespeicherte Stellen", "Weniger gespeicherte Einteilungen", "Nach Aktualisierung offen", "Nach Aktualisierung ungeprüft", "Die Aktualisierung gilt für die gesamte Veranstaltung.", "Keine passenden Dienste."],
    fr: ["Tous les rôles", "Moins de postes enregistrés", "Moins d’affectations enregistrées", "Vacants après actualisation", "Non vérifiés après actualisation", "L’actualisation concerne tout l’événement.", "Aucun rôle correspondant."],
    it: ["Tutti i ruoli", "Meno posti salvati", "Meno incarichi salvati", "Vacanti dopo l’aggiornamento", "Non verificati dopo l’aggiornamento", "L’aggiornamento riguarda l’intero evento.", "Nessun ruolo corrispondente."],
  }[getActiveLanguage()];
  const labels = { ...responseChangeLabels(), ...staffingReasonLabels(), positions: fewer, assignments: fewerAssigned, vacant, unverified: unknown };
  const filters = staffingGapKinds.map(id => ({
    id, label: labels[id], rows: comparison.roles.filter(row => staffingGapCount(row, id) > 0),
  })).filter(filter => filter.rows.length);
  const selected = filters.find(filter => filter.id === gap);
  const hasIssues = comparison.roles.some(row => staffingReviewReasons(row.reviewReasons).length > 0);
  const review = hasIssues && issuesOnly;
  const matches = staffingRoleMatcher(roleSearch);
  const filtered = selected || review || Boolean(roleSearch.trim());
  const visible = (selected?.rows ?? comparison.roles).filter(row => {
    return (!review || staffingReviewReasons(row.reviewReasons).length > 0) && matches(row);
  });
  return <section>
    <p role="status">{t("Staffing preview. No changes saved.")}</p>
    {shorterRoster(comparison) && <p role="alert">{shorterRoster(comparison)}</p>}
    {sourceEventLabel(comparison.sourceEventId) && <p>{sourceEventLabel(comparison.sourceEventId)}</p>}
    {comparison.dateMismatch && <p role="alert">{dateWarning(comparison.dateMismatch)}</p>}
    {comparison.sourcePositions === 0 && <p role="alert">{t("ChurchTools returned no visible staffing positions for this event.")} {staffingAccessAdvice()}</p>}
    {comparison.catalog === "limited" && <p>{t("Some ChurchTools role definitions are unavailable.")}</p>}
    {comparison.roles.length > 0 && <label>
      {{en: "Find role or category", de: "Dienst oder Kategorie suchen", fr: "Rechercher un rôle ou une catégorie",
        it: "Cerca ruolo o categoria"}[getActiveLanguage()]}
      <input className="staffing-role-search" type="search" value={roleSearch} onChange={e => setRoleSearch(e.currentTarget.value)} />
    </label>}
    {filters.length > 0 && <select className="staffing-role-gap" aria-label={all} value={selected?.id ?? ""} onChange={e => setGap(e.currentTarget.value)}>
      <option value="">{all} ({comparison.roles.length})</option>
      {filters.map(filter => <option key={filter.id} value={filter.id}>{filter.label} ({filter.rows.length})</option>)}
    </select>}
    {hasIssues &&
      <label><input type="checkbox" checked={issuesOnly} onChange={e => setIssuesOnly(e.currentTarget.checked)} />
        {{ en: "Only roles needing review", de: "Nur zu prüfende Dienste", fr: "Rôles à vérifier uniquement", it: "Solo ruoli da verificare" }[getActiveLanguage()]}
      </label>}
    <StaffingCsv entries={[{ event: eventLabel, dateMismatch: comparison.dateMismatch, roles: visible, uncategorized: selected || roleSearch.trim() ? undefined : comparison.uncategorized }]} t={t} />
    {filtered && <p>{scope}</p>}
    {!visible.length && filtered && <p role="status">{empty}</p>}
    {staffingReviewReasons(comparison.uncategorized).map(reason => <p key={reason}>{reason}</p>)}
    <div className="table-scroll"><table className="people-table">
      <thead><tr><th>{t("Role")}</th><th>ChurchTools</th><th>{t("Saved")}</th><th>{t("After refresh")}</th></tr></thead>
      <tbody>{visible.map((row, i) => <tr key={i}>
        <th scope="row"><span data-no-translate>{[row.category, row.role].filter(Boolean).join(" · ")}</span>
          {Boolean(row.responseChanges) && <small style={{display:"block"}}>{labels.responseChanges} ({row.responseChanges})</small>}
          {staffingReviewReasons(row.reviewReasons).map(reason => <small style={{display:"block"}} key={reason}>{reason}</small>)}
          {onPosition && row.saved > 0 && positions?.map((slot, index) =>
            slot.name.trim() === row.role && (slot.category?.trim() ?? "") === row.category &&
            <button type="button" className="button button-quiet" key={index} disabled={disabled}
              onClick={e => onPosition(index, e.currentTarget)}>
              {{en: "Open position", de: "Dienst öffnen", fr: "Voir le poste", it: "Apri ruolo"}[getActiveLanguage()]} #{index + 1}
              <span className="sr-only" data-no-translate> · {eventLabel} · {row.category} · {row.role}</span>
            </button>)}
        </th>
        {coverageCell(row.source, row.coverage?.source)}
        {coverageCell(row.saved, row.coverage?.saved)}
        {coverageCell(row.proposed, row.coverage?.proposed)}
      </tr>)}</tbody>
      {!filtered && <tfoot><tr><th scope="row">{t("Total")}</th><td>{comparison.sourcePositions}</td>
        <td>{comparison.savedPositions}</td><td>{comparison.proposedPositions}</td></tr></tfoot>}
    </table></div>
    <p>{[[t("New positions"), comparison.imported], [t("Filled positions"), comparison.filled],
      [t("Linked contacts"), comparison.contactsLinked], [t("Response changes"), comparison.responsesUpdated],
      [{ en: "Reopened positions", de: "Wieder offene Dienste", fr: "Postes rouverts", it: "Posti riaperti" }[getActiveLanguage()], comparison.reopened ?? 0],
      [t("Concealed assignments"), comparison.redacted], [t("Needs review"), comparison.reviewRequired]]
      .map(([label, count]) => label + " " + count).join(" · ")}</p>
  </section>;
}
