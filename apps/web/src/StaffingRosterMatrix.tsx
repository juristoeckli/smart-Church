import { serviceTimeLabel } from "./service-labels";
import { useLayoutEffect, useMemo, useState } from "react";
import { RosterAbsences } from "./modules/event-absences/RosterAbsences";
import { StaffingCoverage } from "./StaffingCoverage";
import { isStaffingPlaceholder, staffingStatus, overlappingDuties, visibleDutySlots, eventPreachers, responsiblePeople, staffingAssignment, staffingDirectory } from "./staffing-directory";
import { ResponsiblePeople } from "./StaffingPerson";
import { Download, Printer } from "lucide-react";
import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { csvCell, printHtml } from "./service-exports";
import { getActiveLanguage, translate } from "./i18n";
import { formatUserDate } from "./date-format";
import { orderStaffingPositions } from "./staffing-role-display";
import { LiveRunSheetShortcut } from "./LiveRunSheet";
import { DutyReminderTime } from "./DutyReminderTime";

type Category = { key: string; name: string };
type Role = { contactId?: string; index: number; name: string; assignee: string; status: string; description?: string;
  confirmedReminderAt?: string; unansweredReminderAt?: string; };
type MatrixRow = { slotKeys?: Set<string>; event: ServiceEvent; date: string; time: string; location: string; preaching: string; responsible: string; people: ReturnType<typeof responsiblePeople>; roles: Map<string, Role[]> };
export type StaffingMatrix = { reviewLabel?: string; categories: Category[]; rows: MatrixRow[] };

export function buildStaffingMatrix(
  events: readonly ServiceEvent[],
  contacts: readonly Contact[],
  matchesPosition: (position: ServicePosition) => boolean,
  formatDate: (date: string) => string,
  formatTime: (event: ServiceEvent) => string,
  settings: ReadonlyMap<string, { name: string; sortOrder: number }> = new Map(),
  unavailableLabel?: string,
  reviewLabel?: string,
): StaffingMatrix {
  const names = staffingDirectory(contacts);
  const categories = new Map<string, string>();
  const rows = events.flatMap((event) => {
    const roles = new Map<string, Role[]>();
    orderStaffingPositions(event.positions ?? []).forEach(({ position, index }) => {
      if (!matchesPosition(position)) return;
      const category = position.category?.trim() ?? "";
      const key = category.toLowerCase();
      if (!categories.has(key)) categories.set(key, settings.get(key)?.name ?? (category || "No role category"));
      const role = { index, name: position.name, ...staffingAssignment(position, names), description: position.staffingRoleDescription,
        confirmedReminderAt: position.lastConfirmedReminderEmailSentAt, unansweredReminderAt: position.lastUnansweredReminderEmailSentAt };
      const current = roles.get(key);
      if (current) current.push(role);
      else roles.set(key, [role]);
    });
    const people = responsiblePeople(event, names, unavailableLabel);
    // ChurchTools may supply event-level names without individual service positions.
    // Reviews select whole events. Keep their rows without restoring any filtered positions.
    if (!reviewLabel && !roles.size && (event.positions?.length || (!people.length && !event.pastorNames?.some(name => name.trim())))) return [];
    return [{ event, date: formatDate(event.eventDate), time: formatTime(event), location: [event.location, event.room].filter(Boolean).join(" · "),
      people, preaching: eventPreachers(event, names).join(", "), responsible: people.map(person => person.name).join(", "), roles }];
  });
  return { reviewLabel, categories: [...categories].map(([key, name]) => ({ key, name })).sort((a, b) =>
    (settings.get(a.key)?.sortOrder ?? 0) - (settings.get(b.key)?.sortOrder ?? 0) || a.name.localeCompare(b.name)), rows };
}

function splitRosterColumns(matrix: StaffingMatrix, compact: boolean): StaffingMatrix {
  const columns = new Map<string, Map<string, Category>>();
  const rows = matrix.rows.map(row => {
    const roles = new Map<string, Role[]>();
    if (!compact || !row.event.cancelledAt) {
      for (const [category, duties] of row.roles) {
        if (!columns.has(category)) columns.set(category, new Map());
        for (const duty of duties) {
          const name = duty.name.trim();
          const key = JSON.stringify([category, name]);
          columns.get(category)!.set(key, { key, name });
          if (!roles.has(key)) roles.set(key, []);
          roles.get(key)!.push(duty);
        }
      }
    }
    const slotKeys = new Set((row.event.positions ?? []).map(slot =>
      JSON.stringify([slot.category?.trim().toLowerCase() ?? "", slot.name.trim()])));
    return { ...row, roles, slotKeys };
  });
  const categories = matrix.categories.flatMap(category =>
    Array.from(columns.get(category.key)?.values() ?? [], column => ({
      key: column.key, name: [category.name, column.name].filter(Boolean).join(" · ")
    })));
  return { ...matrix, categories, rows };
}

function emptyRoleCell(keys: Set<string> | undefined, key: string) {
  if (!keys) return "";
  const [filtered, absent] = {
    en: ["Filtered out", "No slot"], de: ["Ausgefiltert", "Kein Dienst"],
    fr: ["Filtré", "Aucun poste"], it: ["Filtrato", "Nessun posto"]
  }[getActiveLanguage()];
  return keys.has(key) ? filtered : absent;
}

