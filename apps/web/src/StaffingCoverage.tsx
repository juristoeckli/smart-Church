import { Fragment, useState, type ReactNode } from "react";
import { RosterTeamNotes } from "./RosterTeamNotes";
import { matchesTeamStaffing, staffingLabel } from "./staffing-directory";
import { scheduledRoleCues } from "./RunSheetStaffing";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";
import { downloadServiceCsv, printHtml } from "./service-exports";
import type { StaffingMatrix } from "./StaffingRosterMatrix";
import type { ServiceEvent } from "@smart-church/contracts";

const copy = {
  en: ["Role coverage", "Visible positions only. Cancelled events are excluded.", "Export coverage", "Print coverage", "Category", "Role", "Total", "Unfilled", "Declined", "Requested", "Confirmed", "Assigned", "Needs cover"],
  de: ["Dienstbesetzung", "Nur sichtbare Dienste ohne abgesagte Anlässe.", "Besetzung exportieren", "Besetzung drucken", "Kategorie", "Dienst", "Gesamt", "Offen", "Abgelehnt", "Angefragt", "Bestätigt", "Eingeteilt", "Ersatz nötig"],
  fr: ["Couverture des services", "Postes visibles uniquement, hors événements annulés.", "Exporter le bilan", "Imprimer le bilan", "Catégorie", "Rôle", "Total", "Vacants", "Refusés", "Demandés", "Confirmés", "Attribués", "À couvrir"],
  it: ["Copertura dei turni", "Solo ruoli visibili, esclusi gli eventi annullati.", "Esporta riepilogo", "Stampa riepilogo", "Categoria", "Ruolo", "Totale", "Vacanti", "Rifiutati", "Richiesti", "Confermati", "Assegnati", "Da coprire"],
};

const followUpLabels = {
  en: ["Positions by event", "Date", "Time", "Event", "Location", "Position", "Status", "No matching positions", "Export positions", "Print positions"],
  de: ["Dienste nach Anlass", "Datum", "Zeit", "Anlass", "Ort", "Position", "Status", "Keine passenden Dienste", "Dienste exportieren", "Dienste drucken"],
  fr: ["Postes par événement", "Date", "Heure", "Événement", "Lieu", "Poste", "Statut", "Aucun poste correspondant", "Exporter les postes", "Imprimer les postes"],
  it: ["Turni per evento", "Data", "Ora", "Evento", "Luogo", "Posizione", "Stato", "Nessun turno corrispondente", "Esporta turni", "Stampa turni"],
};

const coverageStatuses = ["Unfilled", "Declined", "Requested", "Confirmed", "Assigned"];

type CoverageSlot = { event: ServiceEvent; index: number; label: string };
type DutyGroups = Map<string, CoverageSlot[]>;

function addDuty(groups: DutyGroups, status: string, slot: CoverageSlot) {
  const entries = groups.get(status);
  if (entries) entries.push(slot);
  else groups.set(status, [slot]);
}

export function eventCoverageRows(matrix: StaffingMatrix) {
  return matrix.rows.flatMap(row => {
    if (row.event.cancelledAt) return [];
    const roles = [...row.roles.values()].flat();
    if (!roles.length) return [];
    const duties: DutyGroups = new Map();
    const gaps = roles.flatMap(role => {
      addDuty(duties, role.status, { event: row.event, index: role.index,
        label: [role.name, role.assignee, "#" + (role.index + 1)].filter(Boolean).join(" · ") });
      if (role.status !== "Unfilled" && role.status !== "Declined") return [];
      return [{ event: row.event, index: role.index, label: role.name + " · #" + (role.index + 1) }];
    });
    return [{
      key: "event:" + row.event.id, gaps, duties,
      cells: [row.date, row.time, row.event.title, row.location, roles.length,
        ...coverageStatuses.map(status => duties.get(status)?.length ?? 0), gaps.length],
    }];
  });
}

export function coverageRows(matrix: StaffingMatrix, byCategory = false) {
  return matrix.categories.flatMap(category => {
    const names = new Set<string>();
    const roles = new Map<string, {
      name: string; duties: DutyGroups; total: number;
      gaps: { event: ServiceEvent; index: number; label: string }[];
    }>();
    for (const row of matrix.rows) {
      if (row.event.cancelledAt) continue;
      for (const role of row.roles.get(category.key) ?? []) {
        const name = role.name.trim().normalize("NFC");
        names.add(name.toLowerCase());
        const key = byCategory ? "" : name.toLowerCase();
        if (!roles.has(key)) roles.set(key, { name, duties: new Map(), total: 0, gaps: [] });
        const item = roles.get(key)!;
        item.total++;
        addDuty(item.duties, role.status, { event: row.event, index: role.index,
          label: [row.date, row.time, row.event.title, byCategory && name, role.assignee, "#" + (role.index + 1)].filter(Boolean).join(" · ") });
        if (role.status === "Unfilled" || role.status === "Declined") item.gaps.push({
          event: row.event, index: role.index, label: [row.date, row.time, row.event.title, ...(byCategory ? [name] : []), "#" + (role.index + 1)].join(" · "),
        });
      }
    }
    return Array.from(roles, ([key, item]) => ({
      key: JSON.stringify([category.key, key]), gaps: item.gaps, duties: item.duties,
      cells: [category.name, byCategory ? names.size : item.name, item.total, ...coverageStatuses
        .map(status => item.duties.get(status)?.length ?? 0), item.gaps.length],
    }));
  });
}

export type CoveragePlanner = (roleId: string, events: ServiceEvent[], fixedSlots?: Record<string, number>) => ReactNode;

