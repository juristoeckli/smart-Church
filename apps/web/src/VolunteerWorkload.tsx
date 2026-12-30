import { Fragment, useState, type ReactNode } from "react";
import { useStaffingAvailability } from "./staffing-availability";
import { Download, Printer } from "lucide-react";
import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";
import { conflictingVolunteerSlots, overlappingDuties, visibleDutySlots } from "./staffing-directory";
import { type WorkloadLink, buildWorkload, previousVolunteers, workloadEvents, workloadShare } from "./event-workload";
import { csvCell, printHtml } from "./service-exports";

const labels = {
  en: {
    title: "Volunteer workload", from: "From date", to: "Through date", search: "Volunteer, role or category", all: "All responses",
    Confirmed: "Confirmed", Requested: "Requested", Declined: "Declined", Assigned: "Assigned",
    export: "Export workload", print: "Print workload", profile: "Open profile", reset: "Reset filters",
    blocked: "Allow pop-ups to print the workload.", invalid: "Choose an end date on or after the start date.",
    help: "Cancelled events are excluded. Assignments without a linked contact are listed separately.",
    empty: "No volunteer assignments match these filters.", count: "Assignments",
    columns: ["Volunteer", "Date", "Event", "Role category", "Role", "Response"],
  },
  de: {
    title: "Auslastung der Mitarbeitenden", from: "Von", to: "Bis", search: "Person, Dienst oder Kategorie", all: "Alle Antworten",
    Confirmed: "Bestätigt", Requested: "Angefragt", Declined: "Abgelehnt", Assigned: "Eingeteilt",
    export: "Auslastung exportieren", print: "Auslastung drucken", profile: "Profil öffnen", reset: "Filter zurücksetzen",
    blocked: "Erlaube Pop-ups zum Drucken.", invalid: "Das Enddatum darf nicht vor dem Startdatum liegen.",
    help: "Abgesagte Veranstaltungen sind ausgeschlossen. Dienste ohne verknüpften Kontakt werden einzeln aufgeführt.",
    empty: "Keine passenden Dienste.", count: "Einteilungen",
    columns: ["Person", "Datum", "Veranstaltung", "Dienstkategorie", "Dienst", "Antwort"],
  },
  fr: {
    title: "Charge des bénévoles", from: "Du", to: "Au", search: "Bénévole, rôle ou catégorie", all: "Toutes les réponses",
    Confirmed: "Confirmé", Requested: "Demandé", Declined: "Refusé", Assigned: "Attribué",
    export: "Exporter la charge", print: "Imprimer la charge", profile: "Ouvrir le profil", reset: "Réinitialiser les filtres",
    blocked: "Autorisez les fenêtres contextuelles pour imprimer.", invalid: "La date de fin doit suivre ou égaler la date de début.",
    help: "Les événements annulés sont exclus. Les affectations sans contact lié sont affichées séparément.",
    empty: "Aucune affectation ne correspond aux filtres.", count: "Affectations",
    columns: ["Bénévole", "Date", "Événement", "Catégorie", "Rôle", "Réponse"],
  },
  it: {
    title: "Carico dei volontari", from: "Dal", to: "Al", search: "Volontario, ruolo o categoria", all: "Tutte le risposte",
    Confirmed: "Confermato", Requested: "Richiesto", Declined: "Rifiutato", Assigned: "Assegnato",
    export: "Esporta carico", print: "Stampa carico", profile: "Apri profilo", reset: "Reimposta filtri",
    blocked: "Consenti le finestre a comparsa per stampare.", invalid: "La data finale non può precedere quella iniziale.",
    help: "Gli eventi annullati sono esclusi. Gli incarichi senza contatto collegato sono elencati separatamente.",
    empty: "Nessun incarico corrisponde ai filtri.", count: "Incarichi",
    columns: ["Volontario", "Data", "Evento", "Categoria", "Ruolo", "Risposta"],
  },
};
const statuses = ["Confirmed", "Requested", "Declined", "Assigned"] as const;
function serviceTime(event: ServiceEvent) {
  if (event.isAllDay) return translate("events.allDay");
  const start = event.startTime?.slice(0, 5);
  const end = event.endTime?.slice(0, 5);
  return start && end ? start + "–" + end + (end < start ? " (+1)" : "") : start || "";
}

function serviceDetails(event: ServiceEvent) {
  return [serviceTime(event), event.location ?? "", event.room ?? ""];
}

function serviceLabel(event: ServiceEvent) {
  return [event.title, event.location, event.room].filter(Boolean).join(" · ");
}

const emptyFilters = { service: "", link: "" as WorkloadLink | "", fromDate: "", toDate: "", query: "", status: "" };

function VacancyAvailability({ departmentId, eventId, contactId, hideOverlaps, hideAbsences, localOverlap, children }: {
  departmentId?: string; eventId: string; contactId: string; hideOverlaps: boolean; hideAbsences: boolean;
  localOverlap: boolean; children: ReactNode;
}) {
  const [attempt, setAttempt] = useState(0);
  const result = useStaffingAvailability(departmentId ?? "", eventId, departmentId ? contactId : undefined, attempt);
  if (hideOverlaps && localOverlap) return null;
  if (!departmentId) return <div>{children}</div>;
  if (result?.kind === "ready" && ((hideOverlaps && result.overlap) || (hideAbsences && result.absent))) return null;
  const [checking, failed, absent, overlap, clear] = {
    en: ["Checking availability…", "Availability could not be checked", "Recorded absence", "Overlapping duty", "No absence or overlap found"],
    de: ["Verfügbarkeit wird geprüft…", "Verfügbarkeit konnte nicht geprüft werden", "Erfasste Abwesenheit", "Überschneidender Dienst", "Keine Abwesenheit oder Überschneidung gefunden"],
    fr: ["Vérification en cours…", "Disponibilité non vérifiée", "Absence enregistrée", "Service simultané", "Aucune absence ni conflit détecté"],
    it: ["Verifica in corso…", "Disponibilità non verificata", "Assenza registrata", "Servizio sovrapposto", "Nessuna assenza o sovrapposizione rilevata"],
  }[getActiveLanguage()];
  return <div>{children}<small role="status">{result?.kind === "failed" ? failed : result?.kind !== "ready" ? checking
    : [result.absent && absent, (localOverlap || result.overlap) && overlap].filter(Boolean).join(" · ") || clear}</small>
    {result?.kind === "failed" && <button type="button" className="button button-secondary" onClick={() => setAttempt(value => value + 1)}>
      {({ en: "Retry availability check", de: "Verfügbarkeit erneut prüfen", fr: "Revérifier la disponibilité", it: "Ricontrolla disponibilità" })[getActiveLanguage()]}
    </button>}
  </div>;
}