function matchesRoleStatus(actual: string, filter: string) {
  return filter === "Cover" ? actual === "Unfilled" || actual === "Declined" : !filter || actual === filter;
}

function coverageForSelection(matrix: StaffingMatrix, visible: StaffingMatrix, status: string): StaffingMatrix {
  // Preserve original category keys and position indexes for planners and email drafts.
  const dates = new Set(visible.rows.map(row => row.event.id));
  const columns = new Set(visible.categories.map(column => column.key));
  const used = new Set<string>();
  const rows = matrix.rows.flatMap(row => {
    if (row.event.cancelledAt || !dates.has(row.event.id)) return [];
    const roles = new Map<string, Role[]>();
    for (const [category, duties] of row.roles) {
      const selected = duties.filter(duty => matchesRoleStatus(duty.status, status) &&
        columns.has(JSON.stringify([category, duty.name.trim()])));
      if (selected.length) {
        roles.set(category, selected);
        used.add(category);
      }
    }
    return roles.size ? [{ ...row, roles }] : [];
  });
  return { ...matrix, categories: matrix.categories.filter(column => used.has(column.key)), rows };
}

const roleSummary = (role: Role) => [role.assignee, role.status].filter(Boolean).join(" · ");

const compactLabels = {
  en: ["Compact roster", "Unfilled", "Declined", "Requested", "Confirmed", "Assigned"],
  de: ["Kompakter Dienstplan", "Offen", "Abgelehnt", "Angefragt", "Bestätigt", "Eingeteilt"],
  fr: ["Planning compact", "Vacants", "Refusés", "Demandés", "Confirmés", "Attribués"],
  it: ["Turni compatti", "Vacanti", "Rifiutati", "Richiesti", "Confermati", "Assegnati"],
};

function compactStatus(roles: Role[] = []) {
  const labels = compactLabels[getActiveLanguage()];
  return ["Unfilled", "Declined", "Requested", "Confirmed", "Assigned"].flatMap((status, i) => {
    const count = roles.filter(role => role.status === status).length;
    return count ? [labels[i + 1] + " " + count] : [];
  }).join(" · ");
}

function volunteerKey(role: Role) {
  return role.contactId ? "contact:" + role.contactId : "name:" + role.assignee.trim().normalize("NFC").toLowerCase();
}

function matchesVolunteer(role: Role, query: string, selected = "") {
  const { assignee } = role;
  if (selected && volunteerKey(role) !== selected) return false;
  return Boolean(assignee && assignee !== "Assigned person unavailable" && !isStaffingPlaceholder(assignee)
    && assignee.normalize("NFC").toLowerCase().includes(query));
}

function volunteerSchedule(matrix: StaffingMatrix, query: string, selected: string) {
  return matrix.rows.flatMap(({ event, time, location, roles }) =>
    [...roles.values()].flat().filter(role => matchesVolunteer(role, query, selected))
      .sort((a, b) => a.index - b.index)
      .map(role => ({ key: volunteerKey(role), event, index: role.index, status: role.status, cells: [event.eventDate, time, event.title, location, event.cancelledAt ? "Cancelled" : "",
        String(role.index + 1), event.positions?.[role.index]?.category ?? "", role.name, role.assignee, role.status] })));
}