function SummaryPlanner({ roleId, gaps, renderPlanner }: {
  roleId: string; gaps: CoverageSlot[]; renderPlanner: CoveragePlanner;
}) {
  const [choices, setChoices] = useState(new Map<string, CoverageSlot>());
  const grouped = new Map<string, CoverageSlot[]>();
  for (const gap of gaps) {
    const id = gap.event.id;
    const slots = grouped.get(id) ?? [];
    slots.push(gap);
    grouped.set(id, slots);
  }
  const declined = (gap: CoverageSlot) => gap.event.positions?.[gap.index]?.responseStatus === "declined";
  const selected = [...grouped].map(([id, slots]) => {
    const saved = choices.get(id);
    const current = slots.find(slot => slot.index === saved?.index && slot.event === saved.event);
    return current ?? slots.find(slot => !declined(slot)) ?? slots[0];
  });
  const [vacancyFirst, declineFirst] = {
    en: ["Choose vacant slots first", "Choose declined slots first"],
    de: ["Offene Dienste zuerst auswählen", "Abgelehnte Dienste zuerst auswählen"],
    fr: ["Choisir les postes vacants en priorité", "Choisir les postes refusés en priorité"],
    it: ["Scegli prima i posti vacanti", "Scegli prima gli incarichi rifiutati"],
  }[getActiveLanguage()];
  function alternatives(preferDeclined: boolean) {
    const changes = new Map<string, CoverageSlot>();
    for (const slot of selected) {
      if (declined(slot) === preferDeclined) continue;
      const replacement = grouped.get(slot.event.id)?.find(other => declined(other) === preferDeclined);
      if (replacement) changes.set(slot.event.id, replacement);
    }
    return changes;
  }
  const vacancies = alternatives(false);
  const declines = alternatives(true);
  const fixed = Object.fromEntries(selected.map(slot => [slot.event.id, slot.index]));
  const planner = renderPlanner(roleId, selected.map(slot => slot.event), fixed);
  if (!planner) return null;
  const labels = copy[getActiveLanguage()];
  return <>
    {(vacancies.size > 0 || declines.size > 0) && <div className="button-row coverage-slot-priority">
      {[vacancies, declines].map((changes, index) => <button type="button" key={index}
        className="button button-secondary" disabled={!changes.size}
        onClick={() => setChoices(current => new Map([...current, ...changes]))}>
        {index ? declineFirst : vacancyFirst} ({changes.size})
      </button>)}
    </div>}
    {selected.map(({ event, index }) => {
      const slots = grouped.get(event.id)!;
      if (slots.length < 2) return null;
      return <label key={event.id}>
        <bdi data-no-translate>{[formatUserDate(event.eventDate), event.startTime, event.title, event.positions?.[index]?.name].join(" · ")}</bdi>
        <select className="coverage-slot-choice" value={index} onChange={e => {
          const choice = slots.find(slot => slot.index === Number(e.currentTarget.value));
          if (choice) setChoices(new Map(choices).set(event.id, choice));
        }}>
          {slots.map(slot => <option key={slot.index} value={slot.index}>
            #{slot.index + 1} · {labels[declined(slot) ? 8 : 7]}
          </option>)}
        </select>
      </label>;
    })}
    {planner}
  </>;
}

export function editableRole(event: ServiceEvent, index: number) {
  const slot = event.positions?.[index];
  if (!slot?.staffingRoleId || event.importedFrom || event.cancelledAt || slot.churchToolsManaged || slot.canEditAssignment !== true
    || slot.sourceResponseStatus || slot.guestAssigneeName || slot.sourceAssigneeName || slot.sourcePastorName) return;
  return slot.staffingRoleId.toLowerCase();
}

export function coverageGroups(gaps: { event: ServiceEvent; index: number }[]) {
  const groups = new Map<string, Map<string, ServiceEvent>>();
  for (const { event, index } of gaps) {
    const id = editableRole(event, index);
    if (!id) continue;
    if (!groups.has(id)) groups.set(id, new Map());
    groups.get(id)!.set(event.id, event);
  }
  return [...groups].filter(([, events]) => events.size >= 2);
}

// Keep each person's duties for a single event together when splitting a large report.
function pendingBatches<T extends { event: ServiceEvent; contactId?: string }>(rows: T[]) {
  const events = new Map<string, Map<string, T[]>>();
  for (const row of rows) {
    if (!row.contactId) continue;
    const people = events.get(row.event.id) ?? new Map<string, T[]>();
    const slots = people.get(row.contactId) ?? [];
    slots.push(row);
    people.set(row.contactId, slots);
    events.set(row.event.id, people);
  }
  const batches: { rows: T[]; events: Set<string>; people: Set<string> }[] = [];
  for (const [eventId, people] of events) for (const [person, slots] of people) {
    let batch = batches[batches.length - 1];
    if (!batch || (!batch.events.has(eventId) && batch.events.size >= 10)
      || (!batch.people.has(person) && batch.people.size >= 100) || batch.rows.length + slots.length > 400) {
      batch = { rows: [], events: new Set(), people: new Set() };
      batches.push(batch);
    }
    batch.rows.push(...slots);
    batch.events.add(eventId);
    batch.people.add(person);
  }
  return batches;
}

export type PendingDraft = (slots: { event: ServiceEvent; index: number }[], response?: "pending" | "accepted" | "mixed") => void;

export type OpenRosterCue = (event: ServiceEvent, cue: import("./module-registry").EventCueTarget, teamFocus?: string) => void;