export function VolunteerWorkload({ meetsRequirements, departmentId, onReviewVacancy, history, today, scheduleRange, events: allEvents, contacts, matchesCategory, onOpenEvent, openPerson, onNotice }: {
  departmentId?: string;
  meetsRequirements?: (id: string, required: string[], date: string) => boolean;
  onReviewVacancy?: (event: ServiceEvent, index: number, contactId: string) => void;
  history: ServiceEvent[]; today: string;
  scheduleRange?: boolean; events: ServiceEvent[]; contacts: Contact[]; matchesCategory: (position: ServicePosition) => boolean;
  onOpenEvent: (event: ServiceEvent, target?: import("./module-registry").EventRoleTarget | { roleNumber: number; role: string; snapshot: ServicePosition }, trigger?: HTMLButtonElement) => void; openPerson?: (id: string) => void; onNotice: (message: string) => void;
}) {
  const [localFilters, setFilters] = useState(emptyFilters);
  const filters = scheduleRange ? { ...localFilters, fromDate: "", toDate: "" } : localFilters;
  const { fromDate, toDate, query, status } = filters;
  const serviceQuery = filters.service.trim().toLowerCase();
  const events = serviceQuery ? allEvents.filter(event => serviceLabel(event).toLowerCase().includes(serviceQuery)) : allEvents;
  const t = labels[getActiveLanguage()];
  const invalidRange = Boolean(fromDate && toDate && fromDate > toDate);
  const [eventLimit, setEventLimit] = useState(5);
  const [reviewing, setReviewing] = useState("");
  const [qualifiedOnly, setQualifiedOnly] = useState(false);
  const [hideAbsences, setHideAbsences] = useState(false);
  const [hideOverlaps, setHideOverlaps] = useState(false);
  const [showPrevious, setShowPrevious] = useState(false);
  const [previousTitle, previousHelp] = {
    en: ["Previous volunteers without a matching duty", "Last matching confirmed duty. Includes only linked contacts absent from the selected duties, regardless of response filter. Check availability before assigning."],
    de: ["Frühere Mitarbeitende ohne passenden Dienst", "Letzter passender bestätigter Dienst. Nur verknüpfte Kontakte ohne ausgewählten Dienst, unabhängig vom Antwortfilter. Verfügbarkeit vor der Einteilung prüfen."],
    fr: ["Anciens bénévoles sans service correspondant", "Dernier service confirmé correspondant. Contacts liés sans service sélectionné, quel que soit le filtre de réponse. Vérifier la disponibilité."],
    it: ["Volontari precedenti senza turno corrispondente", "Ultimo turno confermato corrispondente. Solo contatti collegati senza turni selezionati, indipendentemente dal filtro delle risposte. Verificare la disponibilità."],
  }[getActiveLanguage()];
  const [linkTitle, anyLink, linked, imported, unlinked] = {
    en: ["Contact link", "All assignments", "Linked contact", "ChurchTools without contact", "Other unlinked assignment"],
    de: ["Kontaktverknüpfung", "Alle Einteilungen", "Verknüpfter Kontakt", "ChurchTools ohne Kontakt", "Sonstige Einteilung ohne Kontakt"],
    fr: ["Lien au contact", "Toutes les affectations", "Contact associé", "ChurchTools sans contact", "Autre affectation sans contact"],
    it: ["Collegamento al contatto", "Tutti gli incarichi", "Contatto collegato", "ChurchTools senza contatto", "Altro incarico senza contatto"],
  }[getActiveLanguage()];
  const links = { linked, imported, unlinked };
  const includeLinked = !filters.link || filters.link === "linked";
  const [minimumDays, setMinimumDays] = useState("");
  const [sinceLabel, daysLabel, exportPrevious] = {
    en: ["Minimum days since last confirmed duty", "Days since last confirmed duty", "Export previous volunteers"],
    de: ["Mindestens so viele Tage seit dem letzten bestätigten Dienst", "Tage seit dem letzten bestätigten Dienst", "Frühere Mitarbeitende exportieren"],
    fr: ["Minimum de jours depuis le dernier service confirmé", "Jours depuis le dernier service confirmé", "Exporter les anciens bénévoles"],
    it: ["Giorni minimi dall’ultimo turno confermato", "Giorni dall’ultimo turno confermato", "Esporta volontari precedenti"],
  }[getActiveLanguage()];
  const previous = includeLinked && showPrevious ? previousVolunteers(history, events, contacts, matchesCategory, today, filters)
    .filter(person => person.daysSince >= Number(minimumDays)) : [];
  const [summary, setSummary] = useState(false);
  const [minHours, setMinHours] = useState("");
  const [maxHours, setMaxHours] = useState("");
  const [overlapOnly, setOverlapOnly] = useState(false);
  const [unknownOnly, setUnknownOnly] = useState(false);
  const [minLabel, maxLabel, unknownOnlyLabel, invalidHours] = {
    en: ["Minimum scheduled hours", "Maximum scheduled hours", "Only volunteers with untimed events", "The maximum must be at least the minimum."],
    de: ["Mindestens geplante Stunden", "Höchstens geplante Stunden", "Nur Mitarbeitende mit Terminen ohne Zeitangabe", "Das Maximum muss mindestens dem Minimum entsprechen."],
    fr: ["Heures planifiées minimum", "Heures planifiées maximum", "Uniquement les bénévoles avec des événements sans horaire", "Le maximum doit être supérieur ou égal au minimum."],
    it: ["Ore pianificate minime", "Ore pianificate massime", "Solo volontari con eventi senza orario", "Il massimo deve essere maggiore o uguale al minimo."],
  }[getActiveLanguage()];
  const [minWeekly, setMinWeekly] = useState("");
  const [maxWeekly, setMaxWeekly] = useState("");
  const weeklyMaximum = maxWeekly === "" ? Infinity : Math.max(0, Number(maxWeekly));
  const weeklyMaximumLabel = {
    en: "Maximum hours in the busiest week",
    de: "Maximale Stunden in der arbeitsreichsten Woche",
    fr: "Maximum d’heures dans la semaine la plus chargée",
    it: "Ore massime nella settimana più intensa",
  }[getActiveLanguage()];
  const weeklyMinimumLabel = {
    en: "Minimum scheduled hours in a single week",
    de: "Mindestens geplante Stunden in einer einzelnen Woche",
    fr: "Minimum d’heures planifiées sur une même semaine",
    it: "Ore minime pianificate in una singola settimana",
  }[getActiveLanguage()];
  const weeklyMinimum = Math.max(0, Number(minWeekly));
  const [limitMode, setLimitMode] = useState("within");
  const reviewLimit = maxWeekly !== "" && limitMode !== "within";
  const [limitLabel, within, crossing, exceeded, flaggedWeeks] = {
    en: ["Weekly limit review", "Within limit", "Unconfirmed duties would exceed limit", "Confirmed duties exceed limit", "Weeks over limit"],
    de: ["Wochenlimit prüfen", "Innerhalb des Limits", "Unbestätigte Dienste würden das Limit überschreiten", "Bestätigte Dienste überschreiten das Limit", "Wochen über dem Limit"],
    fr: ["Limite hebdomadaire", "Dans la limite", "Dépassement si les services sont confirmés", "Services confirmés au-delà de la limite", "Semaines au-delà de la limite"],
    it: ["Limite settimanale", "Entro il limite", "Oltre il limite se i turni vengono confermati", "Turni confermati oltre il limite", "Settimane oltre il limite"],
  }[getActiveLanguage()];
  function matchesWeek(person: ReturnType<typeof buildWorkload>[number], week: { monday: string; minutes: number }) {
    if (week.minutes / 60 < weeklyMinimum) return false;
    if (!reviewLimit) return true;
    const confirmed = (person.confirmedByWeek.get(week.monday) ?? 0) / 60;
    return week.minutes / 60 > weeklyMaximum && (limitMode === "crossing" ? confirmed <= weeklyMaximum : confirmed > weeklyMaximum);
  }
  const lower = Math.max(0, Number(minHours));
  const upper = maxHours === "" ? Infinity : Math.max(0, Number(maxHours));
  const [minimumDaily, setMinimumDaily] = useState("");
  const [peakLabel, minimumDailyLabel, peakHelp] = {
    en: ["Busiest day", "Minimum events on one day", "Select the busiest day count to see every date with that many distinct events."],
    de: ["Stärkster Tag", "Mindestens so viele Anlässe an einem Tag", "Die Zahl zeigt alle Tage mit der höchsten Anzahl verschiedener Anlässe."],
    fr: ["Jour le plus chargé", "Minimum d’événements sur une journée", "Sélectionnez le maximum pour voir toutes les dates ayant ce nombre d’événements distincts."],
    it: ["Giorno più intenso", "Minimo di eventi in un giorno", "Seleziona il massimo per vedere tutte le date con quel numero di eventi distinti."],
  }[getActiveLanguage()];
  const [minimumConsecutive, setMinimumConsecutive] = useState("");
  const [consecutiveLabel, minimumConsecutiveLabel] = {
    en: ["Consecutive duty days", "Minimum consecutive duty days"],
    de: ["Aufeinanderfolgende Diensttage", "Mindestens aufeinanderfolgende Diensttage"],
    fr: ["Jours de service consécutifs", "Minimum de jours de service consécutifs"],
    it: ["Giorni di servizio consecutivi", "Minimo di giorni di servizio consecutivi"],
  }[getActiveLanguage()];
  const [minimumWeeks, setMinimumWeeks] = useState("");
  const [weeksLabel, minimumLabel, weeksHelp] = {
    en: ["Consecutive weeks", "Minimum consecutive weeks", "Longest Monday–Sunday stretch. Select a count to see the most recent matching stretch."],
    de: ["Wochen in Folge", "Mindestens so viele Wochen in Folge", "Längste Folge von Montag bis Sonntag. Die Zahl zeigt die jüngste passende Folge."],
    fr: ["Semaines consécutives", "Minimum de semaines consécutives", "Semaines du lundi au dimanche. Sélectionnez le nombre pour voir la série la plus récente de cette longueur."],
    it: ["Settimane consecutive", "Minimo di settimane consecutive", "Settimane da lunedì a domenica. Seleziona il numero per vedere la serie più recente di questa durata."],
  }[getActiveLanguage()];
  const people = buildWorkload(events, contacts, matchesCategory, filters)
    .filter(person => !summary || (person.consecutiveDays.count >= Number(minimumConsecutive) && person.stretch.count >= Number(minimumWeeks) && person.peak >= Number(minimumDaily)
      && person.time.minutes / 60 >= lower && person.time.minutes / 60 <= upper
      && person.time.peakMinutes / 60 >= weeklyMinimum
      && (reviewLimit ? person.time.weeks.some(week => matchesWeek(person, week)) : person.time.peakMinutes / 60 <= weeklyMaximum)
      && (!overlapOnly || person.time.overlapMinutes > 0)
      && (!unknownOnly || person.time.unknown.size > 0)));
  const [showConflicts, setShowConflicts] = useState(false);
  const [conflictTitle, conflictHelp, noConflicts] = {
    en: ["Overlapping duties", "Checks linked volunteers against other visible events, including those outside your filters. Declined duties are excluded.", "No overlapping duties found."],
    de: ["Überschneidende Dienste", "Prüft verknüpfte Mitarbeitende auch ausserhalb der aktuellen Filter. Abgelehnte Dienste sind ausgeschlossen.", "Keine Überschneidungen gefunden."],
    fr: ["Services simultanés", "Compare les contacts liés aux autres événements visibles, même hors filtres. Les services refusés sont exclus.", "Aucun chevauchement trouvé."],
    it: ["Turni sovrapposti", "Controlla i contatti collegati anche negli eventi visibili fuori dai filtri. I turni rifiutati sono esclusi.", "Nessuna sovrapposizione trovata."],
  }[getActiveLanguage()];
  const selected = new Map<string, Set<string>>();
  const names = new Map<string, string>();
  if (includeLinked && showConflicts) for (const person of people) {
    if (!person.contactId) continue;
    selected.set(person.contactId, new Set(person.rows.filter(row => row.status !== "Declined").map(row => row.event.id)));
    names.set(person.contactId, person.name);
  }
  const reviewingSlots = previous.find(person => person.id === reviewing)?.vacancies ?? [];
  const otherDuties = reviewingSlots.length ? history.filter(event => !event.cancelledAt &&
    visibleDutySlots(event).some(slot => slot.contactId === reviewing)) : [];
  const reviewed = reviewingSlots.map(item => ({
    needsCheck: meetsRequirements?.(reviewing, item.event.positions?.[item.index]?.qualificationIds ?? [], item.event.eventDate) === false,
    ...item, overlaps: conflictingVolunteerSlots(item.event, otherDuties, reviewing),
  }));
  const byEvent = new Map<string, typeof reviewed>();
  for (const item of reviewed) {
    if (qualifiedOnly && item.needsCheck) continue;
    const group = byEvent.get(item.event.id) ?? [];
    group.push(item);
    byEvent.set(item.event.id, group);
  }
  const conflicts = includeLinked && showConflicts ? overlappingDuties(history, selected) : [];
  const total = people.reduce((sum, person) => sum + person.rows.length, 0);

  const [roleBasis, setRoleBasis] = useState(false);
  const [roleShare, roleHelp, includedLabel] = {
    en: ["Share of events with matching roles", "Count only events with a visible role matching the role and category filters, including open positions.", "Events counted"],
    de: ["Anteil der Anlässe mit passenden Diensten", "Nur Anlässe mit einem sichtbaren Dienst der gewählten Rolle und Kategorie zählen. Offene Stellen zählen mit.", "Gezählte Anlässe"],
    fr: ["Part des événements avec rôles correspondants", "Seuls les événements avec un rôle visible correspondant aux filtres de rôle et de catégorie sont comptés, postes vacants inclus.", "Événements comptés"],
    it: ["Quota di eventi con ruoli corrispondenti", "Conta solo gli eventi con ruoli visibili che corrispondono ai filtri di ruolo e categoria, inclusi i posti vacanti.", "Eventi conteggiati"],
  }[getActiveLanguage()];
  const countedEvents = summary ? workloadEvents(events, fromDate, toDate, roleBasis ? matchesCategory : undefined) : [];
  const eventCount = countedEvents.length;
  const [sort, setSort] = useState({ column: 2, descending: true });
  const [shareLabel, shareHelp] = roleBasis ? [roleShare, roleHelp] : {
    en: ["Event share", "Share of selected events with a matching duty. Includes unstaffed events and excludes cancelled events."],
    de: ["Anteil der Anlässe", "Anteil der ausgewählten Anlässe mit passendem Dienst. Unbesetzte Anlässe zählen mit, abgesagte nicht."],
    fr: ["Part des événements", "Part des événements sélectionnés avec un service correspondant. Les événements sans équipe sont inclus, les annulations exclues."],
    it: ["Quota eventi", "Percentuale degli eventi selezionati con un turno corrispondente. Include gli eventi senza incarichi ed esclude quelli annullati."],
  }[getActiveLanguage()];
  const [summaryLabel, dateLabel, eventLabel, explanation] = {
    en: ["Summarize by volunteer", "Duty dates", "Events", "Dates and events count each service date or event once and exclude declined duties."],
    de: ["Nach Mitarbeitenden zusammenfassen", "Einsatztage", "Anlässe", "Jeder Tag und Anlass zählt einmal. Abgelehnte Dienste zählen nicht mit."],
    fr: ["Regrouper par bénévole", "Jours de service", "Événements", "Chaque jour et événement compte une seule fois, hors services refusés."],
    it: ["Raggruppa per volontario", "Giorni di servizio", "Eventi", "Ogni giorno ed evento conta una sola volta, esclusi i turni rifiutati."],
  }[getActiveLanguage()];
  const [hoursLabel, unknownLabel, hoursHelp] = {
    en: ["Scheduled (h:mm)", "Untimed events", "Overlaps count once. All-day events and duties without a clear end time are excluded from hours."],
    de: ["Geplant (h:mm)", "Ohne Zeitangabe", "Überschneidungen zählen einmal. Ganztägige Anlässe und Dienste ohne eindeutige Endzeit zählen nicht zur Stundensumme."],
    fr: ["Durée prévue (h:mm)", "Sans durée", "Les chevauchements comptent une fois. Les journées entières et les services sans heure de fin précise sont exclus du total."],
    it: ["Durata prevista (h:mm)", "Senza durata", "Le sovrapposizioni contano una volta. Sono esclusi gli eventi di un giorno intero e i turni senza fine precisa."],
  }[getActiveLanguage()];
  const hours = (minutes: number) => Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0");
  const peakWeekLabel = {
    en: "Busiest week (h:mm)", de: "Stärkste Woche (h:mm)",
    fr: "Semaine la plus chargée (h:mm)", it: "Settimana più intensa (h:mm)",
  }[getActiveLanguage()];
  const [confirmedHours, extraHours, splitHelp] = {
    en: ["Confirmed (h:mm)", "Additional unconfirmed (h:mm)", "Unconfirmed hours count only time outside confirmed duties."],
    de: ["Bestätigt (h:mm)", "Zusätzlich unbestätigt (h:mm)", "Unbestätigte Stunden zählen nur ausserhalb bestätigter Dienste."],
    fr: ["Confirmé (h:mm)", "En attente hors temps confirmé (h:mm)", "Les heures non confirmées excluent le temps déjà confirmé."],
    it: ["Confermato (h:mm)", "Ore aggiuntive non confermate (h:mm)", "Le ore non confermate escludono il tempo già confermato."],
  }[getActiveLanguage()];
  const serviceColumns = {
    en: ["Time", "Location", "Room"], de: ["Zeit", "Ort", "Raum"],
    fr: ["Horaire", "Lieu", "Salle"], it: ["Orario", "Luogo", "Sala"],
  }[getActiveLanguage()];
  const overlapHours = { en: "Overlapping time (h:mm)", de: "Überschneidungen (h:mm)",
    fr: "Temps en chevauchement (h:mm)", it: "Tempo sovrapposto (h:mm)" }[getActiveLanguage()];
  const columns = summary ? [t.columns[0], dateLabel, eventLabel, peakLabel, weeksLabel, hoursLabel, unknownLabel, shareLabel + " (n=" + eventCount + ")", t.Confirmed, t.Requested, t.Assigned, t.Declined, peakWeekLabel, linkTitle, confirmedHours, extraHours, consecutiveLabel, overlapHours, ...(reviewLimit ? [flaggedWeeks] : [])] : [...t.columns, linkTitle, ...serviceColumns];
  type Person = typeof people[number];
  function summaryValues(person: Person) {
    return [person.name, person.dutyDates, person.dutyEvents, person.peak, person.stretch.count,
      person.time.minutes, person.time.unknown.size, person.dutyEvents, person.confirmed,
      person.requested, person.assigned, person.declined, person.time.peakMinutes, links[person.link], person.confirmedMinutes, person.time.minutes - person.confirmedMinutes,
      person.consecutiveDays.count, person.time.overlapMinutes, ...(reviewLimit ? [person.time.weeks.filter(week => matchesWeek(person, week)).length] : [])];
  }
  const ranked = summary ? people.map(person => ({ person, values: summaryValues(person) })).sort((a, b) => {
    const left = a.values[sort.column], right = b.values[sort.column];
    const difference = typeof left === "number" && typeof right === "number"
      ? left - right : String(left).localeCompare(String(right), getActiveLanguage(), { numeric: true });
    return sort.descending ? -difference : difference;
  }).map(row => row.person) : [];
  const metricLabels = { ...t, overlapHours, days: consecutiveLabel, flaggedWeeks, confirmedHours, extraHours, peak: peakLabel, peakWeek: peakWeekLabel, share: shareLabel, weeks: weeksLabel, hours: hoursLabel, untimed: unknownLabel };
  type Metric = "overlapHours" | "days" | "flaggedWeeks" | "confirmedHours" | "extraHours" | "peakWeek" | "peak" | "share" | "weeks" | "hours" | "untimed" | typeof statuses[number];
  const [expanded, setExpanded] = useState<{ id: string; metric: Metric }>();
  function matchesMetric(person: Person, row: Person["rows"][number], metric: Metric) {
    if (metric === "flaggedWeeks") return reviewLimit && row.status !== "Declined" && person.time.weeks.some(week => matchesWeek(person, week) && week.events.has(row.event.id));
    if (metric === "overlapHours") return row.status !== "Declined" && person.time.overlapEvents.has(row.event.id);
    if (metric === "confirmedHours") return row.status === "Confirmed" && person.time.known.has(row.event.id);
    if (metric === "extraHours") return (row.status === "Requested" || row.status === "Assigned") && person.additionalEvents.has(row.event.id);
    if (metric === "peakWeek") return row.status !== "Declined" && person.time.peakWeeks.some(week => week.events.has(row.event.id));
    if (metric === "hours" || metric === "untimed") {
      const ids = metric === "hours" ? person.time.known : person.time.unknown;
      return row.status !== "Declined" && ids.has(row.event.id);
    }
    if (metric === "peak") return row.status !== "Declined" && person.peakDates.has(row.event.eventDate);
    if (metric === "days") return row.status !== "Declined" && person.consecutiveDays.dates.has(row.event.eventDate);
    if (metric === "weeks") return row.status !== "Declined" && person.stretch.dates.has(row.event.eventDate);
    return metric === "share" ? row.status !== "Declined" : row.status === metric;
  }
  function dutyList(person: Person, metric?: Metric, weekEvents?: Set<string>) {
    const rows = metric ? person.rows.filter(row => (!weekEvents || weekEvents.has(row.event.id)) && matchesMetric(person, row, metric)) : person.rows;
    return <ul>{rows.map(({ event, role, category, status, index }) => <li key={event.id + ":" + index}>
        <button type="button" className="button button-secondary" data-no-translate onClick={e => {
          const snapshot = event.positions?.[index];
          onOpenEvent(event, snapshot ? { role, roleNumber: index + 1, snapshot } : undefined, e.currentTarget);
        }}>{serviceLabel(event)}</button>
        <span>{formatUserDate(event.eventDate)}{" "}{serviceTime(event)} · <span data-no-translate>{category && category + " · "}{role}</span> · {t[status]}</span>
      </li>)}</ul>;
  }
  function metricCell(person: Person, metric: Metric, count: number) {
    const value = metric === "share" ? workloadShare(count, eventCount) : metric === "hours" || metric === "peakWeek" || metric === "confirmedHours" || metric === "extraHours" || metric === "overlapHours" ? hours(count) : count;
    const label = metricLabels[metric];
    const open = expanded?.id === person.id && expanded.metric === metric;
    return <td>{count ? <button type="button" className="staffing-person-link"
      aria-label={[person.name, label, value].join(" · ")} aria-expanded={open}
      onClick={() => setExpanded(open ? undefined : { id: person.id, metric })}>{value}</button> : value}</td>;
  }
  function reportRows(print: boolean) {
    if (summary) return ranked.map(person => {
      const values = summaryValues(person);
      values[17] = hours(person.time.overlapMinutes);
      values[12] = hours(person.time.peakMinutes);
      values[14] = hours(person.confirmedMinutes);
      values[15] = hours(person.time.minutes - person.confirmedMinutes);
      values[5] = hours(person.time.minutes);
      values[7] = workloadShare(person.dutyEvents, eventCount);
      return values.map(String);
    });
    return people.flatMap(person => person.rows.map(({event, role, category, status}) =>
      [person.name, print ? formatUserDate(event.eventDate) : event.eventDate, event.title, category, role, t[status], links[person.link], ...serviceDetails(event)]));
  }

  const [exportOverlaps, overlapMinutes] = {
    en: ["Export overlapping duties", "Overlap (minutes)"],
    de: ["Überschneidende Dienste exportieren", "Überschneidung (Minuten)"],
    fr: ["Exporter les services simultanés", "Chevauchement (minutes)"],
    it: ["Esporta turni sovrapposti", "Sovrapposizione (minuti)"],
  }[getActiveLanguage()];
  function exportConflicts() {
    const headings = [t.columns[1], t.columns[2], ...serviceColumns, t.columns[4]];
    downloadCsv("overlapping-duties.csv", [
      [t.columns[0], overlapMinutes, ...[1, 2].flatMap(n => headings.map(label => label + " " + n))],
      ...conflicts.map(({ contactId, first, second, minutes }) => [
        names.get(contactId) ?? "", minutes?.toString() ?? "",
        ...[first, second].flatMap(event => [
          event.eventDate, event.title, ...serviceDetails(event),
          visibleDutySlots(event).filter(slot => slot.contactId === contactId && slot.role)
            .map(slot => [slot.category, slot.role].filter(Boolean).join(" · ")).join(" / "),
        ]),
      ]),
    ]);
  }

  function exportPreviousVolunteers() {
    downloadCsv("previous-volunteers.csv", [
      [...t.columns.slice(0, 5), daysLabel, ...serviceColumns],
      ...previous.map(({ name, last, daysSince }) =>
        [name, last.event.eventDate, last.event.title, last.category, last.role, String(daysSince), ...serviceDetails(last.event)]),
    ]);
  }
  const [weeklyTitle, weeklyCsv, weeklyPrint, mondayLabel, sundayLabel, timedLabel] = {
    en: ["Weekly workload", "Export weekly workload", "Print weekly workload", "Monday", "Sunday", "Timed events"],
    de: ["Wöchentliche Auslastung", "Wochenauslastung exportieren", "Wochenauslastung drucken", "Montag", "Sonntag", "Termine mit Zeitangabe"],
    fr: ["Charge hebdomadaire", "Exporter la charge hebdomadaire", "Imprimer la charge hebdomadaire", "Lundi", "Dimanche", "Événements avec horaire"],
    it: ["Carico settimanale", "Esporta carico settimanale", "Stampa carico settimanale", "Lunedì", "Domenica", "Eventi con orario"],
  }[getActiveLanguage()];
  const weeklyColumns = [t.columns[0], mondayLabel, sundayLabel, hoursLabel, timedLabel, unknownLabel, linkTitle, confirmedHours, extraHours, overlapHours];
  const hasWeeks = ranked.some(person => person.time.known.size || person.time.unknown.size);
  function weeklyRows(print: boolean) {
    const date = (value: string) => print ? formatUserDate(value) : value;
    return ranked.flatMap(person => person.time.allWeeks.filter(week => matchesWeek(person, week)).map(week => [
      person.name, date(week.monday), date(week.sunday), hours(week.minutes),
      String(week.events.size), String(week.untimed.size), links[person.link],
      hours(person.confirmedByWeek.get(week.monday) ?? 0),
      hours(week.minutes - (person.confirmedByWeek.get(week.monday) ?? 0)), hours(week.overlapMinutes),
    ]));
  }
  function exportWorkload() {
    downloadCsv("volunteer-workload.csv", [columns, ...reportRows(false)]);
  }
  function downloadCsv(filename: string, rows: readonly (readonly string[])[]) {
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function printWorkload(weekly = false) {
    const title = weekly ? weeklyTitle : t.title;
    const headings = weekly ? weeklyColumns : columns;
    const rows = weekly ? weeklyRows(true) : reportRows(true);
    const popup = window.open("", "_blank", "width=1000,height=750");
    if (!popup) return onNotice(t.blocked);
    popup.opener = null;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${getActiveLanguage()}"><head><meta charset="utf-8">
      <title>${printHtml(title)}</title><style>
      body{font:12px/1.5 Arial,sans-serif;margin:1.5rem}table{width:100%;border-collapse:collapse}
      th,td{text-align:left;vertical-align:top;padding:6px;border-bottom:1px solid #ccc;overflow-wrap:anywhere}
      tr{break-inside:avoid}th{border-bottom:2px solid #333}
      </style></head><body><h1>${printHtml(title)}</h1>${weekly ? "" : "<p>" + printHtml(t.count) + " · " + total + "</p>"}
      ${weekly ? "<p>" + printHtml(hoursHelp + (reviewLimit ? " · " + (limitMode === "crossing" ? crossing : exceeded) : "") + (weeklyMinimum ? " · " + weeklyMinimumLabel + " " + weeklyMinimum : "") + (maxWeekly !== "" ? " · " + weeklyMaximumLabel + " " + weeklyMaximum : "")) + "</p>" : summary ? "<p>" + printHtml([explanation, shareHelp, peakHelp, weeksHelp, hoursHelp].join(" ")) + "</p>" : ""}
      <table><thead><tr>${headings.map(label => "<th>" + printHtml(label) + "</th>").join("")}</tr></thead>
      <tbody>${rows.map(row => "<tr>" + row.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table>
      </body></html>`);
    popup.document.close();
    popup.focus();
    popup.print();
  }

  return <section className="event-workload" aria-label={t.title}>
    <div className="form-row">
      {!scheduleRange && <><label>{t.from}<input type="date" value={fromDate} max={toDate || undefined} onChange={e => setFilters({...filters, fromDate:e.target.value})} /></label>
      <label>{t.to}<input type="date" value={toDate} min={fromDate || undefined} onChange={e => setFilters({...filters, toDate:e.target.value})} /></label></>}
      <label>{({ en: "Service, location or room", de: "Anlass, Ort oder Raum", fr: "Événement, lieu ou salle", it: "Evento, luogo o sala" })[getActiveLanguage()]}
        <input type="search" value={filters.service} onChange={e => setFilters({...filters, service:e.target.value})} /></label>
      <label>{t.search}<input type="search" value={query} onChange={e => setFilters({...filters, query:e.target.value})} /></label>
      <label>{linkTitle}<select value={filters.link} onChange={event => {
        setFilters({ ...filters, link: event.currentTarget.value as WorkloadLink | "" });
        setExpanded(undefined);
      }}>
        <option value="">{anyLink}</option>
        {Object.entries(links).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select></label>
      <label>{t.columns[5]}<select value={status} onChange={e => setFilters({...filters, status:e.target.value})}>
        <option value="">{t.all}</option>{statuses.map(key => <option key={key} value={key}>{t[key]}</option>)}
      </select></label>
    </div>
    <label><input type="checkbox" checked={summary} onChange={event => { setSummary(event.target.checked); setExpanded(undefined); }} /> {summaryLabel}</label>
    {summary && <>
      <label>{minimumConsecutiveLabel}<input type="number" min={0} step={1} value={minimumConsecutive}
        onChange={e => { setMinimumConsecutive(e.target.value); setExpanded(undefined); }} /></label>
      <label>{minimumLabel}<input type="number" min={0} step={1} value={minimumWeeks}
        onChange={e => { setMinimumWeeks(e.target.value); setExpanded(undefined); }} /></label>
      <label><input type="checkbox" checked={roleBasis} onChange={event => {
        setRoleBasis(event.target.checked); setExpanded(undefined);
      }} /> {roleShare}</label>
      <details className="workload-counted-events">
        <summary>{includedLabel} ({eventCount})</summary>
        <ul>{countedEvents.map(event => <li key={event.id}>
          <button type="button" className="staffing-person-link" onClick={e => onOpenEvent(event, undefined, e.currentTarget)}>
            {formatUserDate(event.eventDate)} {serviceTime(event)} · <span data-no-translate>{serviceLabel(event)}</span>
          </button>
        </li>)}</ul>
      </details>
      <label>{minimumDailyLabel}<input type="number" min={0} step={1} value={minimumDaily}
        onChange={e => { setMinimumDaily(e.target.value); setExpanded(undefined); }} /></label>
      <label>{minLabel}<input type="number" min={0} step="any" value={minHours}
        onChange={e => { setMinHours(e.target.value); setExpanded(undefined); }} /></label>
      <label>{weeklyMaximumLabel}<input type="number" min={0} step="any" value={maxWeekly}
        onChange={e => { setMaxWeekly(e.target.value); setExpanded(undefined);
          if (!e.target.value) { setLimitMode("within"); if (sort.column === 18) setSort({column: 2, descending: true}); }
        }} /></label>
      {maxWeekly !== "" && <label>{limitLabel}<select value={limitMode} onChange={e => {
        setLimitMode(e.target.value); setExpanded(undefined);
        if (sort.column === 18) setSort({column: 2, descending: true});
      }}>
        <option value="within">{within}</option>
        <option value="crossing">{crossing}</option>
        <option value="exceeded">{exceeded}</option>
      </select></label>}
      <label>{weeklyMinimumLabel}<input type="number" min={0} step="any" value={minWeekly}
        onChange={e => { setMinWeekly(e.target.value); setExpanded(undefined); }} /></label>
      <label>{maxLabel}<input type="number" min={0} step="any" value={maxHours}
        onChange={e => { setMaxHours(e.target.value); setExpanded(undefined); }} /></label>
      {(lower > upper || (!reviewLimit && weeklyMinimum > weeklyMaximum)) && <p role="alert">{invalidHours}</p>}
      <label><input type="checkbox" checked={overlapOnly}
        onChange={e => { setOverlapOnly(e.target.checked); setExpanded(undefined); }} />
        {{ en: "Only volunteers with overlapping timed events", de: "Nur Personen mit zeitlich überlappenden Terminen",
          fr: "Uniquement les bénévoles avec des horaires qui se chevauchent", it: "Solo volontari con orari sovrapposti" }[getActiveLanguage()]}</label>
      <label><input type="checkbox" checked={unknownOnly}
        onChange={e => { setUnknownOnly(e.target.checked); setExpanded(undefined); }} /> {unknownOnlyLabel}</label>
      <p>{explanation} {shareHelp} {peakHelp} {weeksHelp} {hoursHelp} {splitHelp}</p>
    </>}
    <div className="form-actions">
      <button className="button button-secondary" type="button" onClick={() => { setFilters(emptyFilters); setMinimumConsecutive(""); setMinimumWeeks(""); setMinimumDaily(""); setMinHours(""); setMinWeekly(""); setMaxWeekly(""); setLimitMode("within"); setMaxHours(""); setUnknownOnly(false); setOverlapOnly(false); setMinimumDays(""); setHideOverlaps(false); setHideAbsences(false); setQualifiedOnly(false); setRoleBasis(false); setSort({ column: 2, descending: true }); setExpanded(undefined); }}>{t.reset}</button>
      <button className="button button-secondary" type="button" onClick={exportWorkload} disabled={!total}><Download size={15} />{t.export}</button>
      <button className="button button-secondary" type="button" onClick={() => printWorkload()} disabled={!total}><Printer size={15} />{t.print}</button>
      {summary && <>
        <button className="button button-secondary" type="button" disabled={!hasWeeks}
          onClick={() => downloadCsv("weekly-workload.csv", [weeklyColumns, ...weeklyRows(false)])}><Download size={15} />{weeklyCsv}</button>
        <button className="button button-secondary" type="button" disabled={!hasWeeks}
          onClick={() => printWorkload(true)}><Printer size={15} />{weeklyPrint}</button>
      </>}
    </div>
    {invalidRange && <p role="alert">{t.invalid}</p>}
    <details hidden={!includeLinked} onToggle={event => setShowConflicts(event.currentTarget.open)}>
      <summary>{conflictTitle}{showConflicts && " (" + conflicts.length + ")"}</summary>
      <p>{conflictHelp}</p>
      {showConflicts && !conflicts.length && !invalidRange && <p role="status">{noConflicts}</p>}
      {conflicts.length > 0 && <button className="button button-secondary" type="button" onClick={exportConflicts}>
        <Download size={15} />{exportOverlaps}</button>}
      <ul>{conflicts.map(({ contactId, first, second, minutes }) => <li key={contactId + ":" + first.id + ":" + second.id}>
        <strong data-no-translate>{names.get(contactId)}</strong>
        {minutes !== undefined && <span> · {overlapMinutes} · {minutes}</span>}
        {[first, second].map(item => <div key={item.id}>
          <span data-no-translate>{formatUserDate(item.eventDate)} · {serviceTime(item)} · {serviceLabel(item)}</span>
          {visibleDutySlots(item).filter(slot => slot.contactId === contactId && slot.role).map(slot =>
            <button key={slot.roleNumber} type="button" className="button button-secondary"
              data-no-translate onClick={e => onOpenEvent(item, slot, e.currentTarget)}>
              {[slot.category, slot.role].filter(Boolean).join(" · ")}
            </button>)}
        </div>)}
      </li>)}</ul>
    </details>
    <details hidden={!includeLinked} onToggle={event => {
      if (event.target !== event.currentTarget) return;
      setShowPrevious(event.currentTarget.open);
      setReviewing("");
    }}>
      <summary>{previousTitle}{showPrevious && " (" + previous.length + ")"}</summary>
      <p>{previousHelp}</p>
      <label>{sinceLabel}<input type="number" min={0} step={1} value={minimumDays}
        onChange={event => setMinimumDays(event.currentTarget.value)} /></label>
      <button type="button" className="button button-secondary" disabled={!previous.length}
        onClick={exportPreviousVolunteers}><Download size={15} />{exportPrevious}</button>
      <ul>{previous.map(({ id, name, last, daysSince, vacancies }) => <li key={id}>
        <strong data-no-translate>{name}</strong>
        <span>{daysLabel} · {daysSince}</span>
        <span>{formatUserDate(last.event.eventDate)} {serviceTime(last.event)} · <span data-no-translate>{last.role}</span></span>
        {openPerson && <button type="button" className="button button-secondary" onClick={() => openPerson(id)}>{t.profile}</button>}
        <button type="button" className="button button-secondary" data-no-translate onClick={e => onOpenEvent(last.event, { contactId: id, role: last.role, roleNumber: last.index + 1 }, e.currentTarget)}>{serviceLabel(last.event)}</button>
        {onReviewVacancy && vacancies.length > 0 && <details open={reviewing === id}>
          <summary onClick={event => { event.preventDefault(); setEventLimit(5); setReviewing(current => current === id ? "" : id); }}>{({ en: "Review matching open roles", de: "Passende offene Dienste prüfen", fr: "Examiner les rôles disponibles", it: "Verifica ruoli disponibili" })[getActiveLanguage()]} ({vacancies.length})</summary>
          {reviewing === id && <>
            <p>{conflictHelp}</p>
            <label><input type="checkbox" checked={hideOverlaps} onChange={event => setHideOverlaps(event.target.checked)} />
              {({ en: "Hide roles with overlapping duties", de: "Dienste mit Überschneidungen ausblenden", fr: "Masquer les rôles en conflit", it: "Nascondi i ruoli con sovrapposizioni" })[getActiveLanguage()]}
            </label>
            {departmentId && <label><input type="checkbox" checked={hideAbsences} onChange={event => setHideAbsences(event.target.checked)} />
              {({ en: "Hide roles during recorded absences", de: "Dienste während erfasster Abwesenheiten ausblenden", fr: "Masquer les rôles pendant les absences enregistrées", it: "Nascondi ruoli durante le assenze registrate" })[getActiveLanguage()]}
            </label>}
            {reviewed.some(item => item.needsCheck) && <label>
              <input type="checkbox" checked={qualifiedOnly} onChange={event => setQualifiedOnly(event.target.checked)} />
              {({ en: "Show only roles with requirements met", de: "Nur Dienste mit erfüllten Anforderungen anzeigen", fr: "Afficher uniquement les rôles dont les critères sont remplis", it: "Mostra solo ruoli con requisiti soddisfatti" })[getActiveLanguage()]} ({reviewed.filter(item => !item.needsCheck).length}/{reviewed.length})
            </label>}
          {[...byEvent.values()].slice(0, eventLimit).map(group => {
            const { event, overlaps } = group[0];
            return <VacancyAvailability key={JSON.stringify([departmentId, id, event.id, event.rosterRevision, event.eventDate, event.startTime, event.endTime, event.isAllDay])}
              departmentId={departmentId} eventId={event.id} contactId={id} localOverlap={overlaps.length > 0}
              hideOverlaps={hideOverlaps} hideAbsences={hideAbsences}>
            {group.map(({ index, needsCheck }) => <button key={index} type="button"
            className="button button-secondary" data-no-translate onClick={() => onReviewVacancy(event, index, id)}>
            {formatUserDate(event.eventDate)} {serviceTime(event)} · {serviceLabel(event)} · {event.positions?.[index]?.name} #{index + 1}
            {needsCheck && <strong> · {({ en: "Qualification unconfirmed for this date", de: "Qualifikation für dieses Datum unbestätigt", fr: "Qualification non confirmée pour cette date", it: "Qualifica non confermata per questa data" })[getActiveLanguage()]}</strong>}
          </button>)}
            {overlaps.length > 0 && <div>
              <strong>{conflictTitle}</strong>
              {overlaps.map(({ event: other, slot }) => <button type="button" className="staffing-person-link" data-no-translate
                key={other.id + ":" + slot.roleNumber} onClick={e => onOpenEvent(other, slot, e.currentTarget)}>
                {formatUserDate(other.eventDate)} {serviceTime(other)} · {serviceLabel(other)} · {slot.role}
              </button>)}
            </div>}
          </VacancyAvailability>;
          })}
          {byEvent.size > eventLimit && <button type="button" className="button button-secondary" onClick={() => setEventLimit(limit => limit + 5)}>
            {({ en: "Show more events", de: "Weitere Anlässe anzeigen", fr: "Afficher plus d’événements", it: "Mostra altri eventi" })[getActiveLanguage()]} ({byEvent.size - eventLimit})
          </button>}
          </>}
        </details>}
      </li>)}</ul>
    </details>
    <p>{t.help}</p>
    <p role="status">{t.count} · {total}</p>
    {!total ? <p className="empty-state">{t.empty}</p> : summary ? <div className="table-scroll">
      <table className="people-table">
        <thead><tr>{columns.map((label, index) => <th scope="col" key={label}
          aria-sort={sort.column === index ? (sort.descending ? "descending" : "ascending") : undefined}>
          <button type="button" className="staffing-person-link" onClick={() => setSort({
            column: index, descending: sort.column === index ? !sort.descending : index !== 0 && label !== linkTitle,
          })}>{label}{sort.column === index && <span aria-hidden="true">{sort.descending ? " ↓" : " ↑"}</span>}</button>
        </th>)}</tr></thead>
        <tbody>{ranked.map(person => <Fragment key={person.id}><tr>
          <th scope="row" data-no-translate>{person.contactId && openPerson
            ? <button type="button" className="staffing-person-link" onClick={() => openPerson(person.contactId!)}>{person.name}</button>
            : person.name}</th>
          <td>{person.dutyDates}</td><td>{person.dutyEvents}</td>{metricCell(person, "peak", person.peak)}{metricCell(person, "weeks", person.stretch.count)}
          {metricCell(person, "hours", person.time.minutes)}{metricCell(person, "untimed", person.time.unknown.size)}{metricCell(person, "share", person.dutyEvents)}
          {metricCell(person, "Confirmed", person.confirmed)}
          {metricCell(person, "Requested", person.requested)}
          {metricCell(person, "Assigned", person.assigned)}
          {metricCell(person, "Declined", person.declined)}
          {metricCell(person, "peakWeek", person.time.peakMinutes)}
          <td>{links[person.link]}</td>
          {metricCell(person, "confirmedHours", person.confirmedMinutes)}
          {metricCell(person, "extraHours", person.time.minutes - person.confirmedMinutes)}
          {metricCell(person, "days", person.consecutiveDays.count)}
          {metricCell(person, "overlapHours", person.time.overlapMinutes)}
          {reviewLimit && metricCell(person, "flaggedWeeks", person.time.weeks.filter(week => matchesWeek(person, week)).length)}
        </tr>
        {expanded?.id === person.id && person.rows.some(row => matchesMetric(person, row, expanded.metric))
          && <tr><td colSpan={columns.length}>
            <strong><span data-no-translate>{person.name}</span> · {metricLabels[expanded.metric]}</strong>
            {expanded.metric === "hours" || expanded.metric === "peakWeek" || expanded.metric === "flaggedWeeks" ? (expanded.metric === "peakWeek"
              ? person.time.peakWeeks : expanded.metric === "flaggedWeeks" ? person.time.weeks.filter(week => matchesWeek(person, week)) : person.time.weeks).map((week, _, weeks) =>
              <details key={week.monday} className="workload-week" open={weeks.length === 1}>
                <summary>{formatUserDate(week.monday)} – {formatUserDate(week.sunday)} · {hours(week.minutes)} · {eventLabel} ({week.events.size})
                  {" · "}{confirmedHours} {hours(person.confirmedByWeek.get(week.monday) ?? 0)}
                  {" · "}{extraHours} {hours(week.minutes - (person.confirmedByWeek.get(week.monday) ?? 0))}
                  {" · "}{overlapHours} {hours(week.overlapMinutes)}</summary>
                {dutyList(person, "hours", week.events)}
              </details>) : dutyList(person, expanded.metric)}
          </td></tr>}
        </Fragment>)}</tbody>
      </table>
    </div> : people.map(person => <details key={person.id}>
      <summary><strong data-no-translate>{person.name}</strong>
        <span>{links[person.link]}</span>
        <span>{person.confirmed} {t.Confirmed} · {person.requested} {t.Requested} · {person.declined} {t.Declined}{person.assigned > 0 && <> · {person.assigned} {t.Assigned}</>}</span>
      </summary>
      {person.contactId && openPerson && <button className="button button-secondary" type="button" onClick={() => openPerson(person.contactId!)}>{t.profile}</button>}
      {dutyList(person)}
    </details>)}
  </section>;
}