function schedulePrintHtml(duties: ReturnType<typeof volunteerSchedule>, unlinked: string) {
  const pages = new Map<string, string[][]>();
  for (const { key, cells } of duties) {
    if (!pages.has(key)) pages.set(key, []);
    pages.get(key)!.push(cells);
  }
  const sections = [...pages].map(([key, rows]) => {
    const title = printHtml(rows[0]![8]!) + (key.startsWith("name:") ? " · " + printHtml(unlinked) : "");
    const body = rows.map(([date, time, event, place, cancelled, slot, category, role, , status]) =>
      "<tr>" + [[date, time], [event, place], [category, "#" + slot + " · " + role], [cancelled || status]]
        .map(parts => "<td>" + parts.filter(Boolean).map(value => printHtml(value!)).join("<br>") + "</td>").join("") + "</tr>"
    ).join("");
    return `<section><table><thead><tr><th colspan="4"><h1>${title}</h1></th></tr>
      <tr><th>Date and time</th><th>Service and location</th><th>Duty</th><th>Status</th></tr></thead>
      <tbody>${body}</tbody></table></section>`;
  });
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Volunteer schedules</title>
    <style>body{font:14px/1.5 sans-serif;color:#17211a}table{width:100%;table-layout:fixed;border-collapse:collapse}
    th,td{padding:8px;text-align:left;vertical-align:top;overflow-wrap:anywhere;border-bottom:1px solid #aaa}
    tr{break-inside:avoid}h1{font-size:21px;margin:12px 0}section+section{break-before:page}
    @media print{button{display:none}}</style></head><body><button id="print-roster">Print</button>${sections.join("")}</body></html>`;
}

export function staffingMatrixCsv(matrix: StaffingMatrix, compact = false) {
  if (compact) {
    const summary = [
      ["Date", "Event", "Time", "Location", ...(matrix.reviewLabel ? ["Staffing review"] : []), ...matrix.categories.map(category => category.name)],
      ...matrix.rows.filter(row => !row.event.cancelledAt).map(row => [
        row.event.eventDate, row.event.title, row.time, row.location, ...(matrix.reviewLabel ? [matrix.reviewLabel] : []),
        ...matrix.categories.map(category => compactStatus(row.roles.get(category.key)) || emptyRoleCell(row.slotKeys, category.key)),
      ]),
    ];
    return "\uFEFF" + summary.map(row => row.map(csvCell).join(",")).join("\r\n");
  }
  const rows = [
    ["Date", "Event", "Time", "Location", "Responsible person", "Event status", "Pastor", ...(matrix.reviewLabel ? ["Staffing review"] : []), ...matrix.categories.map(({ name }) => `Role category · ${name}`), "Preaching" ],
    ...matrix.rows.map(({ event, time, location, responsible, preaching, roles, slotKeys }) => [
      event.eventDate, event.title, time, location, responsible, event.cancelledAt ? "Cancelled" : "", event.pastorNames?.join(", ") ?? "",
      ...(matrix.reviewLabel ? [matrix.reviewLabel] : []), ...matrix.categories.map(({ key }) => (roles.get(key) ?? []).map((role) => `${role.name}: ${roleSummary(role)}${role.description ? "\n  " + role.description : ""}`).join("\n") || emptyRoleCell(slotKeys, key)),
      preaching,
    ]),
  ];
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

export function staffingMatrixPrintHtml(matrix: StaffingMatrix, location: string, compact = false) {
  const maximumColumns = 5;
  const tables: string[] = [];
  for (let offset = 0; offset < Math.max(1, matrix.categories.length); offset += maximumColumns) {
    const categories = matrix.categories.slice(offset, offset + maximumColumns);
    const headings = categories.map(({ name }) => `<th scope="col">${printHtml(name)}</th>`).join("");
    const rows = matrix.rows.filter(row => !compact || !row.event.cancelledAt).map((row) => {
      if (compact) {
        const cells = categories.map(({key}) => "<td>" + printHtml(compactStatus(row.roles.get(key)) || emptyRoleCell(row.slotKeys, key) || "—") + "</td>").join("");
        const context = [row.date, row.time, row.location].filter(Boolean).join(" · ");
        return `<tr><th scope="row">${printHtml(row.event.title)}<p>${printHtml(context)}</p></th>${cells}</tr>`;
      }
      const context = [row.date, row.time, row.location, row.event.pastorNames?.length ? `Pastor: ${row.event.pastorNames.join(", ")}` : "", row.preaching && `Preaching: ${row.preaching}`, row.responsible && `Responsible: ${row.responsible}`, row.event.cancelledAt && "Cancelled"].filter(Boolean).join(" · ");
      const cells = categories.map(({ key }) => `<td>${(row.roles.get(key) ?? []).map((role) => `<p><strong>${printHtml(role.name)}</strong><br>${printHtml(roleSummary(role))}${role.description ? `<br><small>${printHtml(role.description)}</small>` : ""}</p>`).join("") || printHtml(emptyRoleCell(row.slotKeys, key) || "—")}</td>`).join("");
      return `<tr><th scope="row">${printHtml(row.event.title)}<p>${printHtml(context)}</p></th>${cells}</tr>`;
    }).join("");
    tables.push(`<section><table><caption>Event staffing roster</caption><thead><tr><th scope="col">Event</th>${headings}</tr></thead><tbody>${rows}</tbody></table></section>`);
  }
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Staffing roster matrix</title>
    <style>@page{size:landscape;margin:12mm}body{font:12px/1.4 Arial,sans-serif;color:#17211a}h1{font-size:22px}
    table{width:100%;border-collapse:collapse;table-layout:fixed}caption{text-align:left;padding:6px 0}
    thead{display:table-header-group}tr{break-inside:avoid}th,td{text-align:left;overflow-wrap:anywhere;vertical-align:top;border:1px solid #cfd6d0;padding:6px}
    th{background:#f1f5f1}p{margin:0 0 4px}section{margin-top:14px}
    @media print{button{display:none}section+section{break-before:page}}</style></head>
    <body><button type="button" id="print-roster">Print matrix</button><h1>Staffing roster matrix</h1>${matrix.reviewLabel ? `<p>${printHtml(matrix.reviewLabel)}</p>` : ""}<p>${printHtml(location)}</p>${tables.join("")}</body></html>`;
}

export function CompareStaffingEvent({ event, checked, onToggle }: {
  event: ServiceEvent; checked: boolean; onToggle: (id: string) => void;
}) {
  return <label className="event-comparison-toggle">
    <input type="checkbox" checked={checked} onChange={() => onToggle(event.id)}
      aria-label={`${translate("events.markForComparison")} · ${event.title} · ${formatUserDate(event.eventDate)}`} />
    {translate("events.markForComparison")}
  </label>;
}

type Duty = { event: ServiceEvent; index: number; role: string; status: string };
type Overlap = { minutes?: number; name: string; first: Duty; second: Duty };
const dutyKey = (duty: Duty) => duty.event.id + ":" + duty.index;
const dutyTime = ({ event }: Duty) => event.isAllDay ? "" : serviceTimeLabel(event);

function overlapCsv(pairs: Overlap[]) {
  const columns = ["Event", "Date", "Time", "Role", "Position"];
  const fields = (duty: Duty) => [duty.event.title, duty.event.eventDate, dutyTime(duty), duty.role, duty.index + 1];
  const rows = [
    ["Volunteer", ...columns.map(label => label + " 1"), ...columns.map(label => label + " 2"),
      "Overlap (minutes)", "Response 1", "Location 1", "Room 1", "Response 2", "Location 2", "Room 2"],
    ...pairs.map(({ name, first, second, minutes }) => [name, ...fields(first), ...fields(second), minutes ?? "",
      ...[first, second].flatMap(duty => [duty.status, duty.event.location ?? "", duty.event.room ?? ""])]),
  ];
  return "\uFEFF" + rows.map(row => row.map(csvCell).join(",")).join("\r\n");
}

function rosterOverlaps(matrix: StaffingMatrix, schedule: ServiceEvent[], confirmedOnly: boolean) {
  const selected = new Map<string, Set<string>>();
  const links = new Map<string, Duty[]>();
  const names = new Map<string, string>();
  const pairs: Overlap[] = [];
  for (const row of matrix.rows) {
    const visible = new Set(visibleDutySlots(row.event).map(slot => slot.roleNumber - 1));
    for (const roles of row.roles.values()) for (const role of roles) {
      if (!role.contactId || !visible.has(role.index)) continue;
      names.set(row.event.id + ":" + role.index, role.assignee);
      const ids = selected.get(role.contactId) ?? new Set<string>();
      ids.add(row.event.id);
      selected.set(role.contactId, ids);
    }
  }
  for (const { first, second, contactId, minutes } of overlappingDuties(schedule, selected)) {
    const duties = (event: ServiceEvent) => visibleDutySlots(event)
      .filter(slot => slot.contactId === contactId)
      .map(slot => ({ event, index: slot.roleNumber - 1, role: slot.role,
        status: staffingStatus(event.positions![slot.roleNumber - 1]) }))
      .filter(duty => !confirmedOnly || duty.status === "Confirmed");
    const later = duties(second);
    for (const a of duties(first)) for (const b of later) {
      const name = names.get(dutyKey(a)) ?? names.get(dutyKey(b));
      if (!name) continue;
      pairs.push({ name, first: a, second: b, minutes });
      for (const [source, target] of [[a, b], [b, a]]) {
        const key = dutyKey(source);
        if (!names.has(key)) continue;
        const items = links.get(key) ?? [];
        items.push(target);
        links.set(key, items);
      }
    }
  }
  return { links, pairs };
}

export function StaffingRosterMatrix({ onVisibleDates, onOpenCue, onPendingDraft, departmentId, onReviewAbsences, schedule, activeRoleIds, renderPlanner, onOpenSlot, openPerson, matrix: sourceMatrix, location, today, onOpenEvent, onOpenLiveRunSheet, onNotice, markedEvents, onToggleMarked }: {
  openPerson?: (id: string) => void;
  matrix: StaffingMatrix;
  departmentId: string;
  onReviewAbsences?: (origin: { id: string; title: string; eventDate: string }) => void;
  schedule: ServiceEvent[];
  location: string;
  today: string;
  onOpenCue?: import("./StaffingCoverage").OpenRosterCue;
  onPendingDraft?: import("./StaffingCoverage").PendingDraft;
  activeRoleIds?: ReadonlySet<string>;
  renderPlanner?: import("./StaffingCoverage").CoveragePlanner;
  onOpenSlot: (event: ServiceEvent, index: number) => void;
  onOpenEvent: (event: ServiceEvent) => void;
  onOpenLiveRunSheet: (event: ServiceEvent) => void;
  onNotice: (message: string) => void;
  onVisibleDates?: (ids: string[] | null) => void;
  markedEvents: ReadonlySet<string>;
  onToggleMarked: (id: string) => void;
}) {
  const [personSearch, setPersonSearch] = useState("");
  const [selectedVolunteer, setSelectedVolunteer] = useState("");
  const [choosePerson, allMatches, unlinked, unavailable] = {
    en: ["Narrow by volunteer", "All matches", "Unlinked name", "Selection no longer visible"],
    de: ["Person auswählen", "Alle Treffer", "Nicht verknüpfter Name", "Auswahl nicht mehr sichtbar"],
    fr: ["Choisir un bénévole", "Tous les résultats", "Nom non lié", "Sélection non visible"],
    it: ["Scegli volontario", "Tutti i risultati", "Nome non collegato", "Selezione non visibile"]
  }[getActiveLanguage()];
  const personQuery = personSearch.trim().normalize("NFC").toLowerCase();
  const volunteers = useMemo(() => {
    const options = new Map<string, string>();
    if (personQuery) for (const row of sourceMatrix.rows) {
      for (const roles of row.roles.values()) for (const role of roles) {
        if (!matchesVolunteer(role, personQuery)) continue;
        const key = volunteerKey(role);
        if (!options.has(key)) options.set(key, [role.assignee, !role.contactId && unlinked, row.date,
          row.event.title, role.name, "#" + (role.index + 1)].filter(Boolean).join(" · "));
      }
    }
    return options;
  }, [sourceMatrix, personQuery, unlinked]);
  const matrix = useMemo(() => {
    if (!personQuery) return sourceMatrix;
    // Select complete services so planners can still see teammates and vacancies.
    const rows = sourceMatrix.rows.filter(row => [...row.roles.values()].some(duties =>
      duties.some(role => matchesVolunteer(role, personQuery, selectedVolunteer))));
    return { ...sourceMatrix, rows };
  }, [sourceMatrix, personQuery, selectedVolunteer]);
  const personLabel = {
    en: "Show services with this volunteer", de: "Anlässe mit dieser Person anzeigen",
    fr: "Afficher les événements avec ce bénévole", it: "Mostra eventi con questo volontario"
  }[getActiveLanguage()];
  const [compact, setCompact] = useState(false);
  const [byRole, setByRole] = useState(false);
  const roleMatrix = useMemo(() => byRole ? splitRosterColumns(matrix, compact) : matrix, [matrix, byRole, compact]);
  const [selectedColumns, setSelectedColumns] = useState<Set<string> | null>(null);
  const [roleStatus, setRoleStatus] = useState("");
  const [dateFilter, allDates, absent, vacant, declined, requested, noDates] = {
    en: ["Dates by selected role", "All dates", "Missing role slot", "Unfilled slot", "Declined duty", "Requested duty", "No matching dates."],
    de: ["Termine nach ausgewähltem Dienst", "Alle Termine", "Dienst fehlt", "Unbesetzter Dienst", "Abgelehnter Dienst", "Angefragter Dienst", "Keine passenden Termine."],
    fr: ["Dates par rôle sélectionné", "Toutes les dates", "Rôle absent", "Poste vacant", "Service refusé", "Service demandé", "Aucune date correspondante."],
    it: ["Date per ruolo selezionato", "Tutte le date", "Ruolo mancante", "Posto vacante", "Incarico rifiutato", "Incarico richiesto", "Nessuna data corrispondente."]
  }[getActiveLanguage()];
  const scopedMatrix = useMemo(() => {
    if (!byRole || !selectedColumns) return roleMatrix;
    return {
      ...roleMatrix,
      categories: roleMatrix.categories.filter(column => selectedColumns.has(column.key)),
      rows: roleMatrix.rows.map(row => ({
        ...row, roles: new Map([...row.roles].filter(([key]) => selectedColumns.has(key)))
      }))
    };
  }, [roleMatrix, byRole, selectedColumns]);
  const [confirmed, assigned] = {
    en: ["Confirmed duty", "Assigned without a request"],
    de: ["Bestätigter Dienst", "Eingeteilt ohne Anfrage"],
    fr: ["Service confirmé", "Affectation sans demande"],
    it: ["Servizio confermato", "Assegnazione senza richiesta"]
  }[getActiveLanguage()];
  const cover = { en: "Needs cover (unfilled or declined)", de: "Ersatz nötig (offen oder abgelehnt)",
    fr: "À pourvoir (vacant ou refusé)", it: "Da coprire (vacante o rifiutato)" }[getActiveLanguage()];
  const statusLabels: Record<string, string> = { Missing: absent, Cover: cover, Unfilled: vacant, Declined: declined,
    Requested: requested, Confirmed: confirmed, Assigned: assigned };
  // Vacancies and missing slots describe the team, not an individual volunteer.
  const volunteerStatus = byRole && personQuery && !["Missing", "Unfilled", "Cover"].includes(roleStatus) ? roleStatus : "";
  const displayMatrix = !byRole || !roleStatus ? scopedMatrix : {
    ...scopedMatrix,
    reviewLabel: [scopedMatrix.reviewLabel, statusLabels[roleStatus]].filter(Boolean).join(" · "),
    rows: scopedMatrix.rows.filter(row => {
      if (row.event.cancelledAt) return false;
      if (roleStatus === "Missing") {
        // Other roster filters can hide an existing assignment from the displayed cells.
        return scopedMatrix.categories.some(column => !row.slotKeys?.has(column.key));
      }
      return [...row.roles.values()].some(duties => duties.some(duty => matchesRoleStatus(duty.status, roleStatus)
        && (!volunteerStatus || matchesVolunteer(duty, personQuery, selectedVolunteer))));
    })
  };
  const matchingDuties = personQuery && !compact
    ? volunteerSchedule(displayMatrix, personQuery, selectedVolunteer).filter(duty => !volunteerStatus || duty.status === volunteerStatus)
    : [];
  const draftKey = selectedVolunteer || (volunteers.size === 1 ? volunteers.keys().next().value : undefined);
  const draftDuties = onPendingDraft && draftKey?.startsWith("contact:")
    ? matchingDuties.filter(duty => duty.key === draftKey && !duty.event.cancelledAt &&
        (duty.status === "Requested" || duty.status === "Confirmed")) : [];
  const draftLimit = new Set(draftDuties.map(duty => duty.event.id)).size > 10;
  const reviewVolunteer = {
    en: "Review email for requested and confirmed duties", de: "E-Mail für angefragte und bestätigte Dienste prüfen",
    fr: "Vérifier le courriel pour les services demandés et confirmés", it: "Verifica email per i servizi richiesti e confermati"
  }[getActiveLanguage()];
  const exportMatches = {
    en: "Export matching duties", de: "Passende Dienste exportieren",
    fr: "Exporter les services correspondants", it: "Esporta i servizi corrispondenti"
  }[getActiveLanguage()];
  const coverageMatrix = byRole && (selectedColumns || roleStatus)
    ? coverageForSelection(matrix, displayMatrix, roleStatus) : matrix;
  const noColumns = byRole && selectedColumns !== null && !displayMatrix.categories.length;
  const visibleDates = personQuery || compact || (byRole && roleStatus) || noColumns
    ? JSON.stringify(noColumns ? [] : displayMatrix.rows.filter(row => !compact || !row.event.cancelledAt).map(row => row.event.id))
    : null;
  useLayoutEffect(() => {
    if (!onVisibleDates || visibleDates === null) return;
    onVisibleDates(JSON.parse(visibleDates));
    return () => onVisibleDates(null);
  }, [onVisibleDates, visibleDates]);
  const [columnPrompt, showAll, clearColumns, pickColumn] = {
    en: ["Role columns", "Show all roles", "Clear role columns", "Choose a role column to print or export."],
    de: ["Dienstspalten", "Alle Dienste anzeigen", "Dienstspalten abwählen", "Zum Drucken oder Exportieren eine Dienstspalte wählen."],
    fr: ["Colonnes des rôles", "Afficher tous les rôles", "Désélectionner les colonnes", "Sélectionnez un rôle pour imprimer ou exporter."],
    it: ["Colonne dei ruoli", "Mostra tutti i ruoli", "Deseleziona le colonne", "Scegli un ruolo per stampare o esportare."]
  }[getActiveLanguage()];
  const roleColumnLabel = {
    en: "One column per role", de: "Eine Spalte pro Dienst",
    fr: "Une colonne par rôle", it: "Una colonna per ruolo"
  }[getActiveLanguage()];
  const compactHelp = {
    en: "Expand a count to see the positions. Compact reports show counts without volunteer names. Cancelled events are excluded.",
    de: "Anzahl aufklappen, um Dienste zu sehen. Kompakte Berichte enthalten keine Mitarbeitendennamen. Abgesagte Anlässe sind ausgeschlossen.",
    fr: "Dépliez un total pour voir les postes. Les rapports compacts omettent les noms des bénévoles et les événements annulés.",
    it: "Espandi un totale per vedere i ruoli. I rapporti compatti escludono i nomi dei volontari e gli eventi annullati.",
  }[getActiveLanguage()];
  const [showOverlaps, setShowOverlaps] = useState(false);
  const [confirmedOnly, setConfirmedOnly] = useState(false);
  const bothConfirmed = { en: "Both duties confirmed", de: "Beide Dienste bestätigt",
    fr: "Les deux services confirmés", it: "Entrambi i turni confermati" }[getActiveLanguage()];
  const overlaps = showOverlaps ? rosterOverlaps(displayMatrix, schedule, confirmedOnly) : undefined;
  const [checkLabel, overlapLabel, none] = ({
    en: ["Check linked volunteers across all events", "Overlapping duty", "No overlapping duties found."],
    de: ["Verknüpfte Mitarbeitende in allen Veranstaltungen prüfen", "Zeitgleicher Dienst", "Keine Überschneidungen gefunden."],
    fr: ["Vérifier les bénévoles liés dans tous les événements", "Service simultané", "Aucun chevauchement trouvé."],
    it: ["Controlla i volontari collegati in tutti gli eventi", "Servizio simultaneo", "Nessuna sovrapposizione trovata."],
  })[getActiveLanguage()];
  const reviewLabel = { en: "Overlapping assignments", de: "Überschneidungen", fr: "Services simultanés", it: "Servizi simultanei" }[getActiveLanguage()];
  function download(content: string, filename: string) {
    const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function print(html: string) {
    const popup = window.open("", "_blank", "width=1100,height=760");
    if (!popup) {
      onNotice("Allow pop-ups to print the staffing roster matrix.");
      return;
    }
    popup.opener = null;
    popup.document.open();
    popup.document.write(html);
    popup.document.close();
    popup.document.getElementById("print-roster")?.addEventListener("click", () => popup.print());
  }

  if (!sourceMatrix.rows.length) return <p className="empty-state">No staffed roles match these filters.</p>;
  return <section className="staffing-roster-matrix">
    {displayMatrix.reviewLabel && <p role="status">{displayMatrix.reviewLabel} ({displayMatrix.rows.length})</p>}
    <div className="staffing-roster-tools">
      <label>{personLabel}<input type="search" maxLength={160} value={personSearch}
        onChange={event => { setPersonSearch(event.currentTarget.value); setSelectedVolunteer(""); }} /></label>
      {(volunteers.size > 1 || selectedVolunteer) && <label className="roster-person-picker">{choosePerson}
        <select value={selectedVolunteer} onChange={event => setSelectedVolunteer(event.currentTarget.value)}>
          <option value="">{allMatches}</option>
          {selectedVolunteer && !volunteers.has(selectedVolunteer) && <option disabled value={selectedVolunteer}>{unavailable}</option>}
          {[...volunteers].map(([key, label]) => <option key={key} value={key} data-no-translate>{label}</option>)}
        </select>
      </label>}
      {matchingDuties.length > 0 && <button type="button" className="button button-secondary" onClick={() => {
        const header = ["Date", "Time", "Event", "Location", "Event status", "Slot", "Category", "Role", "Volunteer", "Duty status"];
        download("\uFEFF" + [header, ...matchingDuties.map(duty => duty.cells)].map(row => row.map(csvCell).join(",")).join("\r\n"), "matching-duties.csv");
      }}><Download size={15} />{exportMatches} ({matchingDuties.length})</button>}
      {matchingDuties.length > 0 && <button type="button" className="button button-secondary"
        onClick={() => print(schedulePrintHtml(matchingDuties, unlinked))}><Printer size={15} />
        {{ en: "Print matching duties", de: "Passende Dienste drucken", fr: "Imprimer les services correspondants",
          it: "Stampa i servizi corrispondenti" }[getActiveLanguage()]}</button>}
      {draftDuties.length > 0 && <button type="button" className="button button-secondary" disabled={draftLimit}
        onClick={() => onPendingDraft?.(draftDuties.map(({ event, index }) => ({ event, index })), "mixed")}>
        {reviewVolunteer} ({draftDuties.length})</button>}
      {draftLimit && <small role="status">{{
        en: "Narrow the roster to at most 10 matching services to review email.",
        de: "Zum Prüfen der E-Mail den Dienstplan auf höchstens 10 passende Anlässe eingrenzen.",
        fr: "Limitez le planning à 10 événements correspondants pour vérifier le courriel.",
        it: "Limita il piano a 10 eventi corrispondenti per verificare l’email."
      }[getActiveLanguage()]}</small>}
      {personQuery && <span role="status">{noColumns ? 0 : displayMatrix.rows.filter(row => !compact || !row.event.cancelledAt).length} / {sourceMatrix.rows.length}</span>}
      <label className="event-registration-toggle"><input type="checkbox" checked={showOverlaps}
        onChange={event => setShowOverlaps(event.currentTarget.checked)} />{checkLabel}</label>
      {showOverlaps && <label className="event-registration-toggle"><input type="checkbox" checked={confirmedOnly}
        onChange={event => setConfirmedOnly(event.currentTarget.checked)} />{bothConfirmed}</label>}
      {overlaps?.pairs.length === 0 && <span role="status">{none}</span>}
      <button className="button button-secondary" type="button" disabled={noColumns || !displayMatrix.rows.length} onClick={() => download(staffingMatrixCsv(displayMatrix, compact), compact ? "event-staffing-counts.csv" : "event-staffing-matrix.csv")}><Download size={15} />Export matrix</button>
      <button className="button button-secondary" type="button" disabled={noColumns || !displayMatrix.rows.length} onClick={() => print(staffingMatrixPrintHtml(displayMatrix, location, compact))}><Printer size={15} />Print matrix</button>
      <label className="event-registration-toggle"><input type="checkbox" checked={byRole}
        onChange={event => setByRole(event.currentTarget.checked)} />{roleColumnLabel}</label>
      <label className="event-registration-toggle"><input type="checkbox" checked={compact}
        onChange={event => setCompact(event.currentTarget.checked)} />{compactLabels[getActiveLanguage()][0]}</label>
    </div>
    {byRole && (roleMatrix.categories.length > 0 || selectedColumns) && <details className="event-tag-filter roster-role-columns">
      <summary>{columnPrompt} ({displayMatrix.categories.length}/{roleMatrix.categories.length})</summary>
      <fieldset>
        <legend>{columnPrompt}</legend>
        <button type="button" className="button button-quiet" onClick={() => setSelectedColumns(null)}>{showAll}</button>
        <button type="button" className="button button-quiet" onClick={() => setSelectedColumns(new Set())}>{clearColumns}</button>
        {roleMatrix.categories.map(column => <label key={column.key}>
          <input type="checkbox" checked={!selectedColumns || selectedColumns.has(column.key)}
            onChange={event => {
              const next = new Set(selectedColumns ?? roleMatrix.categories.map(item => item.key));
              if (event.currentTarget.checked) next.add(column.key); else next.delete(column.key);
              setSelectedColumns(next);
            }} />
          <span data-no-translate>{column.name}</span>
        </label>)}
      </fieldset>
    </details>}
    {byRole && <label>{dateFilter}
      <select className="roster-role-status" value={roleStatus} onChange={event => setRoleStatus(event.currentTarget.value)}>
        <option value="">{allDates}</option>
        {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </select>
    </label>}
    {noColumns ? <p role="status">{pickColumn}</p> : !displayMatrix.rows.length && <p role="status">{noDates}</p>}
    {compact && <p role="status">{compactHelp}</p>}
    {overlaps && overlaps.pairs.length > 0 && <details className="roster-overlap-review">
      <summary>{reviewLabel} ({overlaps.pairs.length})</summary>
      <button type="button" className="button button-secondary" onClick={() => download(overlapCsv(overlaps.pairs), "overlapping-duties.csv")}>
        <Download size={15} />{reviewLabel} · CSV
      </button>
      <ol>{overlaps.pairs.map(({ name, first, second, minutes }) => <li key={dutyKey(first) + "/" + dutyKey(second)}>
        <strong data-no-translate>{name}</strong>{minutes !== undefined && <span> · {minutes} min</span>}
        {[first, second].map(duty => <div key={dutyKey(duty)}>
          <button type="button" className="staffing-person-link" data-no-translate onClick={() => onOpenSlot(duty.event, duty.index)}>
            {[formatUserDate(duty.event.eventDate), dutyTime(duty), duty.event.title, duty.event.location, duty.event.room, duty.role, duty.status, "#" + (duty.index + 1)].filter(Boolean).join(" · ")}
          </button>
        </div>)}
      </li>)}</ol>
    </details>}
    <div className="table-scroll"><table className="people-table staffing-roster-table">
      <caption>Staffing roster by role category</caption>
      <thead><tr><th scope="col">Event</th>{displayMatrix.categories.map(({ key, name }) => <th scope="col" key={key}>{name}</th>)}</tr></thead>
      <tbody>{!noColumns && displayMatrix.rows.filter(row => !compact || !row.event.cancelledAt).map((row) => <tr key={row.event.id}>
        <th scope="row">
          <div className="event-actions">
            <button className="event-name-trigger" type="button" onClick={() => onOpenEvent(row.event)}>{row.event.title}</button>
            <LiveRunSheetShortcut event={row.event} today={today} onOpen={onOpenLiveRunSheet} />
          </div>
          <small>{[row.date, row.time, row.location].filter(Boolean).join(" · ")}</small>
          <CompareStaffingEvent event={row.event} checked={markedEvents.has(row.event.id)} onToggle={onToggleMarked} />
          {!compact && <>
          {Boolean(row.event.pastorNames?.length) && <small>Pastor · <span data-no-translate>{row.event.pastorNames?.join(", ")}</span></small>}
          {row.preaching && <small>Preaching · <span data-no-translate>{row.preaching}</span></small>}
          {row.responsible && <small>Responsible: <ResponsiblePeople people={row.people} openPerson={openPerson} /></small>}
          {row.event.cancelledAt && <small>Cancelled</small>}
          {onReviewAbsences && !row.event.cancelledAt && <RosterAbsences
            key={departmentId + ":" + row.event.id + ":" + row.event.eventDate}
            departmentId={departmentId} event={row.event} slots={[...row.roles.values()].flat()} openSlot={onOpenSlot}
            review={({ id, title, eventDate }) => onReviewAbsences({ id, title, eventDate })} />}
          </>}
        </th>
        {displayMatrix.categories.map(({ key, name }) => {
          const roles = row.roles.get(key);
          if (!roles) return <td key={key}>{emptyRoleCell(row.slotKeys, key) || "—"}</td>;
          const list = <ul>
          {roles.map((role) => <li key={role.index}><strong title={role.description}><button
            type="button" className="staffing-person-link" data-no-translate
            aria-label={[row.event.title, row.date, role.name, "#" + (role.index + 1)].join(" · ")}
            onClick={() => onOpenSlot(row.event, role.index)}>{role.name}</button></strong><small>{role.contactId && openPerson
            ? <><button className="staffing-person-link" type="button" data-no-translate onClick={() => openPerson(role.contactId!)}>{role.assignee}</button> · {role.status}</>
            : roleSummary(role)}</small>
            {overlaps?.links.get(row.event.id + ":" + role.index)?.map(({ event, index, role: otherRole }) =>
              <small key={event.id + ":" + index} className="user-access-feedback">{overlapLabel} · <button
                className="staffing-person-link" type="button" onClick={() => onOpenSlot(event, index)}>
                {[event.title, formatUserDate(event.eventDate), !event.isAllDay && event.startTime?.slice(0, 5), event.location, event.room, otherRole].filter(Boolean).join(" · ")}
              </button></small>)}
            <DutyReminderTime confirmedAt={role.confirmedReminderAt} unansweredAt={role.unansweredReminderAt} />{role.description && <small className="staffing-role-description">{role.description}</small>}</li>)}
          </ul>;
          return <td key={key}>{compact ? <details>
            <summary aria-label={[row.event.title, row.date, name, compactStatus(roles)].join(" · ")}>{compactStatus(roles)}</summary>
            {list}
          </details> : list}</td>;
        })}
      </tr>)}</tbody>
    </table></div>
    <StaffingCoverage departmentId={departmentId} onOpenCue={onOpenCue} onPendingDraft={onPendingDraft} activeRoleIds={activeRoleIds} renderPlanner={renderPlanner} matrix={coverageMatrix} onOpenSlot={onOpenSlot} onNotice={onNotice} />
  </section>;
}