export function StaffingCoverage({ departmentId, onOpenCue, matrix, onOpenSlot, onNotice, activeRoleIds, renderPlanner, onPendingDraft }: {
  departmentId: string;
  onOpenCue?: OpenRosterCue;
  onPendingDraft?: PendingDraft;
  activeRoleIds?: ReadonlySet<string>;
  renderPlanner?: CoveragePlanner;
  matrix: StaffingMatrix; onOpenSlot: (event: ServiceEvent, index: number) => void; onNotice: (message: string) => void;
}) {
  const [expanded, setExpanded] = useState(new Set<string>());
  const [choices, updateChoices] = useState(new Map<string, string>());
  const [batchSelection, setBatchSelection] = useState<Map<string, string>>();
  function setChoices(next: Map<string, string>) {
    setBatchSelection(undefined);
    updateChoices(next);
  }
  const [byEvent, setByEvent] = useState(false);
  const [filter, setFilter] = useState("gaps");
  const [cueFilter, setCueFilter] = useState("off");
  const [roleFilter, setRoleFilter] = useState<Set<string> | null>(null);
  const [eventTotals, setEventTotals] = useState(false);
  const totalsLabel = { en: "Coverage by event", de: "Besetzung pro Anlass", fr: "Couverture par événement", it: "Copertura per evento" }[getActiveLanguage()];
  const [categoryTotals, setCategoryTotals] = useState(false);
  const [categoryLabel, rolesLabel] = {
    en: ["Coverage by category", "Distinct roles"], de: ["Besetzung pro Kategorie", "Verschiedene Dienste"],
    fr: ["Couverture par catégorie", "Rôles distincts"], it: ["Copertura per categoria", "Ruoli distinti"],
  }[getActiveLanguage()];
  const rows = eventTotals ? eventCoverageRows(matrix) : coverageRows(matrix, categoryTotals);
  if (!rows.length) return null;
  const [title, help, download, print, ...columns] = copy[getActiveLanguage()];
  const [detailTitle, date, time, eventTitle, location, slot, status, empty, exportDetails, printDetails] = followUpLabels[getActiveLanguage()];
  const [lastReminder, sent, missing, external] = {
    en: ["Last unanswered request reminder", "Pending · reminder sent", "Pending · no local reminder recorded", "Pending · imported request"],
    de: ["Letzte Erinnerung bei ausstehender Antwort", "Offen · Erinnerung gesendet", "Offen · keine lokale Erinnerung erfasst", "Offen · importierte Anfrage"],
    fr: ["Dernier rappel sans réponse", "En attente · rappel envoyé", "En attente · aucun rappel local enregistré", "En attente · demande importée"],
    it: ["Ultimo promemoria senza risposta", "In attesa · promemoria inviato", "In attesa · nessun promemoria locale registrato", "In attesa · richiesta importata"],
  }[getActiveLanguage()];
  const [allPositions, person] = {
    en: ["All visible positions", "Person"], de: ["Alle sichtbaren Dienste", "Person"],
    fr: ["Tous les postes visibles", "Personne"], it: ["Tutti i turni visibili", "Persona"],
  }[getActiveLanguage()];
  const [confirmedHeading, confirmedSent, confirmedMissing, confirmedExternal] = {
    en: ["Last confirmed duty reminder", "Confirmed · reminder sent", "Confirmed · no visible reminder", "Confirmed · imported event"],
    de: ["Letzte Erinnerung an bestätigten Dienst", "Bestätigt · Erinnerung gesendet", "Bestätigt · keine Erinnerung sichtbar", "Bestätigt · importierter Anlass"],
    fr: ["Dernier rappel du service confirmé", "Confirmé · rappel envoyé", "Confirmé · aucun rappel visible", "Confirmé · événement importé"],
    it: ["Ultimo promemoria del turno confermato", "Confermato · promemoria inviato", "Confermato · nessun promemoria visibile", "Confermato · evento importato"],
  }[getActiveLanguage()];
  const confirmedReport = ["Confirmed", "confirmedSent", "confirmedMissing", "confirmedExternal"].includes(filter);
  const mixed = filter === "mixed" || filter === "mixedMissing";
  const [mixedHeading, mixedMissing] = {
    en: ["Last reminder for current status", "Pending and confirmed · no visible local reminder"],
    de: ["Letzte Erinnerung zum aktuellen Status", "Ausstehend und bestätigt · keine lokale Erinnerung sichtbar"],
    fr: ["Dernier rappel pour le statut actuel", "En attente et confirmés · aucun rappel local visible"],
    it: ["Ultimo promemoria per lo stato attuale", "In attesa e confermati · nessun promemoria locale visibile"],
  }[getActiveLanguage()];
  const [combined, selectCombined, reviewCombined] = {
    en: ["Pending and confirmed", "Select all linked duties", "Review email for selected duties"],
    de: ["Angefragt und bestätigt", "Alle verknüpften Dienste auswählen", "E-Mail für ausgewählte Dienste prüfen"],
    fr: ["En attente et confirmés", "Sélectionner tous les services liés", "Vérifier le courriel pour les services sélectionnés"],
    it: ["In attesa e confermati", "Seleziona tutti i turni collegati", "Verifica email per i turni selezionati"],
  }[getActiveLanguage()];
  const [unlinkedLabel, exportUnlinked, noRecipient] = {
    en: ["Duties without a visible contact", "Export duties without contacts", "These duties cannot be selected for email. Check the assignment or follow up separately."],
    de: ["Dienste ohne sichtbaren Kontakt", "Dienste ohne Kontakt exportieren", "Diese Dienste können nicht für E-Mails ausgewählt werden. Bitte die Einteilung prüfen oder separat nachfragen."],
    fr: ["Services sans contact visible", "Exporter les services sans contact", "Ces services ne peuvent pas être sélectionnés pour un courriel. Vérifiez les affectations ou contactez les personnes séparément."],
    it: ["Turni senza contatto visibile", "Esporta turni senza contatto", "Questi turni non sono selezionabili per email. Verifica le assegnazioni o contatta le persone separatamente."],
  }[getActiveLanguage()];
  const [named, concealed, unresolved] = {
    en: ["Named duties without a visible contact", "Names hidden in ChurchTools", "Names unavailable in ChurchTools"],
    de: ["Namentliche Dienste ohne sichtbaren Kontakt", "In ChurchTools verborgene Namen", "In ChurchTools nicht verfügbare Namen"],
    fr: ["Noms sans contact visible", "Noms masqués dans ChurchTools", "Noms indisponibles dans ChurchTools"],
    it: ["Nomi senza contatto visibile", "Nomi nascosti in ChurchTools", "Nomi non disponibili in ChurchTools"],
  }[getActiveLanguage()];
  const contactReview = ["unlinked", "named", "concealed", "unresolved"].includes(filter);
  const lineup = contactReview || mixed || confirmedReport || filter === "all" || filter === "Assigned";
  const statuses = new Map([["all", allPositions], ["mixed", combined], ["mixedMissing", mixedMissing], ["unlinked", unlinkedLabel], ["named", named], ["concealed", concealed], ["unresolved", unresolved], ["Confirmed", columns[6]], ["Assigned", columns[7]], ["Unfilled", columns[3]], ["Declined", columns[4]], ["Requested", columns[5]],
    ["confirmedSent", confirmedSent], ["confirmedMissing", confirmedMissing], ["confirmedExternal", confirmedExternal],
    ["sent", sent], ["missing", missing], ["external", external]]);
  const pendingReport = ["Requested", "sent", "missing", "external"].includes(filter);
  const [cueHeading, hideCues, showCues, withCues, withoutCues] = {
    en: ["Run sheet cues by role", "Hide cues", "Show all positions", "With visible cues", "Without visible cues"],
    de: ["Ablaufpunkte pro Dienst", "Ausblenden", "Alle Dienste anzeigen", "Mit sichtbaren Punkten", "Ohne sichtbare Punkte"],
    fr: ["Éléments du déroulé par rôle", "Masquer", "Afficher tous les postes", "Avec éléments visibles", "Sans élément visible"],
    it: ["Voci della scaletta per ruolo", "Nascondi", "Mostra tutti i turni", "Con voci visibili", "Senza voci visibili"],
  }[getActiveLanguage()];
  const showPlan = cueFilter !== "off";
  const schedules = new Map<ServiceEvent, ReturnType<typeof scheduledRoleCues>>();
  const matching = byEvent ? matrix.rows.flatMap(row => row.event.cancelledAt ? [] : matrix.categories.flatMap(category =>
    (row.roles.get(category.key) ?? []).flatMap(role => {
      const label = statuses.get(role.status);
      if (!label) return [];
      const reminder = row.event.importedFrom ? "external" : role.unansweredReminderAt ? "sent" : "missing";
      const confirmation = row.event.importedFrom ? "confirmedExternal" : role.confirmedReminderAt ? "confirmedSent" : "confirmedMissing";
      const withoutContact = !role.contactId && ["Confirmed", "Requested", "Assigned"].includes(role.status);
      if (contactReview) {
        if (!withoutContact) return [];
        const slot = row.event.positions?.[role.index];
        if (filter === "concealed" || filter === "unresolved") {
          if (!slot || !matchesTeamStaffing(slot, filter)) return [];
        } else if (filter === "named" && (!slot || !staffingLabel(slot) ||
          matchesTeamStaffing(slot, "concealed") || matchesTeamStaffing(slot, "unresolved"))) return [];
      } else if (mixed) {
        if (role.status !== "Confirmed" && role.status !== "Requested") return [];
        if (filter === "mixedMissing" && (role.status === "Confirmed" ? confirmation !== "confirmedMissing" : reminder !== "missing")) return [];
      } else if (confirmedReport) {
        if (role.status !== "Confirmed" || (filter !== "Confirmed" && filter !== confirmation)) return [];
      } else if (pendingReport) {
        if (role.status !== "Requested" || (filter !== "Requested" && filter !== reminder)) return [];
      } else if (filter === "gaps") {
        if (role.status !== "Unfilled" && role.status !== "Declined") return [];
      } else if (filter !== "all" && role.status !== filter) return [];
      let cues: ReturnType<ReturnType<typeof scheduledRoleCues>> = [];
      if (showPlan) {
        let schedule = schedules.get(row.event);
        if (!schedule) {
          schedule = scheduledRoleCues(row.event);
          schedules.set(row.event, schedule);
        }
        cues = schedule(role.name);
        if ((cueFilter === "with" && !cues.length) || (cueFilter === "without" && cues.length)) return [];
      }
      const roleId = lineup || role.status === "Requested" ? undefined : editableRole(row.event, role.index);
      return [{
        event: row.event, index: role.index, status: role.status,
        roleKey: JSON.stringify([category.key, role.name.trim().normalize("NFC").toLowerCase()]),
        categoryKey: category.key, roleName: role.name, cues,
        withoutContact, mailable: (mixed || pendingReport || confirmedReport) && Boolean(onPendingDraft && role.contactId),
        assignee: role.assignee, contactId: role.contactId,
        roleId: roleId && activeRoleIds && !activeRoleIds.has(roleId) ? undefined : roleId,
        token: JSON.stringify([role.index, role.name, role.status, category.key, row.event.positions?.[role.index]?.staffingRoleId, row.event.positions?.[role.index]?.contactId,
          ...(mixed || pendingReport || confirmedReport ? [row.event.eventDate, row.event.startTime, row.event.endTime,
            row.event.title, row.location, row.event.importedFrom, role.status === "Confirmed" ? role.confirmedReminderAt : role.unansweredReminderAt] : [])]),
        cells: [row.date, row.time, row.event.title, row.location, category.name, role.name, role.index + 1, label, ...(lineup ? [role.assignee] : []),
          ...(confirmedReport || (mixed && role.status === "Confirmed") ? [confirmation === "confirmedSent" ? formatUserDate(role.confirmedReminderAt!, true) : statuses.get(confirmation)!] : []),
          ...(pendingReport || (mixed && role.status === "Requested") ? [reminder === "sent" ? formatUserDate(role.unansweredReminderAt!, true) : statuses.get(reminder)!] : []), ...(showPlan ? [cues.map(cue => cue.label).join(" | ")] : [])],
      }];
    }))) : [];
  const [filterLabel, resetRoles, allInTeam] = {
    en: ["Filter by team and role", "Show all roles", "Select team"],
    de: ["Nach Team und Dienst filtern", "Alle Dienste anzeigen", "Team auswählen"],
    fr: ["Filtrer par équipe et rôle", "Afficher tous les rôles", "Sélectionner l’équipe"],
    it: ["Filtra per squadra e ruolo", "Mostra tutti i ruoli", "Seleziona squadra"],
  }[getActiveLanguage()];
  const teams = new Map<string, Map<string, { name: string; count: number }>>();
  for (const item of matching) {
    const roles = teams.get(item.categoryKey) ?? new Map<string, { name: string; count: number }>();
    const role = roles.get(item.roleKey) ?? { name: item.roleName, count: 0 };
    role.count++;
    roles.set(item.roleKey, role);
    teams.set(item.categoryKey, roles);
  }
  const details = roleFilter ? matching.filter(item => roleFilter.has(item.roleKey)) : matching;
  function changeRoles(next: Set<string> | null) {
    setChoices(new Map());
    setRoleFilter(next);
  }
  const [choose, hint, clear] = {
    en: ["Select", "Select one position per event for the same role in at least two events to preview assignments.", "Clear selection"],
    de: ["Auswählen", "Für die Vorschau denselben Dienst in mindestens zwei Anlässen wählen. Pro Anlass einen Platz auswählen.", "Auswahl löschen"],
    fr: ["Choisir", "Sélectionnez un poste par événement pour le même rôle dans au moins deux événements pour obtenir un aperçu.", "Effacer la sélection"],
    it: ["Seleziona", "Seleziona una posizione per evento per lo stesso ruolo in almeno due eventi per vedere l’anteprima.", "Cancella selezione"],
  }[getActiveLanguage()];
  const selectionKey = (item: typeof details[number]) => JSON.stringify([item.roleId ?? item.index, item.event.id]);
  const roleChoices = new Map<string, Map<string, typeof details[number]>>();
  for (const row of details) {
    if (!row.roleId) continue;
    const group = roleChoices.get(row.roleId) ?? new Map<string, typeof row>();
    const previous = group.get(row.event.id);
    // Prefer a vacancy over a declined slot. Preserve explicit choices when adding dates.
    if (!previous || (previous.status === "Declined" && row.status === "Unfilled"))
      group.set(row.event.id, row);
    roleChoices.set(row.roleId, group);
  }
  const selected = details.filter(item => (item.roleId || item.mailable) && choices.get(selectionKey(item)) === item.token);
  const selectedKeys = new Set(selected.map(selectionKey));
  const selectedRoles = new Map<string, typeof details>();
  for (const item of selected) {
    if (!item.roleId) continue;
    const group = selectedRoles.get(item.roleId) ?? [];
    group.push(item);
    selectedRoles.set(item.roleId, group);
  }
  function clearRole(items: typeof details) {
    const next = new Map(choices);
    for (const item of items) next.delete(selectionKey(item));
    setChoices(next);
  }
  function selectCoverage(items: typeof details) {
    const next = new Map(choices);
    for (const item of items) next.set(selectionKey(item), item.token);
    setChoices(next);
  }
  const coverGroups = [...roleChoices.values()].filter(group => group.size >= 2);
  const coverCandidates = coverGroups.length > 1 ? coverGroups.flatMap(group => [...group.values()]) : [];
  const missingCover = coverCandidates.filter(row => !selectedKeys.has(selectionKey(row)));
  const declinesToAdd = missingCover.filter(row => row.status === "Declined").length;
  const vacancyGroups = coverGroups.map(group =>
    [...group.values()].filter(row => row.status === "Unfilled")
  ).filter(group => group.length >= 2);
  const missingVacancies = vacancyGroups.flat().filter(row => !selectedKeys.has(selectionKey(row)));
  const alternatives = selected.flatMap(row => {
    if (!row.roleId || row.status !== "Declined") return [];
    const alternative = roleChoices.get(row.roleId)?.get(row.event.id);
    return alternative?.status === "Unfilled" ? [{ from: row, to: alternative }] : [];
  });
  const unlinked = details.filter(row => row.withoutContact);
  const mailable = details.filter(row => row.mailable);
  const canDraft = mailable.length > 0;
  // Keep batch boundaries stable if the roster is sorted again during review.
  const currentDuties = new Map(mailable.map(row => [selectionKey(row), row]));
  const batchRows = batchSelection
    ? Array.from(batchSelection).flatMap(([key, token]) => {
      const row = currentDuties.get(key);
      return row?.token === token ? [row] : [];
    })
    : mailable;
  const staleBatch = batchSelection && batchRows.length !== batchSelection.size;
  const batches = pendingBatches(batchRows);
  const [splitSelection, restoreSelection, changedSelection] = {
    en: ["Split selected duties into batches", "Restore selected duties", "Duties changed. Review the remaining selection."],
    de: ["Ausgewählte Dienste aufteilen", "Ausgewählte Dienste wiederherstellen", "Dienste geändert. Bitte die verbleibende Auswahl prüfen."],
    fr: ["Répartir les services sélectionnés en lots", "Rétablir les services sélectionnés", "Services modifiés. Vérifiez la sélection restante."],
    it: ["Suddividi i turni selezionati in gruppi", "Ripristina i turni selezionati", "Turni modificati. Verifica la selezione rimanente."],
  }[getActiveLanguage()];
  const batchLabel = { en: "Select batch", de: "Teilmenge auswählen", fr: "Sélectionner le lot", it: "Seleziona gruppo" }[getActiveLanguage()];
  const selectedDates = new Set(selected.map(row => row.event.id));
  const selectedPeople = new Set(selected.map(row => row.contactId));
  const draftLimit = selectedDates.size > 10 || selectedPeople.size > 100 || selected.length > 400;
  const [selectRequests, peopleLabel, eventLabel, limitLabel] = {
    en: ["Select all linked requests", "People", "Events", "Choose at most 10 events, 100 people and 400 duties per email."],
    de: ["Alle verknüpften Anfragen auswählen", "Personen", "Anlässe", "Pro E-Mail höchstens 10 Anlässe, 100 Personen und 400 Dienste auswählen."],
    fr: ["Sélectionner toutes les demandes liées", "Personnes", "Événements", "Choisissez au maximum 10 événements, 100 personnes et 400 postes par courriel."],
    it: ["Seleziona tutte le richieste collegate", "Persone", "Eventi", "Seleziona al massimo 10 eventi, 100 persone e 400 incarichi per email."],
  }[getActiveLanguage()];
  const selectable = renderPlanner && details.some(item => item.roleId);
  const headings = byEvent ? [date, time, eventTitle, location, columns[0], columns[1], slot, status, ...(lineup ? [person] : []), ...(mixed ? [mixedHeading] : confirmedReport ? [confirmedHeading] : pendingReport ? [lastReminder] : []), ...(showPlan ? [cueHeading] : [])]
    : eventTotals ? [date, time, eventTitle, location, ...columns.slice(2)] : categoryTotals ? [columns[0], rolesLabel, ...columns.slice(2)] : columns;
  const reportTitle = byEvent ? detailTitle + " · " + (statuses.get(filter) ?? columns[8]) : eventTotals ? totalsLabel : categoryTotals ? categoryLabel : title;
  const report = byEvent ? details : rows;
  const [exportSelected, printSelected] = {
    en: ["Export selected positions", "Print selected positions"],
    de: ["Ausgewählte Positionen exportieren", "Ausgewählte Positionen drucken"],
    fr: ["Exporter les postes sélectionnés", "Imprimer les postes sélectionnés"],
    it: ["Esporta posizioni selezionate", "Stampa posizioni selezionate"],
  }[getActiveLanguage()];
  function exportCsv(scope: "report" | "selected" | "unlinked" = "report") {
    const contactsMissing = scope === "unlinked";
    const onlySelected = scope === "selected";
    const table = contactsMissing
      ? [lineup ? headings : [...headings, person], ...unlinked.map(row => lineup ? row.cells : [...row.cells, row.assignee])]
      : [headings, ...(onlySelected ? selected : report).map(row => row.cells)];
    const filename = contactsMissing || (byEvent && contactReview) ? "staffing-without-contacts.csv" : onlySelected ? "selected-staffing-positions.csv" : byEvent ? "staffing-positions.csv" : eventTotals ? "event-coverage.csv" : categoryTotals ? "category-coverage.csv" : "staffing-coverage.csv";
    downloadServiceCsv(filename, table);
  }
  function printReport(onlySelected = false) {
    const printedRows = onlySelected ? selected : report;
    const printedTitle = onlySelected ? reportTitle + " · " + selected.length + "/" + report.length : reportTitle;
    const popup = window.open("", "_blank", "width=1100,height=760");
    if (!popup) return onNotice("Allow pop-ups to print the staffing roster matrix.");
    popup.opener = null;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${getActiveLanguage()}"><meta charset="utf-8"><title>${printHtml(printedTitle)}</title>
      <style>@page{size:landscape}body{font:14px system-ui}table{border-collapse:collapse}th,td{border:1px solid #888;padding:6px;overflow-wrap:anywhere}tr{break-inside:avoid}</style>
      <h1>${printHtml(printedTitle)}</h1><p>${printHtml(help)}</p><table><thead><tr>${headings.map(c => "<th>" + printHtml(c) + "</th>").join("")}</tr></thead>
      <tbody>${printedRows.map(row => "<tr>" + row.cells.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table></html>`);
    popup.document.close();
    popup.print();
  }
  return <details>
    <summary>{title} · {columns[8]} ({rows.reduce((sum, row) => sum + row.gaps.length, 0)})</summary>
    <p>{help}</p>
    <div className="staffing-roster-tools">
      <label><input type="checkbox" checked={byEvent} onChange={e => { setChoices(new Map()); setEventTotals(false); setCategoryTotals(false); setByEvent(e.target.checked); setExpanded(new Set()); }} /> {detailTitle}</label>
      <label><input type="checkbox" checked={eventTotals} onChange={e => {
        setByEvent(false); setCategoryTotals(false); setEventTotals(e.target.checked); setExpanded(new Set()); setChoices(new Map());
      }} /> {totalsLabel}</label>
      <label><input type="checkbox" checked={categoryTotals} onChange={e => {
        setByEvent(false); setEventTotals(false); setCategoryTotals(e.target.checked); setExpanded(new Set()); setChoices(new Map());
      }} /> {categoryLabel}</label>
      {byEvent && <label>{status}<select value={filter} onChange={e => { setFilter(e.target.value); changeRoles(null); }}>
        <option value="gaps">{columns[8]}</option>
        {[...statuses].map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>}
      {byEvent && <label>{cueHeading}
        <select className="coverage-cues" value={cueFilter} onChange={event => {
          setCueFilter(event.target.value);
          setChoices(new Map());
        }}>
          <option value="off">{hideCues}</option>
          <option value="all">{showCues}</option>
          <option value="with">{withCues}</option>
          <option value="without">{withoutCues}</option>
        </select>
      </label>}
      {byEvent && (teams.size > 0 || roleFilter !== null) && <details className="coverage-role-filter">
        <summary>{filterLabel} ({details.length}/{matching.length})</summary>
        <button type="button" className="button button-secondary" disabled={!roleFilter}
          onClick={() => changeRoles(null)}>{resetRoles}</button>
        {matrix.categories.map(category => {
          const roles = teams.get(category.key);
          if (!roles) return null;
          return <fieldset key={category.key}>
            <legend data-no-translate>{category.name}</legend>
            <button className="button button-secondary" type="button"
              onClick={() => changeRoles(new Set([...(roleFilter ?? []), ...roles.keys()]))}>{allInTeam}</button>
            {[...roles].map(([key, role]) => <label key={key}>
              <input type="checkbox" checked={roleFilter?.has(key) ?? false} onChange={event => {
                const next = new Set(roleFilter);
                if (event.target.checked) next.add(key);
                else next.delete(key);
                changeRoles(next);
              }} /> <bdi data-no-translate>{role.name}</bdi> ({role.count})
            </label>)}
          </fieldset>;
        })}
      </details>}
      <button type="button" className="button button-secondary" disabled={!report.length} onClick={() => exportCsv()}>{byEvent ? exportDetails : download}</button>
      <button type="button" className="button button-secondary" disabled={!report.length} onClick={() => printReport()}>{byEvent ? printDetails : print}</button>
    </div>
    {onPendingDraft && unlinked.length > 0 && <div className="staffing-roster-tools">
      <span role="status">{unlinkedLabel} ({unlinked.length}) · {noRecipient}</span>
      {!contactReview && <button type="button" className="button button-secondary"
        onClick={() => exportCsv("unlinked")}>{exportUnlinked} ({unlinked.length})</button>}
    </div>}
    {byEvent && (selectable || canDraft) && selected.length > 0 && <div className="staffing-roster-tools">
      <button type="button" className="button button-secondary" onClick={() => exportCsv("selected")}>{exportSelected} ({selected.length})</button>
      <button type="button" className="button button-secondary" onClick={() => printReport(true)}>{printSelected} ({selected.length})</button>
    </div>}
    {canDraft && <div className="staffing-roster-tools">
      <button type="button" className="button button-secondary" disabled={selected.length === mailable.length}
        onClick={() => setChoices(new Map(mailable.map(row => [selectionKey(row), row.token])))}>
        {mixed ? selectCombined : confirmedReport ? ({ en: "Select all linked confirmations", de: "Alle verknüpften Zusagen auswählen", fr: "Sélectionner toutes les confirmations liées", it: "Seleziona tutte le conferme collegate" })[getActiveLanguage()] : selectRequests} ({mailable.length})
      </button>
      {draftLimit && !batchSelection && <button type="button" className="button button-secondary"
        onClick={() => {
          const first = pendingBatches(selected)[0];
          if (!first) return;
          setBatchSelection(new Map(selected.map(row => [selectionKey(row), row.token])));
          updateChoices(new Map(first.rows.map(row => [selectionKey(row), row.token])));
        }}>{splitSelection} ({selected.length})</button>}
      {batchSelection && <button type="button" className="button button-secondary"
        onClick={() => setChoices(new Map(batchRows.map(row => [selectionKey(row), row.token])))}>
        {restoreSelection} ({batchRows.length})
      </button>}
      {staleBatch && <span role="alert">{changedSelection}</span>}
      {!staleBatch && batches.length > 1 && !(draftLimit && selected.length < mailable.length) && <label>{batchLabel}
        <select value={batches.findIndex(batch => batch.rows.length === selected.length &&
          batch.rows.every(row => choices.get(selectionKey(row)) === row.token))}
          onChange={event => {
            const batch = batches[Number(event.currentTarget.value)];
            if (batch) updateChoices(new Map(batch.rows.map(row => [selectionKey(row), row.token])));
          }}>
          <option value={-1} disabled>—</option>
          {batches.map((batch, index) => <option key={index} value={index}>
            {index + 1}/{batches.length} · {peopleLabel} {batch.people.size} · {eventLabel} {batch.events.size} · {batch.rows.length}
          </option>)}
        </select>
      </label>}
      <button type="button" className="button button-secondary" disabled={!selected.length}
        onClick={() => setChoices(new Map())}>{clear}</button>
      <span role="status">{peopleLabel} · {selectedPeople.size} · {eventLabel} · {selectedDates.size}{draftLimit && " · " + limitLabel}</span>
      <button type="button" className="button button-secondary"
        disabled={!selected.length || draftLimit || Boolean(staleBatch)} onClick={() => onPendingDraft?.(selected, mixed ? "mixed" : confirmedReport ? "accepted" : "pending")}>
      {mixed ? reviewCombined : confirmedReport ? ({ en: "Review email for confirmed staff", de: "E-Mail für bestätigte Mitarbeitende prüfen", fr: "Vérifier le courriel aux équipiers confirmés", it: "Verifica email per i collaboratori confermati" })[getActiveLanguage()] : ({ en: "Review email for selected requests", de: "E-Mail für ausgewählte Anfragen prüfen", fr: "Vérifier le courriel pour les demandes sélectionnées", it: "Verifica email per le richieste selezionate" })[getActiveLanguage()]} ({selected.length})
      </button>
    </div>}
    {selectable && <>
      <p>{hint}</p>
      {alternatives.length > 0 && <div className="coverage-vacancy-review">
        <details>
          <summary>{{ en: "Review available alternatives", de: "Freie Alternativen prüfen",
            fr: "Voir les places disponibles", it: "Verifica le alternative disponibili" }[getActiveLanguage()]} ({alternatives.length})</summary>
          <ul>{alternatives.map(({ from, to }) => <li key={selectionKey(from)}>
            <button type="button" className="button button-secondary" onClick={() => selectCoverage([to])}>
              {choose} · <bdi data-no-translate>{from.cells.slice(0, 6).filter(Boolean).join(" · ")}</bdi>
              {" · "}{slot} #{from.index + 1} → #{to.index + 1}
            </button>
          </li>)}</ul>
        </details>
        <button type="button" className="button button-secondary coverage-switch-vacancies"
          onClick={() => selectCoverage(alternatives.map(item => item.to))}>
        {{ en: "Switch selected declines to vacancies for the same role and event",
          de: "Absagen durch freie Plätze im gleichen Dienst und Termin ersetzen",
          fr: "Remplacer les refus sélectionnés par des places libres pour le même rôle et événement",
          it: "Sostituisci i rifiuti selezionati con posti liberi per lo stesso ruolo ed evento" }[getActiveLanguage()]} ({alternatives.length})
        </button>
      </div>}
      {vacancyGroups.length > 1 && <button type="button" className="button button-secondary coverage-add-vacancies"
        disabled={!missingVacancies.length} onClick={() => selectCoverage(missingVacancies)}>
        {({
          en: "Add one vacancy per role and event for roles open at two or more events",
          de: "Pro Dienst und Anlass einen freien Platz hinzufügen, wenn der Dienst an mindestens zwei Anlässen offen ist",
          fr: "Ajouter une place libre par rôle et événement pour les rôles ouverts sur au moins deux événements",
          it: "Aggiungi un posto libero per ruolo ed evento per i ruoli disponibili in almeno due eventi",
        })[getActiveLanguage()]} ({missingVacancies.length})
      </button>}
      {coverCandidates.some(row => row.status === "Declined") && <button type="button"
        className="button button-secondary coverage-add-cover" disabled={!missingCover.length}
        onClick={() => selectCoverage(missingCover)}>
        {({
          en: "Select one gap per role and event for roles needing cover at two or more events",
          de: "Pro Dienst und Anlass eine Lücke auswählen, wenn an mindestens zwei Anlässen Ersatz nötig ist",
          fr: "Sélectionner un poste par rôle et événement pour les rôles à couvrir lors d’au moins deux événements",
          it: "Seleziona un posto per ruolo ed evento per i ruoli da coprire in almeno due eventi"
        })[getActiveLanguage()]} ({missingCover.length} · {columns[4]} {declinesToAdd})
      </button>}
      <div className="staffing-roster-tools">{[...roleChoices].map(([roleId, group]) => {
        const candidates = [...group.values()];
        const first = candidates[0];
        const missing = candidates.filter(item => !selectedKeys.has(selectionKey(item)));
        const vacancies = missing.filter(item => item.status === "Unfilled");
        const declines = missing.filter(item => item.status === "Declined").length;
        const roleLabel = <bdi data-no-translate>{first.cells[4]} · {first.cells[5]}</bdi>;
        return candidates.length < 2 ? null : <Fragment key={roleId}>
          {declines > 0 && vacancies.length > 0 && <button type="button" className="button button-secondary coverage-role-vacancies"
            onClick={() => selectCoverage(vacancies)}>
            {({ en: "Add vacancies only", de: "Nur freie Plätze hinzufügen", fr: "Ajouter uniquement les postes libres", it: "Aggiungi solo posti liberi" })[getActiveLanguage()]}
            {" · "}{roleLabel} ({vacancies.length})
          </button>}
          <button type="button" className="button button-secondary coverage-add-role"
          disabled={!missing.length} onClick={() => selectCoverage(missing)}>
          {({ en: "Add one per event", de: "Eine Position pro Termin hinzufügen", fr: "Ajouter un poste par événement", it: "Aggiungi un ruolo per evento" })[getActiveLanguage()]}
          {" · "}{roleLabel} ({missing.length}{declines > 0 && ` · ${columns[4]} ${declines}`})
        </button></Fragment>;
      })}</div>
      {!!selected.length && <button className="button button-secondary" type="button" onClick={() => setChoices(new Map())}>{clear} ({selected.length})</button>}
      {[...selectedRoles].map(([roleId, items]) => {
        const first = items[0];
        const fixed = Object.fromEntries(items.map(item => [item.event.id, item.index]));
        const [ready, single, remove] = {
          en: ["Ready to preview", "Select another event for a bulk preview or open this position", "Clear this role"],
          de: ["Bereit zur Vorschau", "Für die Sammelvorschau einen weiteren Anlass wählen oder diese Position öffnen", "Dienstauswahl aufheben"],
          fr: ["Aperçu disponible", "Sélectionnez un autre événement pour l’aperçu groupé ou ouvrez ce poste", "Désélectionner ce rôle"],
          it: ["Anteprima disponibile", "Seleziona un altro evento per l’anteprima di gruppo o apri questo posto", "Deseleziona questo ruolo"]
        }[getActiveLanguage()];
        return <Fragment key={roleId}>
          <div className="staffing-roster-tools coverage-selected-role">
            <strong data-no-translate>{first.cells[4]} · {first.roleName} ({items.length})</strong>
            {items.length >= 2 ? <span>{ready}</span> : <>
              <span>{(roleChoices.get(roleId)?.size ?? 0) > 1 ? single : {
                en: "Only one eligible event. Open this position", de: "Nur ein passender Anlass. Position öffnen",
                fr: "Un seul événement éligible. Ouvrir ce poste", it: "Un solo evento idoneo. Apri questo posto"
              }[getActiveLanguage()]}</span>
              <button type="button" className="staffing-person-link" data-no-translate
                onClick={() => onOpenSlot(first.event, first.index)}>
                {first.cells.slice(0, 3).join(" · ")} · #{first.index + 1}
              </button>
            </>}
            <button type="button" className="button button-quiet"
              aria-label={[remove, first.cells[4], first.roleName].join(" · ")}
              onClick={() => clearRole(items)}>{remove}</button>
          </div>
          {items.length >= 2 && renderPlanner(roleId, items.map(item => item.event), fixed)}
        </Fragment>;
      })}
    </>}
    {byEvent ? !details.length ? <p role="status">{empty}</p> : <div className="table-scroll">
      <table className="people-table">
        <caption>{reportTitle} ({details.length})</caption>
        <thead><tr>{(selectable || canDraft) && <th scope="col">{choose}</th>}{headings.map((column, i) => <th key={i} scope="col">{column}</th>)}</tr></thead>
        <tbody>{details.map(row => <tr key={row.event.id + ":" + row.index}>
          {(selectable || canDraft) && <td>{(row.roleId || row.mailable) && <label><input type="checkbox"
            aria-label={[choose, row.mailable && row.assignee, row.cells[2], row.cells[0], row.cells[5], "#" + (row.index + 1)].filter(Boolean).join(" · ")}
            disabled={Boolean(batchSelection)} checked={choices.get(selectionKey(row)) === row.token}
            onChange={e => {
              const next = new Map(choices);
              if (e.target.checked) next.set(selectionKey(row), row.token);
              else next.delete(selectionKey(row));
              setChoices(next);
            }} />{row.mailable && !lineup && <span data-no-translate>{row.assignee}</span>}</label>}</td>}
          {row.cells.map((value, i) => <td key={i} data-no-translate>{i === 2
            ? <button type="button" className="staffing-person-link" aria-label={[value, row.cells[0], row.cells[5], "#" + (row.index + 1)].join(" · ")}
                onClick={() => onOpenSlot(row.event, row.index)}>{value}</button>
            : showPlan && onOpenCue && i === row.cells.length - 1
              ? <>{row.cues.map(cue => <div key={cue.index}>
                <button type="button" className="staffing-person-link"
                  onClick={() => onOpenCue(row.event, { role: row.roleName, label: cue.label, agendaItemId: cue.agendaItemId })}>
                  {cue.label}
                </button>
              </div>)}
                {row.categoryKey && row.cues.some(cue => cue.agendaItemId) && <RosterTeamNotes
                  key={JSON.stringify([departmentId, row.event.id, row.event.sharedAgendaSourceId, row.categoryKey, row.index, row.roleName, row.cues.map(cue => cue.agendaItemId)])}
                  departmentId={departmentId} eventId={row.event.id} category={row.categoryKey} cues={row.cues}
                  onOpen={(cue, focus) => onOpenCue(row.event, { ...cue, role: row.roleName }, focus)} />}
              </> : value}</td>)}
        </tr>)}</tbody>
      </table>
    </div> : <div className="table-scroll"><table className="people-table">
      <thead><tr>{headings.map(column => <th key={column} scope="col">{column}</th>)}</tr></thead>
      <tbody>{rows.map(row => <Fragment key={row.key}><tr>
        {row.cells.slice(0,-1).map((value, i) => {
          const slots = row.duties.get(coverageStatuses[i - (eventTotals ? 5 : 3)]);
          return <td key={i} data-no-translate>{slots?.length ? <details>
            <summary aria-label={[headings[i], value, ...row.cells.slice(0, eventTotals ? 3 : categoryTotals ? 1 : 2)].join(" · ")}>{value}</summary>
            {slots.map(slot => <button key={slot.event.id + ":" + slot.index} type="button" className="staffing-person-link"
              onClick={() => onOpenSlot(slot.event, slot.index)}>{slot.label}</button>)}
          </details> : value}</td>;
        })}
        <td>{row.gaps.length ? <details onToggle={event => {
          const open = event.currentTarget.open;
          setExpanded(current => {
            const next = new Set(current);
            if (open) next.add(row.key);
            else next.delete(row.key);
            return next;
          });
        }}><summary>{row.gaps.length}</summary>
          {row.gaps.map(gap => <button type="button" className="staffing-person-link" data-no-translate
            key={gap.event.id + ":" + gap.index} onClick={() => onOpenSlot(gap.event, gap.index)}>{gap.label}</button>)}
        </details> : 0}</td>
      </tr>
        {expanded.has(row.key) && renderPlanner && coverageGroups(row.gaps).map(([roleId]) => {
          if (activeRoleIds && !activeRoleIds.has(roleId)) return null;
          const gaps = row.gaps.filter(slot => editableRole(slot.event, slot.index) === roleId);
          return <tr key={roleId}><td colSpan={headings.length}>
            <SummaryPlanner roleId={roleId} gaps={gaps} renderPlanner={renderPlanner} />
          </td></tr>;
        })}
      </Fragment>)}</tbody>
    </table></div>}
  </details>;
}
