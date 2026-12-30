import { Fragment, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { Contact, ServiceEvent } from "@smart-church/contracts";
import { scheduledDutyTime } from "./event-workload";
import { visibleDutySlots } from "./staffing-directory";
import { rotationAbsences } from "./rotation-availability";
import { rotationSelection, rotationWorkloads, conflictingVolunteerSlots, reviewedStaffingSlot, staffingAssignment, staffingDirectory } from "./staffing-directory";
import { hasQualifications, type VolunteerQualification } from "./VolunteerQualificationReview";
import { editableRole } from "./StaffingCoverage";
import { printAgendaView } from "./print-agenda-view";
import { csvCell } from "./service-exports";
import { formatUserDate } from "./date-format";
import { getActiveLanguage, translate } from "./i18n";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";
import { duplicateVolunteerLabels, ServiceVolunteerOptions, type StaffingCandidateGroup } from "./ServiceVolunteerOptions";
import { restrictedStaffingRoleIds, useStaffingRoleCandidates } from "./staffing-role-candidates";

const endpoint = "/api/events/staffing-bulk";
const maxEvents = 40;
type OccupiedMode = "skip" | "cover" | "replace";
type Status = "ready" | "missing-role" | "choose-slot" | "occupied" | "already-assigned" | "ineligible" | "unavailable";
type PreviewRow = {
  eventId: string;
  title?: string;
  eventDate?: string;
  startTime?: string;
  endTime?: string;
  allDay?: boolean;
  location?: string;
  room?: string;
  pendingSwaps?: number;
  status: Status;
  positionIndex?: number;
  positions?: Array<{ positionIndex: number; name: string; contactName?: string; response?: "pending" | "accepted" | "declined"; occupied: boolean }>;
  reasons?: string[];
  overlappingEventIds?: string[];
};
type Preview = { revision: string; rows: PreviewRow[]; readyCount: number };
function ProjectedWorkload({ schedule, rows, contactId }: {
  schedule: ServiceEvent[]; rows: PreviewRow[]; contactId: string;
}) {
  const ready = new Map(rows.filter(row => row.status === "ready").map(row => [row.eventId, row]));
  if (!ready.size || !contactId) return null;
  const additions = schedule.filter(event => ready.has(event.id) && !event.cancelledAt).map(event => {
    const row = ready.get(event.id)!;
    return { ...event, eventDate: row.eventDate ?? event.eventDate, startTime: row.startTime ?? event.startTime,
      endTime: row.endTime ?? event.endTime, isAllDay: row.allDay ?? event.isAllDay };
  });
  if (additions.length !== ready.size) return null;
  const months = new Set(additions.map(event => event.eventDate.slice(0, 7)));
  const existing = schedule.filter(event => !event.cancelledAt && months.has(event.eventDate.slice(0, 7))
    && visibleDutySlots(event).some(slot => slot.contactId === contactId));
  return <WorkloadChange existing={existing} additions={additions} months={months} />;
}

function WorkloadChange({existing, additions, months}: {
  existing: ServiceEvent[]; additions: ServiceEvent[]; months?: Set<string>;
}) {
  const [heading, events, untimed, note] = {
    en: ["Projected workload", "Events", "Untimed", "Visible duties in months with ready assignments. Overlapping minutes count once."],
    de: ["Voraussichtliche Auslastung", "Termine", "Ohne Zeitangabe", "Sichtbare Dienste in Monaten mit bereiten Zuweisungen. Überschneidungen zählen einmal."],
    fr: ["Charge prévue", "Événements", "Sans horaire", "Services visibles des mois avec des affectations prêtes. Les chevauchements ne comptent qu’une fois."],
    it: ["Carico previsto", "Eventi", "Senza orario", "Servizi visibili nei mesi con incarichi pronti. Le sovrapposizioni si contano una sola volta."],
  }[getActiveLanguage()];
  function describe(list: ServiceEvent[]) {
    const time = scheduledDutyTime(list);
    const duration = Math.floor(time.minutes / 60) + ":" + String(time.minutes % 60).padStart(2, "0");
    return [events + " " + (time.known.size + time.unknown.size), duration + " h", untimed + " " + time.unknown.size].join(" · ");
  }
  if (!months) return <small className="rotation-workload">
    {{ en: "Current → with checked services", de: "Aktuell → mit ausgewählten Diensten",
      fr: "Actuel → avec les services cochés", it: "Attuale → con i servizi selezionati" }[getActiveLanguage()]}
    {" · "}{describe(existing)} → {describe([...existing, ...additions])}
  </small>;
  return <div className="staffing-projection">
    <strong>{heading}</strong>
    <p>{describe(existing)} → {describe([...existing, ...additions])}</p>
    <small>{note} {[...months].sort().join(", ")}</small>
  </div>;
}

type Applied = { applied: number; skipped: number; appliedEventIds?: string[]; skippedEventIds?: string[] };

const coverLabels = {
  en: "Fill vacancies and replace declined assignments only",
  de: "Nur offene und abgesagte Dienste besetzen",
  fr: "Pourvoir uniquement les postes vacants ou refusés",
  it: "Copri solo i posti liberi e gli incarichi rifiutati",
};
function assignmentLabel(position: NonNullable<PreviewRow["positions"]>[number]) {
  const status = position.response === "accepted" ? translate("events.accepted")
    : position.response === "declined" ? translate("events.declined")
    : position.response === "pending" ? translate("events.awaitingResponse") : "";
  return [position.contactName, status].filter(Boolean).join(" · ") || (position.occupied ? translate("events.multiStaffOccupied") : "");
}
const swapWarnings = {
  en: "Pending swaps that will be cancelled",
  de: "Offene Tauschanfragen, die storniert werden",
  fr: "Demandes d’échange en attente qui seront annulées",
  it: "Richieste di scambio in sospeso che saranno annullate",
};
const exclusionLabels = {
  en: ["Exclude", "Restore", "Excluded from this assignment"],
  de: ["Ausschließen", "Wieder aufnehmen", "Von dieser Einteilung ausgeschlossen"],
  fr: ["Exclure", "Rétablir", "Exclus de cette affectation"],
  it: ["Escludi", "Ripristina", "Esclusi da questa assegnazione"],
};
function eventDetails(row: Pick<PreviewRow, "eventDate" | "startTime" | "endTime" | "allDay" | "location" | "room">) {
  const finish = row.eventDate && row.startTime && row.endTime && row.endTime < row.startTime
    ? formatUserDate(new Date(Date.parse(row.eventDate + "T00:00:00Z") + 86400000).toISOString().slice(0, 10)) + " " + row.endTime
    : row.endTime;
  const time = row.allDay ? translate("events.allDay") : [row.startTime, finish].filter(Boolean).join("–");
  return [row.eventDate && formatUserDate(row.eventDate), time, row.location, row.room].filter(Boolean).join(" · ");
}

const statusKey = {
  ready: "events.multiStaffReady", "missing-role": "events.multiStaffMissing", "choose-slot": "events.multiStaffChooseSlot",
  occupied: "events.multiStaffOccupied", "already-assigned": "events.multiStaffAlreadyAssigned",
  ineligible: "events.multiStaffIneligible", unavailable: "events.multiStaffUnavailable",
} as const;
const reasonKey = {
  "protected-slot": "events.multiStaffProtected", qualification: "events.multiStaffQualification",
  "candidate-group": "events.strictGroupsMembershipMissing", absence: "events.multiStaffAbsence", overlap: "events.multiStaffOverlap",
  "batch-overlap": "events.multiStaffBatchOverlap", "invalid-choice": "events.multiStaffInvalidSlot",
} as const;
const personName = (person: Contact) => [person.firstName, person.lastName].filter(Boolean).join(" ");

function rotationSlots(event: ServiceEvent, role: string, fixed?: Readonly<Record<string, number>>) {
  const positions = event.positions ?? [];
  const roleSlots = positions.flatMap((position, index) =>
    (!fixed || fixed[event.id] === index) && position.staffingRoleId?.toLowerCase() === role ? [{ position, index }] : []);
  const editable = roleSlots.filter(({ index }) => editableRole(event, index) === role);
  const slots = editable.flatMap(({ position, index }) => {
    const declined = Boolean(position.contactId && position.responseStatus === "declined");
    if (!declined && (position.contactId || position.assigneeName || position.responseStatus)) return [];
    return [{ event, index, declined, name: position.name }];
  });
  const assigned = new Set(positions.filter(slot => slot.staffingRoleId?.toLowerCase() === role && slot.contactId)
    .map(slot => slot.contactId!.toLowerCase()));
  return { event, slots, assigned, hasRole: roleSlots.length > 0, canEdit: editable.length > 0 };
}

function rotationMatches(plans: ReturnType<typeof rotationSlots>[], personId: string, qualifications: VolunteerQualification[],
  blocked: (id: string) => boolean) {
  return plans.flatMap(({ event, slots, assigned }) => {
    if (blocked(event.id) || assigned.has(personId.toLowerCase())) return [];
    const matches = slots.filter(({ index }) =>
      hasQualifications(personId, event.positions?.[index]?.qualificationIds ?? [], qualifications, event.eventDate));
    // Prefer an empty slot over displacing a declined volunteer.
    const match = matches.find(slot => !slot.declined) ?? matches[0];
    return match ? [match] : [];
  });
}

function RotationPicker({ existing, matches, verified, matching, selectLabel, checkFirst, select }: {
  existing: ServiceEvent[];
  matches: ReturnType<typeof rotationMatches>;
  verified: boolean;
  matching: string;
  selectLabel: string;
  checkFirst: string;
  select: (items: ReturnType<typeof rotationMatches>) => void;
}) {
  const [manual, setManual] = useState<Set<string>>();
  const { selected, blocked } = rotationSelection(matches, manual);
  const byId = new Map(matches.map(item => [item.event.id, item]));
  const checked = matches.filter(item => selected.has(item.event.id));
  const time = scheduledDutyTime(checked.map(item => item.event));
  const hours = (minutes: number) => Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h";
  const [duration, unknown, week] = {
    en: ["Selected services", "Duration unknown", "Week"],
    de: ["Ausgewählte Dienste", "Dauer unbekannt", "Woche"],
    fr: ["Services sélectionnés", "Durée inconnue", "Semaine"],
    it: ["Servizi selezionati", "Durata sconosciuta", "Settimana"]
  }[getActiveLanguage()];
  const [overlap, reset, replace] = {
    en: ["Overlaps", "Restore suggested dates", "Select this service and uncheck"],
    de: ["Überschneidung", "Vorschlag wiederherstellen", "Diesen Termin wählen und folgende abwählen"],
    fr: ["Chevauchement", "Rétablir les dates proposées", "Sélectionner ce service et décocher"],
    it: ["Sovrapposizione", "Ripristina le date suggerite", "Seleziona questo servizio e deseleziona"],
  }[getActiveLanguage()];
  return <details className="rotation-matches">
    <summary>{matching} ({selected.size === matches.length ? matches.length : selected.size + "/" + matches.length})
      {selected.size > 0 && <small className="rotation-duration"> · {duration} · {time.known.size ? hours(time.minutes) : "—"}
        {time.unknown.size > 0 && " · " + unknown + " (" + time.unknown.size + ")"}</small>}
    </summary>
    <WorkloadChange existing={existing} additions={checked.map(item => item.event)} />
    {time.allWeeks.length > 1 && <ul className="rotation-weeks">
      {time.allWeeks.map(row => <li key={row.monday}>
        {week} {formatUserDate(row.monday)} – {formatUserDate(row.sunday)} · {row.events.size ? hours(row.minutes) : "—"}
        {row.untimed.size > 0 && " · " + unknown + " (" + row.untimed.size + ")"}
      </li>)}
    </ul>}
    {matches.map(({ event, name, declined, index }) => {
      const conflicts = blocked.get(event.id) ?? [];
      const summary = conflicts.map(id => {
        const other = byId.get(id)!;
        return [other.event.title, eventDetails({ ...other.event, allDay: other.event.isAllDay }),
          other.name + " #" + (other.index + 1)].join(" · ");
      }).join(" / ");
      return <Fragment key={event.id}>
        <label>
          <input type="checkbox" checked={selected.has(event.id)} disabled={blocked.has(event.id)}
            onChange={change => {
              const next = new Set(selected);
              if (change.currentTarget.checked) next.add(event.id);
              else next.delete(event.id);
              setManual(next);
            }} />
          <bdi data-no-translate>{eventDetails({ ...event, allDay: event.isAllDay })} · {event.title} · {name} #{index + 1}</bdi>
          {declined && " · " + translate("events.declined")}
          {conflicts.length > 0 && <small>{overlap} ({conflicts.length})</small>}
        </label>
        {conflicts.length > 0 && <button className="button button-secondary rotation-replace" type="button"
          aria-label={[event.title, formatUserDate(event.eventDate), event.startTime, replace, summary].join(" · ")}
          onClick={click => {
            const input = click.currentTarget.previousElementSibling?.querySelector("input");
            const next = new Set(selected);
            for (const id of conflicts) next.delete(id);
            next.add(event.id);
            setManual(next);
            requestAnimationFrame(() => input?.focus());
          }}>
          {replace} · <bdi data-no-translate>{summary}</bdi>
        </button>}
      </Fragment>;
    })}
    {manual && <button className="button button-quiet" type="button" onClick={() => setManual(undefined)}>{reset}</button>}
    {matches.length > 0 && (verified
      ? <button className="button button-secondary" type="button" disabled={!selected.size || selected.size > maxEvents}
          onClick={() => select(checked)}>{selectLabel} ({selected.size})</button>
      : <small>{checkFirst}</small>)}
  </details>;
}

function ExistingDuties({ services, personId, onOpenSlot }: {
  services: ServiceEvent[]; personId: string; onOpenSlot: (event: ServiceEvent, index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [view, setView] = useState("all");
  const [title, all, peak, untimed] = {
    en: ["Existing services", "All services", "Busiest weeks", "Duration unknown"],
    de: ["Bestehende Dienste", "Alle Dienste", "Stärkste Wochen", "Dauer unbekannt"],
    fr: ["Services actuels", "Tous les services", "Semaines les plus chargées", "Durée inconnue"],
    it: ["Servizi attuali", "Tutti i servizi", "Settimane più impegnative", "Durata sconosciuta"]
  }[getActiveLanguage()];
  if (!services.length) return null;
  const time = open ? scheduledDutyTime(services) : undefined;
  const weeks = time?.peakWeeks ?? [];
  const peakIds = new Set(weeks.flatMap(week => [...week.events]));
  const active = view === "peak" && peakIds.size ? "peak" : view === "untimed" && time?.unknown.size ? "untimed" : "all";
  const shown = open ? services.filter(event => active === "all" ||
    (active === "peak" ? peakIds.has(event.id) : time?.unknown.has(event.id)))
    .sort((a,b) => a.eventDate.localeCompare(b.eventDate) || a.startTime.localeCompare(b.startTime)) : [];
  return <details className="rotation-existing" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{title} ({services.length})</summary>
    {time && <>
      <label>{title}
        <select value={active} onChange={event => setView(event.currentTarget.value)}>
          <option value="all">{all} ({services.length})</option>
          {!!peakIds.size && <option value="peak">{peak} ({weeks.length})</option>}
          {!!time.unknown.size && <option value="untimed">{untimed} ({time.unknown.size})</option>}
        </select>
      </label>
      {active === "peak" && <small>{weeks.map(week =>
        formatUserDate(week.monday) + " – " + formatUserDate(week.sunday)).join(" · ")}</small>}
      {shown.map(event => <div key={event.id}>
        <bdi data-no-translate>{eventDetails({...event, allDay: event.isAllDay})} · {event.title}</bdi>
        {time.unknown.has(event.id) && <small> · {untimed}</small>}
        {visibleDutySlots(event).filter(slot => slot.contactId === personId && slot.role).map(slot =>
          <button type="button" key={slot.roleNumber} className="staffing-person-link" data-no-translate
            onClick={() => onOpenSlot(event, slot.roleNumber - 1)}>
            {[slot.category, slot.role + " #" + slot.roleNumber].filter(Boolean).join(" · ")}
          </button>)}
      </div>)}
    </>}
  </details>;
}

function RotationComparison({ labels, people, targets, schedule, selected, choose, onOpenSlot, exclude, departmentId, csrfToken,
  roleId, qualifications, fixedSlots, selectMatches }: {
  roleId: string;
  qualifications: VolunteerQualification[];
  fixedSlots?: Readonly<Record<string, number>>;
  selectMatches: (personId: string, matches: ReturnType<typeof rotationMatches>) => void;
  departmentId: string; csrfToken: string;
  onOpenSlot: (event: ServiceEvent, index: number) => void;
  exclude: (ids: string[]) => void;
  labels: ReadonlyMap<string, string>;
  people: Contact[]; targets: ServiceEvent[]; schedule: ServiceEvent[]; selected: string; choose: (id: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(10);
  const [title, hint, confirmed, requestedLabel, assigned, conflicts, more] = {
    en: ["Compare workloads", "Visible duties in the selected months. Preview to check absences and qualifications.", "Confirmed", "Requested", "Already on team", "Overlapping events", "Show more"],
    de: ["Auslastung vergleichen", "Sichtbare Dienste in den gewählten Monaten. Vorschau prüft Abwesenheiten und Qualifikationen.", "Bestätigt", "Angefragt", "Bereits im Team", "Überschneidungen", "Mehr anzeigen"],
    fr: ["Comparer les charges", "Services visibles des mois sélectionnés. Vérifiez les absences et qualifications dans l’aperçu.", "Confirmés", "Demandés", "Déjà dans l’équipe", "Conflits horaires", "Voir plus"],
    it: ["Confronta i carichi", "Servizi visibili nei mesi selezionati. Verifica assenze e qualifiche in anteprima.", "Confermati", "Richiesti", "Già in squadra", "Sovrapposizioni", "Mostra altri"],
  }[getActiveLanguage()];
  const counts = useMemo(() => expanded ? rotationWorkloads(schedule, targets) : undefined, [expanded, schedule, targets]);
  const [order, setOrder] = useState("duties");
  const [sortLabel, defaultLabel, hoursLabel, peakLabel, incompleteLabel] = {
    en: ["Sort volunteers", "Fewest conflicts, then duties", "Fewest scheduled hours", "Lowest weekly peak", "Untimed events"],
    de: ["Freiwillige sortieren", "Wenigste Konflikte, dann Dienste", "Wenigste Stunden", "Geringste Wochenhöchstzeit", "Termine ohne Zeitangabe"],
    fr: ["Trier les bénévoles", "Moins de conflits puis de services", "Moins d’heures prévues", "Plus faible maximum hebdomadaire", "Événements sans horaire"],
    it: ["Ordina volontari", "Meno conflitti, poi meno servizi", "Meno ore programmate", "Minore carico settimanale massimo", "Eventi senza orario"]
  }[getActiveLanguage()];
  const rows = counts ? people.map(person => {
    const workload = counts.get(person.id);
    const time = order !== "duties" && workload ? scheduledDutyTime([...workload.services.values()]) : undefined;
    const minutes = (order === "peak" ? time?.peakMinutes : time?.minutes) ?? 0;
    return { person, workload, minutes, untimed: time?.unknown.size ?? 0,
      total: (workload?.confirmed ?? 0) + (workload?.requested ?? 0) };
  }).sort((a, b) => Number(Boolean(a.untimed)) - Number(Boolean(b.untimed)) || a.minutes - b.minutes ||
    (a.workload?.conflicts.size ?? 0) - (b.workload?.conflicts.size ?? 0) || a.total - b.total) : [];
  const [matching, selectLabel, checkFirst] = {
    en: ["Qualified slots", "Select for preview", "Check absences before selecting these slots."],
    de: ["Passende Dienste", "Für Vorschau auswählen", "Vor der Auswahl Abwesenheiten prüfen."],
    fr: ["Postes compatibles", "Sélectionner pour aperçu", "Vérifiez les absences avant la sélection."],
    it: ["Ruoli compatibili", "Seleziona per anteprima", "Verifica le assenze prima della selezione."],
  }[getActiveLanguage()];
  const visible = rows.slice(0, limit);
  const ids = visible.map(row => row.person.id);
  const scope = JSON.stringify([departmentId, [...ids].sort(), targets.map(item => [item.id, item.eventDate, item.isAllDay, item.startTime, item.endTime])]);
  const [check, away, partial, failure, omit] = {
    en: ["Check absences", "Absent", "Some people or times could not be checked.", "Absence check failed. Try again.", "Exclude affected services"],
    de: ["Abwesenheiten prüfen", "Abwesend", "Einige Personen oder Zeiten konnten nicht geprüft werden.", "Prüfung fehlgeschlagen. Bitte erneut versuchen.", "Betroffene Termine ausschließen"],
    fr: ["Vérifier les absences", "Absent", "Certaines personnes ou heures n’ont pas pu être vérifiées.", "Échec de la vérification. Réessayez.", "Exclure les services concernés"],
    it: ["Controlla assenze", "Assente", "Alcune persone o orari non sono stati verificati.", "Verifica non riuscita. Riprova.", "Escludi i servizi interessati"],
  }[getActiveLanguage()];
  const [review, setReview] = useState<{ scope: string; result: "busy" | "failed" | Awaited<ReturnType<typeof rotationAbsences>> }>();
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    setReview(undefined);
    return () => { pending.current?.abort(); pending.current = null; };
  }, [scope]);
  const current = review?.scope === scope ? review.result : undefined;
  const [rankCoverage, setRankCoverage] = useState(false);
  const verified = typeof current === "object" && !current.incomplete;
  const [rankLabel, capacityLabel] = {
    en: ["Rank checked volunteers by most compatible services", "Compatible services"],
    de: ["Geprüfte Freiwillige nach Anzahl möglicher Einsätze sortieren", "Mögliche Einsätze"],
    fr: ["Classer les bénévoles vérifiés par nombre de services compatibles", "Services compatibles"],
    it: ["Ordina i volontari verificati per numero di servizi compatibili", "Servizi compatibili"],
  }[getActiveLanguage()];
  // Rank only the checked page so changing the order cannot change the absence request.
  const plans = expanded ? targets.map(event => rotationSlots(event, roleId.toLowerCase(), fixedSlots)) : [];
  const candidates = (expanded ? visible : []).map(row => {
    const affected = typeof current === "object" ? current.absent.get(row.person.id) : undefined;
    const matches = rotationMatches(plans, row.person.id, qualifications,
      id => Boolean(affected?.has(id) || row.workload?.conflicts.has(id)));
    const capacity = verified && rankCoverage ? rotationSelection(matches).selected.size : 0;
    return { ...row, affected, matches, capacity };
  });
  if (verified && rankCoverage) candidates.sort((a, b) => b.capacity - a.capacity);
  const [byDate, setByDate] = useState(false);
  const [dateLabel, dateAdvice, replaceLabel] = {
    en: ["Checked volunteers by service", "Each service is assessed separately. Choose a person to prepare a preview for that service only.", "Replaces a decline"],
    de: ["Geprüfte Freiwillige pro Anlass", "Jeder Anlass wird einzeln geprüft. Wähle eine Person für die Vorschau nur dieses Anlasses.", "Ersetzt eine Absage"],
    fr: ["Bénévoles vérifiés par événement", "Chaque événement est évalué séparément. Choisissez une personne pour préparer l’aperçu de ce seul événement.", "Remplace un refus"],
    it: ["Volontari verificati per evento", "Ogni evento viene valutato separatamente. Scegli una persona per preparare l’anteprima solo per questo evento.", "Sostituisce un rifiuto"],
  }[getActiveLanguage()];
  const optionsByDate = new Map((verified && byDate ? plans : []).map(plan => [plan.event.id, { ...plan, options: [] as {
    person: typeof people[number]; match: ReturnType<typeof rotationMatches>[number];
  }[] }]));
  if (verified && byDate) for (const { person, matches } of candidates) {
    for (const match of matches) optionsByDate.get(match.event.id)?.options.push({ person, match });
  }
  function noOptions(plan: ReturnType<typeof rotationSlots>) {
    const [missing, locked, occupied, requirements, already] = {
      en: ["No matching role", "Read-only positions", "All editable positions occupied", "Qualifications not verified", "Already in this role"],
      de: ["Kein passender Dienst", "Schreibgeschützte Positionen", "Alle bearbeitbaren Positionen besetzt", "Qualifikationen nicht bestätigt", "Bereits für diesen Dienst eingeteilt"],
      fr: ["Aucun rôle correspondant", "Postes en lecture seule", "Tous les postes modifiables sont occupés", "Qualifications non vérifiées", "Déjà affecté à ce rôle"],
      it: ["Nessun ruolo corrispondente", "Posti in sola lettura", "Tutti i posti modificabili sono occupati", "Qualifiche non verificate", "Già in questo ruolo"],
    }[getActiveLanguage()];
    if (!plan.hasRole) return missing;
    if (!plan.canEdit) return locked;
    if (!plan.slots.length) return occupied;
    const counts = new Map<string, number>();
    for (const { person, affected, workload } of candidates) {
      const reason = affected?.has(plan.event.id) ? away : workload?.conflicts.has(plan.event.id) ? conflicts
        : plan.assigned.has(person.id.toLowerCase()) ? already : requirements;
      counts.set(reason, (counts.get(reason) ?? 0) + 1);
    }
    return [...counts].map(([reason, count]) => reason + " (" + count + ")").join(" · ");
  }
  async function checkAbsences() {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setReview({ scope, result: "busy" });
    const timeout = window.setTimeout(() => controller.abort(), 30000);
    try {
      const result = await rotationAbsences(targets, ids, departmentId, csrfToken, controller.signal);
      if (pending.current === controller) setReview({ scope, result });
    } catch {
      if (pending.current === controller) setReview({ scope, result: "failed" });
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) pending.current = null;
    }
  }
  return <details className="rotation-comparison" onToggle={event => { if (event.target === event.currentTarget) setExpanded(event.currentTarget.open); }}>
    <summary>{title} ({people.length})</summary>
    {expanded && <>
      <p>{hint}</p>
      <label>{sortLabel}
        <select className="rotation-sort" value={order} onChange={event => setOrder(event.target.value)}>
          <option value="duties">{defaultLabel}</option>
          <option value="hours">{hoursLabel}</option>
          <option value="peak">{peakLabel}</option>
        </select>
      </label>
      <button className="button button-secondary rotation-check" type="button" disabled={!ids.length || current === "busy"}
        onClick={() => void checkAbsences()}>{check} ({ids.length}){current === "busy" && "…"}</button>
      {current === "failed" && <p role="alert">{failure}</p>}
      {typeof current === "object" && current.incomplete && <p role="status">{partial}</p>}
      {verified && <label><input type="checkbox" className="rotation-rank-coverage" checked={rankCoverage}
        onChange={event => setRankCoverage(event.currentTarget.checked)} /> {rankLabel}</label>}
      {verified && <details className="rotation-by-date" open={byDate}
        onToggle={event => { if (event.target === event.currentTarget) setByDate(event.currentTarget.open); }}>
        <summary>{dateLabel} ({ids.length})</summary>
        {byDate && <>
          <p>{dateAdvice}</p>
          {[...optionsByDate.values()].sort((a, b) => a.options.length - b.options.length).map(plan => {
            const { event, options } = plan;
            return <details key={event.id} className="rotation-date-options">
              <summary><span data-no-translate>{eventDetails({ ...event, allDay: event.isAllDay })} · {event.title}</span> ({options.length})
                {!options.length && <small> · {noOptions(plan)}</small>}</summary>
              {options.map(({ person, match }) => <button key={person.id} type="button" className="button button-secondary"
                onClick={() => selectMatches(person.id, [match])}>
                {selectLabel} · <bdi data-no-translate>{labels.get(person.id) ?? personName(person)} · {match.name} #{match.index + 1}</bdi>
                {match.declined && " · " + replaceLabel}
              </button>)}
            </details>;
          })}
        </>}
      </details>}
      <ul>{candidates.map(({ person, workload, minutes, untimed, affected, matches, capacity }) => {
        return <li key={person.id}>
        <button type="button" className="button button-secondary" aria-pressed={person.id === selected}
          onClick={() => choose(person.id)}><bdi data-no-translate>{labels.get(person.id) ?? personName(person)}</bdi></button>
        {verified && rankCoverage && <small className="rotation-capacity"> · {capacityLabel} {capacity} / {targets.length}</small>}
        {order !== "duties" && <small className="rotation-hours">
          {untimed && !minutes ? "—" : Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0") + " h"}
          {untimed > 0 && " · " + incompleteLabel + " (" + untimed + ")"}
        </small>}
        <small> {confirmed} {workload?.confirmed ?? 0} · {requestedLabel} {workload?.requested ?? 0} · {assigned} {workload?.assigned.size ?? 0}</small>
        {affected ? <details className="rotation-absence">
          <summary>{away} ({affected.size})</summary>
          {targets.filter(item => affected.has(item.id)).map(item => <div key={item.id} data-no-translate>
            {eventDetails({ ...item, allDay: item.isAllDay })} · {item.title}
          </div>)}
          {person.id === selected && affected.size < targets.length &&
            <button type="button" className="button button-secondary" onClick={() => exclude([...affected])}>{omit}</button>}
        </details> : typeof current === "object" && !current.incomplete && <small> · {away} (0)</small>}
        {!!workload?.conflicts.size && <details className="rotation-conflicts"><summary>{conflicts} ({workload.conflicts.size})</summary>
          {targets.filter(item => workload.conflicts.has(item.id)).map(item =>
            <div key={item.id}>
              <strong data-no-translate>{eventDetails({ ...item, allDay: item.isAllDay })} · {item.title}</strong>
              {workload.conflicts.get(item.id)?.map(({ event, slot }) => <div key={event.id + ":" + slot.roleNumber}>
                <button type="button" className="staffing-person-link" data-no-translate
                  onClick={() => onOpenSlot(event, slot.roleNumber - 1)}>
                  {[eventDetails({ ...event, allDay: event.isAllDay }), event.title, slot.category, slot.role + " #" + slot.roleNumber].filter(Boolean).join(" · ")}
                </button>
              </div>)}
            </div>)}
          {person.id === selected && workload.conflicts.size < targets.length &&
            <button type="button" className="button button-secondary rotation-exclude"
              onClick={() => exclude([...workload.conflicts.keys()])}>
              {({ en: "Exclude dates with overlaps", de: "Termine mit Überschneidungen ausschließen",
                fr: "Exclure les dates en conflit", it: "Escludi date con sovrapposizioni" })[getActiveLanguage()]} ({workload.conflicts.size})
            </button>}
        </details>}
        {workload && <ExistingDuties services={[...workload.services.values()]} personId={person.id} onOpenSlot={onOpenSlot} />}
        <RotationPicker key={JSON.stringify([roleId, ...matches.map(({ event, index }) =>
          [event.id, index, event.eventDate, event.startTime, event.endTime, event.isAllDay])])}
          existing={workload ? [...workload.services.values()] : []}
          matches={matches} verified={verified} matching={matching} checkFirst={checkFirst} selectLabel={selectLabel}
          select={items => selectMatches(person.id, items)} />
      </li>; })}</ul>
      {limit < rows.length && <button type="button" className="button button-quiet" onClick={() => setLimit(limit + 10)}>{more}</button>}
    </>}
  </details>;
}

function StaffingRotation({ dates, choose }: {
  dates: { id: string; eventDate: string }[];
  choose: (ids: string[]) => void;
}) {
  const [from, setFrom] = useState("");
  const [until, setUntil] = useState("");
  const [interval, setInterval] = useState(1);
  const [weekday, setWeekday] = useState("");
  const language = getActiveLanguage();
  const [title, first, last, day, any, weeks, keep, invalid] = {
    en: ["Narrow selected dates", "Start of first week", "Through", "Weekday", "Any day", "Repeat every (weeks)", "Keep matching dates", "End date precedes start date."],
    de: ["Auswahl eingrenzen", "Beginn der ersten Woche", "Bis", "Wochentag", "Alle Tage", "Abstand (Wochen)", "Passende Termine behalten", "Enddatum liegt vor dem Startdatum."],
    fr: ["Affiner la sélection", "Début de la première semaine", "Jusqu’au", "Jour", "Tous les jours", "Intervalle (semaines)", "Garder les dates correspondantes", "La fin précède le début."],
    it: ["Restringi la selezione", "Inizio della prima settimana", "Fino al", "Giorno", "Tutti i giorni", "Intervallo (settimane)", "Mantieni le date corrispondenti", "La fine precede l’inizio."],
  }[language];
  const start = from || dates[0]?.eventDate || "";
  const reversed = Boolean(until && until < start);
  const anchor = Date.parse(start);
  const matches = dates.filter(({ eventDate }) => {
    if (eventDate < start || (until && eventDate > until)) return false;
    const date = new Date(eventDate);
    return (!weekday || date.getUTCDay() === Number(weekday))
      && Math.floor((date.getTime() - anchor) / 604800000) % interval === 0;
  });
  const names = new Intl.DateTimeFormat(language, { weekday: "long", timeZone: "UTC" });
  return <details className="staffing-rotation">
    <summary>{title} ({matches.length}/{dates.length})</summary>
    <div className="form-row">
      <label>{first}<input type="date" value={start} onChange={e => setFrom(e.target.value)} /></label>
      <label>{last}<input type="date" value={until} onChange={e => setUntil(e.target.value)} /></label>
      <label>{day}<select value={weekday} onChange={e => setWeekday(e.target.value)}>
        <option value="">{any}</option>
        {[1, 2, 3, 4, 5, 6, 0].map(n => <option key={n} value={n}>{names.format(Date.UTC(2024, 0, 7 + n))}</option>)}
      </select></label>
      <label>{weeks}<select value={interval} onChange={e => setInterval(Number(e.target.value))}>
        {[1, 2, 3, 4, 5, 6, 7, 8].map(n => <option key={n} value={n}>{n}</option>)}
      </select></label>
    </div>
    {reversed && <p role="alert">{invalid}</p>}
    <button type="button" className="button button-secondary" disabled={!matches.length || matches.length === dates.length}
      onClick={() => { setFrom(start); choose(matches.map(item => item.id)); }}>{keep} ({matches.length})</button>
  </details>;
}

export function MultiEventStaffing({ openProfile, qualifications = [], schedule, onOpenSlot, coverageRoleId, fixedSlots, eventIds, markedEvents, roles, contacts, groups, departmentId, csrfToken, t, onApplied }: {
  qualifications?: VolunteerQualification[];
  schedule: ServiceEvent[];
  onOpenSlot: (event: ServiceEvent, index: number) => void;
  coverageRoleId?: string;
  fixedSlots?: Record<string, number>;
  eventIds: readonly string[];
  openProfile?: (id: string) => void;
  markedEvents: ServiceEvent[];
  roles: readonly ServiceStaffingRole[];
  contacts: readonly Contact[];
  groups: readonly StaffingCandidateGroup[];
  departmentId: string;
  csrfToken: string;
  t: (message: string) => string;
  onApplied: (result: Applied, keepSelection: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [staffingRoleId, setStaffingRoleId] = useState(coverageRoleId ?? "");
  const [contactId, setContactId] = useState("");
  const [contactSearch, setContactSearch] = useState("");
  const [occupied, setOccupied] = useState<OccupiedMode>(coverageRoleId ? "cover" : "skip");
  const [confirm, setConfirm] = useState(false);
  const [receipt, setReceipt] = useState<Pick<PreviewRow, "eventId" | "eventDate" | "status" | "reasons">[]>([]);
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [keepSelection, setKeepSelection] = useState(true);
  const [manualSlots, setSlots] = useState<Record<string, number>>({});
  const slots = fixedSlots ?? manualSlots;
  const [issueFilter, setIssueFilter] = useState("");
  const [savedReview, setReview] = useState<{ key: string; roster: Map<string, string>; result: Preview; changed?: Set<string> }>();
  const [busy, setBusy] = useState<"preview" | "apply">();
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);

  useEffect(() => () => pending.current?.abort(), []);

  const availablePeople = useMemo(() => contacts.filter(person => !person.archivedAt)
    .sort((a, b) => personName(a).localeCompare(personName(b)) || a.id.localeCompare(b.id)), [contacts]);
  const labels = useMemo(() => duplicateVolunteerLabels(availablePeople), [availablePeople]);
  const directory = useMemo(() => staffingDirectory(contacts), [contacts]);
  const dates = useMemo(() => [...markedEvents].sort((a,b) => a.eventDate.localeCompare(b.eventDate)
    || a.startTime.localeCompare(b.startTime) || a.title.localeCompare(b.title)), [markedEvents]);
  const rolesByEvent = new Map(dates.map(event => [event.id, new Set((event.positions ?? [])
    .filter(position => position.name.trim() && position.staffingRoleId)
    .map(position => position.staffingRoleId!.toLowerCase()))]));
  const hasRole = (id: string, role: string) => rolesByEvent.get(id)?.has(role.toLowerCase());
  const roleOptions = roles.filter(role => !role.archivedAt);
  const groupsRequired = restrictedStaffingRoleIds([{ staffingRoleId }], roleOptions);
  const groupCandidates = useStaffingRoleCandidates(departmentId, groupsRequired);
  const filteredPeople = availablePeople.filter(person => groupCandidates.allowed(person.id) && (person.id === contactId || (labels.get(person.id) ?? personName(person)).toLocaleLowerCase()
    .includes(contactSearch.toLocaleLowerCase().trim())));
  const [exclude, restore, excludedLabel] = exclusionLabels[getActiveLanguage()];
  const [excluded, setExcluded] = useState<(PreviewRow & { deferredRole?: string })[]>([]);
  const loadedIds = eventIds.filter(id => rolesByEvent.has(id));
  const included = loadedIds.filter(id => !excluded.some(row => row.eventId === id));
  const [selectedOnly, setSelectedOnly] = useState(false);
  const selectedIds = new Set(included);
  const [batchSource, setBatchSource] = useState<string[]>([]);
  const batchIds = batchSource.length ? batchSource : dates.filter(item => selectedIds.has(item.id)).map(item => item.id);
  const [batchTitle, restoreBatch] = {
    en: ["Review checked dates in batches", "Restore original selection"],
    de: ["Markierte Termine in Gruppen prüfen", "Ursprüngliche Auswahl wiederherstellen"],
    fr: ["Vérifier les dates cochées par lots", "Rétablir la sélection initiale"],
    it: ["Verifica le date selezionate in gruppi", "Ripristina la selezione iniziale"],
  }[getActiveLanguage()];
  const comparisonDates = useMemo(() => {
    const excludedIds = new Set(excluded.map(row => row.eventId));
    return dates.filter(item => !excludedIds.has(item.id) && eventIds.includes(item.id) && !item.cancelledAt && !item.importedFrom);
  }, [dates, excluded, eventIds]);
  const shortcutDates = selectedOnly ? dates.filter(item => selectedIds.has(item.id)) : dates;
  const [qualifiedOnly, setQualifiedOnly] = useState(false);
  const unverified = new Map<string, Map<number, string[]>>();
  if (open && contactId && staffingRoleId) for (const event of dates) {
    event.positions?.forEach((slot, index) => {
      if (!slot.qualificationIds?.length || editableRole(event, index) !== staffingRoleId.toLowerCase()
        || (fixedSlots && fixedSlots[event.id] !== index)) return;
      const missing = slot.qualificationIds.filter(id => !hasQualifications(contactId, [id], qualifications, event.eventDate));
      if (!missing.length) return;
      const bySlot = unverified.get(event.id) ?? new Map<number, string[]>();
      bySlot.set(index, missing.map(id => qualifications.find(q => q.id === id)?.name).filter((name): name is string => Boolean(name)));
      unverified.set(event.id, bySlot);
    });
  }
  const qualificationWarning = ({ en: "Qualification unconfirmed", de: "Qualifikation unbestätigt", fr: "Qualification non confirmée", it: "Qualifica non confermata" })[getActiveLanguage()];
  function matchingSlots(declined: boolean) {
    if (!open || !staffingRoleId) return [];
    return shortcutDates.flatMap(event => {
      const positions = event.positions ?? [];
      const role = staffingRoleId.toLowerCase();
      if (contactId && positions.some(slot => slot.staffingRoleId?.toLowerCase() === role
        && slot.contactId?.toLowerCase() === contactId.toLowerCase())) return [];
      const index = positions.findIndex((slot, i) => (!fixedSlots || fixedSlots[event.id] === i)
        && !(qualifiedOnly && unverified.get(event.id)?.has(i))
        && editableRole(event, i) === role && (declined
          ? Boolean(slot.contactId && slot.responseStatus === "declined")
          : !slot.contactId && !slot.assigneeName && !slot.responseStatus));
      return index < 0 ? [] : [[event.id, index] as const];
    });
  }
  function selectSlots(matches: readonly (readonly [string, number])[], declined: boolean) {
    chooseDates(matches.map(([id]) => id));
    setOccupied(declined ? "cover" : "skip");
    if (!fixedSlots) setSlots(Object.fromEntries(matches));
  }
  const vacantSlots = matchingSlots(false);
  const declinedSlots = matchingSlots(true);
  const input = { eventIds: included, staffingRoleId, contactId, occupied, confirm,
    slotChoices: Object.entries(slots).filter(([id]) => included.includes(id)).map(([eventId, positionIndex]) => ({ eventId, positionIndex })) };
  const key = JSON.stringify(input);
  const canReview = included.length > 0 && eventIds.length >= 2 && included.length <= maxEvents && roleOptions.some(role => role.id === staffingRoleId)
    && availablePeople.some(contact => contact.id === contactId) && groupCandidates.allowed(contactId);
  // Scope the preview to the reviewed events, even if a refresh arrives during the request.
  const rosterStamp = (event: ServiceEvent) => JSON.stringify([
    departmentId, event.rosterRevision, event.eventDate, event.startTime, event.endTime,
    event.isAllDay, event.title, event.location, event.room, event.cancelledAt, event.importedFrom, event.positions,
  ]);
  const currentEvents = new Map(dates.map(event => [event.id, event]));
  const changedDates = [...(savedReview?.roster ?? [])].filter(([id, stamp]) => {
    const event = currentEvents.get(id);
    return !event || rosterStamp(event) !== stamp;
  });
  const rosterChanged = changedDates.length > 0;
  const review = rosterChanged ? undefined : savedReview;
  const previewRows = review?.result.rows.filter(row => included.includes(row.eventId)) ?? [];
  const conflicts = new Map<string, ReturnType<typeof conflictingVolunteerSlots>>();
  if (review?.key === key) for (const row of previewRows) {
    if (!row.reasons?.includes("overlap")) continue;
    const target = markedEvents.find(item => item.id === row.eventId);
    if (target) conflicts.set(row.eventId, conflictingVolunteerSlots(target, schedule, contactId));
  }
  function existingAssignment(row: PreviewRow) {
    if (review?.key !== key || row.status !== "already-assigned" || row.positionIndex === undefined) return null;
    const service = markedEvents.find(item => item.id === row.eventId);
    if (!service) return null;
    const selected = slots[row.eventId];
    const existing = row.positionIndex;
    const [currentLabel, skippedLabel] = {
      en: ["Existing assignment", "Selected position left unchanged"],
      de: ["Bestehende Einteilung", "Ausgewählter Platz bleibt unverändert"],
      fr: ["Affectation existante", "Poste sélectionné inchangé"],
      it: ["Incarico esistente", "Posizione selezionata invariata"],
    }[getActiveLanguage()];
    function slotLink(index: number, label: string) {
      const position = row.positions?.find(item => item.positionIndex === index);
      if (!position || !service?.positions?.[index]) return null;
      return <div><button type="button" className="staffing-person-link" disabled={Boolean(busy)}
        onClick={() => onOpenSlot(service, index)}>
        {label} · <span data-no-translate>{position.name} #{index + 1}</span>
        {position.occupied && <small>{assignmentLabel(position)}</small>}
      </button></div>;
    }
    return <>
      {slotLink(existing, currentLabel)}
      {selected !== undefined && selected !== existing && slotLink(selected, skippedLabel)}
    </>;
  }
  const [replacementTitle, excludeReplacements, previousAssignee, proposedAssignee] = {
    en: ["Assignments to replace", "Exclude replacements", "Current assignment", "Proposed volunteer"],
    de: ["Zu ersetzende Dienste", "Ersetzungen ausschließen", "Aktuelle Besetzung", "Vorgeschlagene Person"],
    fr: ["Affectations à remplacer", "Exclure les remplacements", "Affectation actuelle", "Bénévole proposé"],
    it: ["Incarichi da sostituire", "Escludi sostituzioni", "Incarico attuale", "Volontario proposto"],
  }[getActiveLanguage()];
  const candidate = availablePeople.find(person => person.id === contactId);
  const proposed = candidate && canReview ? (labels.get(candidate.id) ?? personName(candidate)) : "";
  const replacements = previewRows.flatMap(row => {
    const slot = row.positions?.find(item => item.positionIndex === row.positionIndex);
    return row.status === "ready" && slot?.occupied ? [{ row, slot }] : [];
  });
  const needsReview = previewRows.filter(row => row.status !== "ready" || row.pendingSwaps);
  const firstVacancies = previewRows.flatMap(row => {
    if (row.status !== "choose-slot" || slots[row.eventId] !== undefined) return [];
    const vacancy = row.positions?.find(position => position.occupied === false);
    return vacancy ? [[row.eventId, vacancy.positionIndex] as const] : [];
  });
  const vacancyLabel = {
    en: "Choose first vacant slot on each unresolved date",
    de: "Je offenem Termin den ersten freien Platz wählen",
    fr: "Choisir la première place libre pour chaque date en attente",
    it: "Scegli il primo posto libero per ogni data in sospeso",
  }[getActiveLanguage()];
  const swapDates = previewRows.filter(row => row.pendingSwaps);
  const [skipExceptions, skipSwaps] = {
    en: ["Exclude exceptions and pending swaps", "Exclude dates with pending swaps"],
    de: ["Ausnahmen und offene Tauschanfragen ausschließen", "Termine mit offenen Tauschanfragen ausschließen"],
    fr: ["Exclure les exceptions et les échanges en attente", "Exclure les dates avec échanges en attente"],
    it: ["Escludi eccezioni e scambi in sospeso", "Escludi date con scambi in sospeso"],
  }[getActiveLanguage()];
  function deferred(row: PreviewRow) {
    return !coverageRoleId && review?.key === key && (row.status === "ineligible" || row.status === "choose-slot" || row.status === "occupied" || row.pendingSwaps)
      ? { ...row, deferredRole: staffingRoleId } : row;
  }
  function retryable(id: string) {
    const event = currentEvents.get(id);
    return event && loadedIds.includes(id) && event.positions?.some((_, index) =>
      editableRole(event, index) === staffingRoleId.toLowerCase());
  }
  const skippedDates = skippedIds.filter(retryable);
  const deferredDates = excluded.filter(row => {
    return row.deferredRole === staffingRoleId && retryable(row.eventId);
  });
  function retryDates(ids: string[]) {
    chooseDates(ids, batchSource, true);
    setSelectedOnly(true);
    setSlots({});
    setContactId("");
    setContactSearch("");
    setConfirm(false);
    setOccupied("skip");
    setIssueFilter("");
  }
  function excludeReviewed(rows: PreviewRow[]) {
    if (busy || review?.key !== key || rows.length >= included.length) return;
    setExcluded(current => [...current, ...rows.map(deferred)]);
    setIssueFilter("");
    setReview(undefined);
    setError("");
  }
  const reasons = (Object.keys(reasonKey) as Array<keyof typeof reasonKey>).map(reason => ({
    reason, rows: needsReview.filter(row => row.reasons?.includes(reason)),
  })).filter(group => group.rows.length);
  const selectedReason = reasons.find(group => group.reason === issueFilter);
  const readyRows = previewRows.filter(row => row.status === "ready" && !row.pendingSwaps);
  const readyOnly = issueFilter === "ready" && readyRows.length > 0 && needsReview.length > 0;
  const filteredReview = Boolean(issueFilter && needsReview.length);
  const displayedRows = readyOnly ? readyRows : selectedReason?.rows ?? (filteredReview ? needsReview : previewRows);
  const [exportLabel, detailsLabel, reasonsLabel] = {
    en: ["Export visible preview", "Date, time and place", "Reasons"],
    de: ["Sichtbare Vorschau exportieren", "Datum, Zeit und Ort", "Gründe"],
    fr: ["Exporter l’aperçu visible", "Date, heure et lieu", "Motifs"],
    it: ["Esporta anteprima visibile", "Data, ora e luogo", "Motivi"],
  }[getActiveLanguage()];
  const [printLabel, blockedLabel] = {
    en: ["Print staffing preview", "Allow pop-ups to print the preview."],
    de: ["Dienstvorschau drucken", "Zum Drucken bitte Pop-ups erlauben."],
    fr: ["Imprimer l’aperçu des services", "Autorisez les fenêtres contextuelles pour imprimer."],
    it: ["Stampa anteprima dei turni", "Consenti le finestre a comparsa per stampare."],
  }[getActiveLanguage()];
  function exportPreview(print = false) {
    if (!canReview || busy || review?.key !== key || !displayedRows.length) return;
    const rows = [
      [translate("events.gathering"), detailsLabel, translate("events.multiStaffRole"), translate("events.multiStaffPosition"),
        previousAssignee, proposedAssignee, translate("events.multiStaffResult"), reasonsLabel, swapWarnings[getActiveLanguage()]],
      ...displayedRows.map(row => {
        const selected = row.positions?.find(position => position.positionIndex === row.positionIndex);
        const reasons = (row.reasons ?? []).map(reason => reasonKey[reason as keyof typeof reasonKey])
          .filter(Boolean).map(label => translate(label)).join(" · ");
        return [row.title ?? translate("events.multiStaffUnavailable"), eventDetails(row),
          roleOptions.find(role => role.id === staffingRoleId)?.name ?? "",
          selected ? selected.name + " #" + (selected.positionIndex + 1) : "",
          selected?.occupied ? assignmentLabel(selected) : "", row.status === "ready" ? proposed : "",
          translate(statusKey[row.status]), reasons, row.pendingSwaps ?? 0];
      }),
    ];
    if (print) return printRows(rows, printLabel, displayedRows.length + " / " + previewRows.length);
    downloadRows(rows, readyOnly ? "staffing-ready.csv" : filteredReview ? "staffing-exceptions.csv" : "staffing-preview.csv");
  }
  function printRows(rows: (string | number)[][], title: string, context: string) {
    const table = document.createElement("table");
    const body = table.createTBody();
    rows.forEach((values, index) => {
      const row = (index ? body : table.createTHead()).insertRow();
      for (const value of values) {
        const cell = document.createElement(index ? "td" : "th");
        cell.textContent = String(value ?? "");
        row.append(cell);
      }
    });
    if (!printAgendaView(table, title, context)) window.alert(blockedLabel);
  }
  const resultRows = receipt.flatMap(({eventId, eventDate, status, reasons}) => {
    const event = currentEvents.get(eventId);
    if (!event || event.eventDate !== eventDate || !retryable(eventId)) return [];
    const saved = status === "ready";
    const label = (saved ? {en:"Saved",de:"Gespeichert",fr:"Enregistré",it:"Salvato"}
      : {en:"Skipped",de:"Übersprungen",fr:"Ignoré",it:"Saltato"})[getActiveLanguage()];
    const detail = reasons?.filter(reason => Object.hasOwn(reasonKey, reason))
      .map(reason => translate(reasonKey[reason as keyof typeof reasonKey])).join(" · ");
    return [{eventId, saved, label, title:event.title, date:eventDetails({...event, allDay:event.isAllDay}),
      reason:saved ? "" : detail || translate(statusKey[status])}];
  });
  const receiptTitle = {en:"Last assignment by date", de:"Letzte Einteilung nach Datum", fr:"Dernière affectation par date", it:"Ultima assegnazione per data"}[getActiveLanguage()];
  const receiptRows = () => [
    [translate("events.gathering"), detailsLabel, translate("events.multiStaffRole"), translate("events.multiStaffResult"), reasonsLabel],
    ...resultRows.map(row => [row.title, row.date, roleOptions.find(role => role.id === staffingRoleId)?.name ?? "", row.label, row.reason]),
  ];
  function downloadRows(rows: (string | number)[][], filename: string) {
    const csv = "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.download = filename;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }
  const canApply = !filteredReview && canReview && review?.key === key && review.result.readyCount > 0;

  function chooseSlot(id: string, value: string) {
    setSlots(current => {
      const next = { ...current };
      if (value === "") delete next[id];
      else next[id] = Number(value);
      return next;
    });
  }

  function selectedSlotLink(event: ServiceEvent) {
    const index = slots[event.id];
    if (index === undefined || !staffingRoleId || !included.includes(event.id) ||
        editableRole(event, index) !== staffingRoleId.toLowerCase()) return null;
    const slot = event.positions?.[index];
    if (!slot) return null;
    const { assignee } = staffingAssignment(slot, directory);
    const status = assignmentLabel({ positionIndex: index, name: slot.name, occupied: Boolean(assignee),
      contactName: assignee, response: slot.responseStatus }) || {
        en: "Unfilled", de: "Unbesetzt", fr: "Non pourvu", it: "Vacante"
      }[getActiveLanguage()];
    const text = [slot.name, "#" + (index + 1), status].join(" · ");
    return <button type="button" className="staffing-person-link selected-staffing-slot" data-no-translate
      aria-label={[event.title, formatUserDate(event.eventDate), event.startTime, text].join(" · ")}
      onClick={() => onOpenSlot(event, index)}>{text}</button>;
  }

  function slotPicker(event: ServiceEvent) {
    if (fixedSlots || !staffingRoleId || !included.includes(event.id)) return null;
    const options = (event.positions ?? []).flatMap((slot, index) => {
      if (editableRole(event, index) !== staffingRoleId.toLowerCase()) return [];
      const { assignee } = staffingAssignment(slot, directory);
      const label = assignmentLabel({ positionIndex: index, name: slot.name, occupied: Boolean(assignee),
        contactName: assignee, response: slot.responseStatus });
      const disabled = Boolean(assignee && occupied !== "replace" && !(occupied === "cover" && slot.responseStatus === "declined"));
      return [<option key={index} value={index} disabled={disabled} data-no-translate>
        {slot.name} · #{index + 1}{label && " · " + label}{unverified.get(event.id)?.has(index) && " · " + qualificationWarning}
      </option>];
    });
    if (options.length < 2 && slots[event.id] === undefined) return null;
    return <select aria-label={[translate("events.multiStaffPosition"), event.title, formatUserDate(event.eventDate)].join(" · ")}
      value={slots[event.id] ?? ""} onChange={e => chooseSlot(event.id, e.currentTarget.value)}>
      <option value="">{translate("events.multiStaffChooseSlot")}</option>
      {options}
    </select>;
  }

  function clearReview() {
    setReview(undefined);
    setError("");
  }

  function chooseDates(ids: readonly string[], source: string[] = [], preserveExceptions = false) {
    setBatchSource(source);
    const chosen = new Set(ids);
    setExcluded(dates.filter(item => !chosen.has(item.id)).map(item => ({
      deferredRole: preserveExceptions ? excluded.find(row => row.eventId === item.id)?.deferredRole : undefined,
      eventId: item.id, title: item.title, eventDate: item.eventDate, startTime: item.startTime,
      endTime: item.endTime, allDay: item.isAllDay, location: item.location, status: "unavailable",
    })));
    clearReview();
  }

  async function request(kind: "preview" | "apply") {
    if (pending.current || !canReview || (kind === "apply" && !canApply)) return;
    const roster = new Map(dates.filter(event => included.includes(event.id)).map(event => [event.id, rosterStamp(event)]));
    const controller = new AbortController();
    pending.current = controller;
    setError("");
    setBusy(kind);
    try {
      const response = await fetch(endpoint + "/" + kind, {
        method: "POST", signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(kind === "preview" ? input : { ...input, expectedRevision: review?.result.revision }),
      });
      const result = await response.json() as (Preview | Applied) & { error?: string; preview?: Preview };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (kind === "apply" && response.status === 409) {
          const latest = result.preview;
          if (latest && Array.isArray(latest.rows) && review) {
            const previous = new Map(review.result.rows.map(row => [row.eventId, JSON.stringify(row)]));
            const changed = new Set(latest.rows.filter(row => previous.get(row.eventId) !== JSON.stringify(row)).map(row => row.eventId));
            setIssueFilter("");
            setReview({ key: "", roster, result: latest, changed });
            setError({
              en: "Nothing was applied. Check the updated results and preview again before applying.",
              de: "Nichts übernommen. Aktualisierte Ergebnisse prüfen und die Vorschau erneut öffnen.",
              fr: "Aucune modification appliquée. Vérifiez les résultats et relancez l’aperçu.",
              it: "Nessuna modifica applicata. Verifica i risultati e ripeti l’anteprima.",
            }[getActiveLanguage()]);
            return;
          }
          setReview(undefined);
        }
        throw new Error(result.error ?? translate("events.multiStaffFailed"));
      }
      if (kind === "preview" && "revision" in result) { setIssueFilter(""); setReview({ key, roster, result }); }
      else if (kind === "apply" && "applied" in result) {
        setReview(undefined);
        setSlots({});
        const skipped = previewRows.filter(row => row.status !== "ready");
        const matches = skipped.length === result.skipped &&
          previewRows.length === result.applied + result.skipped &&
          ((!result.appliedEventIds && !result.skippedEventIds) ||
            (result.appliedEventIds?.length === result.applied && result.skippedEventIds?.length === result.skipped &&
              previewRows.every(row => (row.status === "ready" ? result.appliedEventIds : result.skippedEventIds)?.includes(row.eventId))));
        const retain = keepSelection && !coverageRoleId && matches;
        setReceipt(retain ? previewRows.map(({eventId, eventDate, status, reasons}) => ({eventId, eventDate, status, reasons})) : []);
        const retry = retain
          ? skipped.filter(row => row.status === "ineligible" || row.status === "choose-slot" || row.status === "occupied")
            .map(row => row.eventId) : [];
        setSkippedIds(retry);
        if (keepSelection && (selectedOnly || deferredDates.length > 0 || retry.length) && !coverageRoleId) {
          // Keep the reviewed dates for another role, without reusing the previous volunteer.
          setContactId("");
          setContactSearch("");
        } else {
          setBatchSource([]);
          setExcluded([]);
          setSelectedOnly(false);
        }
        onApplied(result, keepSelection);
      } else throw new Error(translate("events.multiStaffFailed"));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate("events.multiStaffFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(undefined);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void request("preview");
  }

  return <details className="event-multi-staffing" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary className="button button-secondary">{coverageRoleId
      ? [coverLabels[getActiveLanguage()], roleOptions.find(role => role.id === coverageRoleId)?.name, eventIds.length].join(" · ")
      : translate("events.multiStaffOpen")}</summary>
    {open && <div className="event-multi-staffing-body">
      <form onSubmit={submit}>
        <p>{translate("events.multiStaffSelection").replace("{count}", String(eventIds.length))}</p>
        {loadedIds.length < eventIds.length && <p role="status">
          {({ en: "Events missing from the schedule are excluded", de: "Fehlende Termine im Dienstplan sind ausgeschlossen", fr: "Événements absents du planning exclus", it: "Eventi assenti dalla pianificazione esclusi" })[getActiveLanguage()]} ({eventIds.length - loadedIds.length})
        </p>}
        {included.length > maxEvents && <p role="status">{translate("events.multiStaffLimit").replace("{count}", String(maxEvents))}</p>}
        <fieldset disabled={Boolean(busy)} className="event-multi-staffing-fields">
          <label>{translate("events.multiStaffRole")}<select required disabled={Boolean(coverageRoleId)} value={staffingRoleId} onChange={event => {
            setStaffingRoleId(event.currentTarget.value); setReceipt([]); setSkippedIds([]); setContactId(""); setSlots({}); clearReview();
          }}>
            <option value="">{translate("events.multiStaffChooseRole")}</option>
            {roleOptions.map(role => <option value={role.id} key={role.id}>{role.name}{role.category ? " · " + role.category : ""} ({dates.filter(item => hasRole(item.id, role.id)).length}/{dates.length})</option>)}
          </select></label>
          {groupCandidates.incomplete && <p role="status">{translate(groupCandidates.loading ? "events.strictGroupsLoading" : "events.strictGroupsUnavailable")} {!groupCandidates.loading && <button type="button" onClick={groupCandidates.retry}>{translate("events.strictGroupsRetry")}</button>}</p>}
          <label>{translate("events.multiStaffFindPerson")}<input type="search" value={contactSearch} maxLength={120}
            onChange={event => setContactSearch(event.currentTarget.value)} /></label>
          <label>{translate("events.multiStaffVolunteer")}<select required value={contactId} onChange={event => {
            setContactId(event.currentTarget.value); clearReview();
          }}>
            <option value="">{translate("events.multiStaffChoosePerson")}</option>
            <ServiceVolunteerOptions labels={labels} contacts={filteredPeople} positions={[{ staffingRoleId }]} roles={roleOptions} groups={groups} t={t} />
          </select></label>
          {openProfile && candidate && groupCandidates.allowed(candidate.id) &&
            <button type="button" className="staffing-person-link rotation-profile" onClick={() => openProfile(candidate.id)}>
              {{en:"Open profile", de:"Profil öffnen", fr:"Ouvrir le profil", it:"Apri profilo"}[getActiveLanguage()]}
              {" · "}<bdi data-no-translate>{labels.get(candidate.id) ?? personName(candidate)}</bdi>
            </button>}
          {staffingRoleId && comparisonDates.length > 0 && !groupCandidates.incomplete && <RotationComparison labels={labels} departmentId={departmentId} csrfToken={csrfToken}
            roleId={staffingRoleId} qualifications={qualifications} fixedSlots={fixedSlots}
            selectMatches={(id, matches) => {
              setContactId(id);
              setSelectedOnly(true);
              selectSlots(matches.map(({ event, index }) => [event.id, index] as const), matches.some(match => match.declined));
            }}
            people={filteredPeople} schedule={schedule} targets={comparisonDates} selected={contactId} onOpenSlot={onOpenSlot}
            exclude={ids => { setSelectedOnly(true); chooseDates(included.filter(id => !ids.includes(id))); }}
            choose={id => { setContactId(id); clearReview(); }} />}
          <label>{translate("events.multiStaffOccupied")}<select value={occupied} onChange={event => {
            setOccupied(event.currentTarget.value as OccupiedMode);
            setReview(undefined);
          }}>
            <option value="skip">{translate("events.multiStaffSkip")}</option>
            <option value="cover">{coverLabels[getActiveLanguage()]}</option>
            {!coverageRoleId && <option value="replace">{translate("events.multiStaffReplace")}</option>}
          </select></label>
          <label>{translate("events.multiStaffOutcome")}<select value={confirm ? "confirmed" : "requested"} onChange={event => {
            setConfirm(event.currentTarget.value === "confirmed"); setReview(undefined);
          }}>
            <option value="requested">{translate("events.multiStaffRequest")}</option>
            <option value="confirmed">{translate("events.multiStaffConfirm")}</option>
          </select></label>
          {!coverageRoleId && <label className="qualification-manager-active"><input type="checkbox" checked={keepSelection}
            onChange={event => setKeepSelection(event.currentTarget.checked)} />{translate("events.multiStaffKeep")}</label>}
        </fieldset>
        {batchIds.length > maxEvents && <fieldset className="staffing-date-batches" disabled={Boolean(busy)}>
          <legend>{batchTitle} ({batchIds.length})</legend>
          {Array.from({ length: Math.ceil(batchIds.length / maxEvents) }, (_, index) => {
            const ids = batchIds.slice(index * maxEvents, (index + 1) * maxEvents);
            const first = dates.find(item => item.id === ids[0]);
            const last = dates.find(item => item.id === ids[ids.length - 1]);
            return <button key={index} type="button" className="button button-secondary"
              aria-pressed={ids.length === included.length && ids.every(id => selectedIds.has(id))}
              onClick={() => { setSelectedOnly(true); chooseDates(ids, batchIds); }}>
              {index + 1}. {first && formatUserDate(first.eventDate)} – {last && formatUserDate(last.eventDate)} ({ids.length})
            </button>;
          })}
          {batchSource.length > 0 && <button type="button" className="button button-quiet"
            onClick={() => chooseDates(batchSource)}>{restoreBatch}</button>}
        </fieldset>}
        <details className="event-staffing-dates">
          <summary>{translate("events.gathering")} ({included.length}/{eventIds.length})</summary>
          <fieldset disabled={Boolean(busy)}>
            <button type="button" className="button button-quiet" onClick={() => { setSelectedOnly(false); chooseDates(loadedIds); }}>{restore} ({loadedIds.length})</button>
            <button type="button" className="button button-quiet" disabled={!included.length || included.length === loadedIds.length}
              onClick={() => { setSelectedOnly(true); chooseDates(loadedIds.filter(id => !selectedIds.has(id))); }}>
              {({ en: "Invert date selection", de: "Terminauswahl umkehren", fr: "Inverser la sélection des dates", it: "Inverti selezione date" })[getActiveLanguage()]} ({loadedIds.length - included.length})
            </button>
            <label><input type="checkbox" data-selection-scope checked={selectedOnly} onChange={e => setSelectedOnly(e.currentTarget.checked)} />
              {({ en: "Limit role shortcuts to checked dates", de: "Dienstauswahl auf markierte Termine begrenzen",
                fr: "Limiter les raccourcis de rôle aux dates cochées", it: "Limita le scorciatoie dei ruoli alle date selezionate" })[getActiveLanguage()]}
            </label>
            <button type="button" className="button button-quiet" disabled={!staffingRoleId || !shortcutDates.length}
              onClick={() => chooseDates(shortcutDates.filter(item => !item.cancelledAt && !item.importedFrom && hasRole(item.id, staffingRoleId)).map(item => item.id))}>
              {({ en: "Only editable events with this role", de: "Nur bearbeitbare Termine mit diesem Dienst", fr: "Événements modifiables avec ce rôle", it: "Solo eventi modificabili con questo ruolo" })[getActiveLanguage()]}
            </button>
            {unverified.size > 0 && <label>
              <input type="checkbox" checked={qualifiedOnly} onChange={e => setQualifiedOnly(e.currentTarget.checked)} />
              {({ en: "Skip unconfirmed qualifications in both shortcuts below", de: "Bei beiden folgenden Aktionen nur erfüllte Anforderungen berücksichtigen", fr: "Ignorer les qualifications non confirmées pour les deux actions suivantes", it: "Ignora le qualifiche non confermate per le due azioni seguenti" })[getActiveLanguage()]}
            </label>}
            {staffingRoleId && <>
              <button type="button" className="button button-quiet" disabled={!vacantSlots.length}
                onClick={() => selectSlots(vacantSlots, false)}>
                {({ en: "First vacant slot per date", de: "Erste freie Position pro Termin", fr: "Premier poste vacant par date", it: "Primo posto libero per data" })[getActiveLanguage()]} ({vacantSlots.length})
              </button>
              <button type="button" className="button button-quiet" disabled={!declinedSlots.length}
                onClick={() => selectSlots(declinedSlots, true)}>
                {({ en: "First declined slot per date", de: "Erste abgelehnte Position pro Termin", fr: "Premier poste refusé par date", it: "Primo posto rifiutato per data" })[getActiveLanguage()]} ({declinedSlots.length})
              </button>
            </>}
            {dates.map(item => <Fragment key={item.id}><label>
              <input type="checkbox" data-staffing-date checked={included.includes(item.id)}
                onChange={e => chooseDates(e.target.checked ? [...included, item.id] : included.filter(id => id !== item.id))} />
              <span data-no-translate>{item.title} · {eventDetails({ ...item, allDay: item.isAllDay })}{included.includes(item.id) && slots[item.id] !== undefined && " · #" + (slots[item.id] + 1)}</span>
              {(item.cancelledAt || item.importedFrom) ? <small>{translate("events.multiStaffUnavailable")}</small>
                : staffingRoleId && !hasRole(item.id, staffingRoleId) && <small>{translate("events.multiStaffMissing")}</small>}
              {Array.from(unverified.get(item.id) ?? []).map(([index, names]) =>
                <small key={index} data-no-translate>#{index + 1} · {qualificationWarning}{names.length ? " · " + names.join(", ") : ""}</small>)}
            </label>{selectedSlotLink(item)}{slotPicker(item)}</Fragment>)}
            <StaffingRotation dates={dates.filter(item => selectedIds.has(item.id))} choose={ids => { setSelectedOnly(true); chooseDates(ids); }} />
          </fieldset>
        </details>
        <button className="button button-secondary" type="submit" disabled={!canReview || Boolean(busy)}>{translate("events.multiStaffPreview")}</button>
      </form>
      {error && <p role="alert" className="user-access-feedback user-access-feedback-error">{error}</p>}
      {resultRows.length > 0 && <details className="staffing-receipt">
        <summary>{receiptTitle}</summary>
        <button type="button" className="button button-secondary" onClick={() => downloadRows(receiptRows(), "staffing-results.csv")}>CSV ({resultRows.length})</button>
        <button type="button" className="button button-secondary" onClick={() => printRows(receiptRows(), receiptTitle, String(resultRows.length))}>
          {{en:"Print results",de:"Ergebnisse drucken",fr:"Imprimer les résultats",it:"Stampa risultati"}[getActiveLanguage()]}
        </button>
        <ul>{resultRows.map(row => <li key={row.eventId} data-saved={row.saved}>
          <strong>{row.label}</strong>{" · "}<span data-no-translate>{row.title} · {row.date}</span>
          {row.reason && <div>{row.reason}</div>}
        </li>)}</ul>
      </details>}
      {skippedDates.length > 0 && <button type="button" className="button button-secondary staffing-retry-skipped"
        disabled={Boolean(busy)} onClick={() => {
          retryDates(skippedDates);
          setSkippedIds([]);
        }}>
        {{en:"Review dates skipped during assignment", de:"Bei der Einteilung übersprungene Termine prüfen",
          fr:"Vérifier les dates ignorées lors de l’affectation", it:"Verifica le date saltate durante l’assegnazione"}[getActiveLanguage()]} ({skippedDates.length})
      </button>}
      {deferredDates.length > 0 && <button type="button" className="button button-secondary staffing-revisit"
        disabled={Boolean(busy)} onClick={() => retryDates(deferredDates.map(row => row.eventId))}>
        {{en:"Choose another volunteer for excluded exceptions", de:"Andere Person für ausgeschlossene Ausnahmen wählen",
          fr:"Choisir un autre bénévole pour les exceptions exclues", it:"Scegli un altro volontario per le eccezioni escluse"}[getActiveLanguage()]} ({deferredDates.length})
      </button>}
      {excluded.length > 0 && <details className="staffing-excluded-dates" open={excluded.length <= 10}>
        <summary>{excludedLabel} ({excluded.length})</summary>
        <ul>{excluded.map(row => <li key={row.eventId}>
          <span data-no-translate>{row.title} · {eventDetails(row)}</span>{" "}
          <button className="button button-quiet" type="button" disabled={Boolean(busy)}
            onClick={() => {
              setReview(current => current && { ...current, key: "" });
              setExcluded(current => current.filter(item => item.eventId !== row.eventId));
            }}>{restore}</button>
        </li>)}</ul>
      </details>}
      {rosterChanged && <div className="staffing-roster-changed"><p role="status">{({
        en: "The roster changed. Preview the assignments again.",
        de: "Der Dienstplan hat sich geändert. Bitte die Vorschau erneut öffnen.",
        fr: "Le planning a changé. Relancez l’aperçu des affectations.",
        it: "Il piano è cambiato. Verifica di nuovo l’anteprima delle assegnazioni.",
      })[getActiveLanguage()]} ({changedDates.length})</p>
        <ul>{changedDates.map(([id]) => {
          const event = currentEvents.get(id);
          if (!event) return <li key={id}>{({
            en: "An event is no longer available.", de: "Ein Anlass ist nicht mehr verfügbar.",
            fr: "Un événement n’est plus disponible.", it: "Un evento non è più disponibile.",
          })[getActiveLanguage()]}</li>;
          return <li key={id}>
            <span data-no-translate>{event.title} · {eventDetails({ ...event, allDay: event.isAllDay })}</span>
            {!event.cancelledAt && event.positions?.map((slot, index) =>
              slot.staffingRoleId?.toLowerCase() === staffingRoleId.toLowerCase() && slot.name.trim()
                ? <div key={index}><button type="button" className="staffing-person-link" data-no-translate
                    onClick={() => onOpenSlot(event, index)}>
                    {[slot.category, slot.name + " #" + (index + 1)].filter(Boolean).join(" · ")}
                  </button></div> : null)}
          </li>;
        })}</ul>
      </div>}
      {review && <>
        {review.key === key && !filteredReview && <ProjectedWorkload schedule={schedule} rows={previewRows} contactId={contactId} />}
        {review.key === key && canReview && !filteredReview && replacements.length > 0 &&
          <section className="staffing-replacements">
            <strong>{replacementTitle} ({replacements.length})</strong>
            <ul>{replacements.map(({ row, slot }) => <li key={row.eventId}>
              <span data-no-translate>{row.title} · {eventDetails(row)} · {slot.name} #{slot.positionIndex + 1}</span>
              <div><bdi data-no-translate>{assignmentLabel(slot)}</bdi> → <bdi data-no-translate>{proposed}</bdi></div>
            </li>)}</ul>
            {replacements.length < included.length && <button type="button" className="button button-secondary" disabled={Boolean(busy)}
              onClick={() => excludeReviewed(replacements.map(item => item.row))}>{excludeReplacements} ({replacements.length})</button>}
          </section>}
        {review.key === key && !readyOnly && !selectedReason && needsReview.length > 0 && <div className="actions">
          {firstVacancies.length > 0 && <button className="button button-secondary" type="button"
            disabled={Boolean(busy)} onClick={() => {
              setSlots(current => ({ ...Object.fromEntries(firstVacancies), ...current }));
              setReview(current => current && { ...current, key: "" });
              setIssueFilter("");
              setError("");
            }}>{vacancyLabel} ({firstVacancies.length})</button>}
          {needsReview.length < included.length && <button className="button button-secondary" type="button"
            disabled={Boolean(busy)} onClick={() => excludeReviewed(needsReview)}>
            {skipExceptions} ({needsReview.length})
          </button>}
          {swapDates.length > 0 && swapDates.length < needsReview.length && <button className="button button-secondary" type="button"
            disabled={Boolean(busy)} onClick={() => excludeReviewed(swapDates)}>
            {skipSwaps} ({swapDates.length})
          </button>}
        </div>}
        {needsReview.length > 0 && readyRows.length > 0 && <label><input type="checkbox" disabled={Boolean(busy)} checked={readyOnly}
          onChange={e => setIssueFilter(e.target.checked ? "ready" : "")} />
          {({ en: "Show only ready dates without pending swaps", de: "Nur bereite Termine ohne offene Tauschanfragen", fr: "Dates prêtes sans échange en attente uniquement", it: "Solo date pronte senza scambi in sospeso" })[getActiveLanguage()]} ({readyRows.length}/{previewRows.length})
        </label>}
        {needsReview.length > 0 && <label><input type="checkbox" disabled={Boolean(busy)} checked={filteredReview && !readyOnly}
          onChange={e => setIssueFilter(e.target.checked ? "all" : "")} />
          {({ en: "Show only exceptions and pending swaps", de: "Nur Ausnahmen und offene Tauschanfragen", fr: "Exceptions et échanges en attente uniquement", it: "Solo eccezioni e scambi in sospeso" })[getActiveLanguage()]} ({needsReview.length}/{previewRows.length})
        </label>}
        {filteredReview && !readyOnly && reasons.length > 0 && <label>
          {({ en: "Exception reason", de: "Ausnahmegrund", fr: "Motif de l’exception", it: "Motivo dell’eccezione" })[getActiveLanguage()]}
          <select disabled={Boolean(busy)} value={selectedReason?.reason ?? "all"} onChange={e => setIssueFilter(e.target.value)}>
            <option value="all">{({ en: "All exceptions", de: "Alle Ausnahmen", fr: "Toutes les exceptions", it: "Tutte le eccezioni" })[getActiveLanguage()]} ({needsReview.length})</option>
            {reasons.map(({ reason, rows }) => <option key={reason} value={reason}>{translate(reasonKey[reason])} ({rows.length})</option>)}
          </select>
        </label>}
        {review.key === key && selectedReason && displayedRows.length < included.length &&
          <button className="button button-secondary" type="button" disabled={Boolean(busy)} onClick={() => excludeReviewed(displayedRows)}>
            {({ en: "Exclude shown dates", de: "Angezeigte Termine ausschliessen", fr: "Exclure les dates affichées", it: "Escludi le date visualizzate" })[getActiveLanguage()]} ({displayedRows.length})
          </button>}
        {review.key === key && displayedRows.length > 0 && <button className="button button-secondary" type="button"
          disabled={Boolean(busy) || !canReview} onClick={() => exportPreview()}>{exportLabel} · CSV ({displayedRows.length})</button>}
        {review.key === key && displayedRows.length > 0 && <button className="button button-secondary" type="button"
          disabled={Boolean(busy) || !canReview} onClick={() => exportPreview(true)}>{printLabel} ({displayedRows.length})</button>}
        {filteredReview && <p role="status">{({ en: "Show all dates to apply assignments.", de: "Zum Zuweisen alle Termine anzeigen.", fr: "Affichez toutes les dates pour appliquer les affectations.", it: "Mostra tutte le date per applicare le assegnazioni." })[getActiveLanguage()]}</p>}
        <div className="table-scroll"><table className="people-table">
          <thead><tr><th scope="col">{translate("events.gathering")}</th><th scope="col">{translate("events.multiStaffPosition")}</th><th scope="col">{translate("events.multiStaffResult")}</th></tr></thead>
          <tbody>{displayedRows.map(row => <tr key={row.eventId}>
            <th scope="row">{review.changed?.has(row.eventId) && <strong>{({ en: "Changed", de: "Geändert", fr: "Modifié", it: "Modificato" })[getActiveLanguage()]} · </strong>}{row.title ?? translate("events.multiStaffUnavailable")}{row.eventDate && <small data-no-translate>{eventDetails(row)}</small>}</th>
            <td>{row.positions && (row.positions.length > 1 || row.status === "choose-slot")
              ? <select aria-label={translate("events.multiStaffPosition") + " · " + (row.title ?? "")}
                  value={slots[row.eventId] ?? (review.key === key ? row.positionIndex : undefined) ?? ""}
                  disabled={Boolean(fixedSlots) || Boolean(busy) || row.status === "already-assigned"} onChange={event => chooseSlot(row.eventId, event.currentTarget.value)}>
                  <option value="">{row.status === "occupied" ? translate("events.multiStaffOccupied") : translate("events.multiStaffChooseSlot")}</option>
                  {row.positions.map(position => <option value={position.positionIndex} key={position.positionIndex}>
                    {position.name} · #{position.positionIndex + 1}{position.occupied ? " · " + assignmentLabel(position) : ""}
                  </option>)}
                </select> : row.positions?.[0] ? <>{row.positions[0].name}{row.positions[0].occupied && <small>{assignmentLabel(row.positions[0])}</small>}</> : "—"}</td>
            <td>{translate(statusKey[row.status])}
              {existingAssignment(row)}
              {row.reasons?.map(reason => reasonKey[reason as keyof typeof reasonKey]).filter(Boolean).map((label, i) => <small key={i}>{translate(label)}</small>)}
              {conflicts.get(row.eventId)?.map(({ event, slot }) => <div key={event.id + ":" + slot.roleNumber}>
                <button type="button" className="staffing-person-link" disabled={Boolean(busy)} data-no-translate
                  onClick={() => onOpenSlot(event, slot.roleNumber - 1)}>
                  {[eventDetails({ ...event, allDay: event.isAllDay }), event.title, slot.category, slot.role].filter(Boolean).join(" · ")}
                </button>
              </div>)}
              {review.key === key && row.overlappingEventIds?.length ? <div>
                <ul>{previewRows.filter(other => row.overlappingEventIds?.includes(other.eventId)).map(other => {
                  const target = reviewedStaffingSlot(markedEvents, staffingRoleId, other);
                  const details = <>{other.title} · {eventDetails(other)}</>;
                  return <li key={other.eventId} data-no-translate>{target
                    ? <button type="button" className="staffing-person-link" disabled={Boolean(busy)}
                        onClick={() => onOpenSlot(target.event, target.index)}>
                        {details} · {target.name} #{target.index + 1}
                      </button>
                    : details}</li>;
                })}</ul>
                {row.reasons?.length === 1 && <button type="button" className="button button-quiet" disabled={Boolean(busy)}
                  onClick={() => {
                    setReview(undefined);
                    setExcluded(current => [...current, ...previewRows.filter(other => row.overlappingEventIds?.includes(other.eventId)).map(deferred)]);
                  }}>
                  {({ en: "Exclude conflicting dates", de: "Überschneidende Termine ausschließen", fr: "Exclure les dates en conflit", it: "Escludi date in conflitto" })[getActiveLanguage()]}
                </button>}
              </div> : null}
              {Boolean(row.pendingSwaps) && review.key === key && <small role="status">
                {swapWarnings[getActiveLanguage()]} ({row.pendingSwaps})
              </small>}
              {row.title && <button className="button button-quiet" type="button" disabled={Boolean(busy) || included.length <= 1}
                aria-label={[exclude, row.title, eventDetails(row)].join(" · ")}
                onClick={() => {
                  setReview(current => current && { ...current, key: "" });
                  setExcluded(current => [...current, deferred(row)]);
                }}>{exclude}</button>}</td>
          </tr>)}</tbody>
        </table></div>
        <p role="status">{review.key === key
          ? translate("events.multiStaffReadyCount").replace("{count}", String(review.result.readyCount))
          : translate("events.multiStaffReviewAgain")}</p>
        <button className="button button-primary" type="button" disabled={!canApply || Boolean(busy)}
          onClick={() => void request("apply")}>{translate(confirm ? "events.multiStaffApplyConfirm" : "events.multiStaffApplyRequest")}</button>
      </>}
    </div>}
  </details>;
}
