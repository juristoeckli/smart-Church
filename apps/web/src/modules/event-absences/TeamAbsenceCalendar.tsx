import { downloadServiceCsv } from "../../service-exports";
import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { getActiveLanguage, translate } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { calendarLabels } from "./team-calendar-labels";
import { absenceDayLabels, type AbsencePeriod, absenceDay, addAbsenceDays as shift } from "./absence-days";
import "./team-calendar.css";

type Calendar = {
  overnightDate?: string;
  people: { dayKeys?: Record<string, string>; conflictDayKeys?: Record<string, string>; displayName: string; categories: string[]; matchingCategories?: string[]; matchingRoles?: {category: string | null; role: string}[]; duties?: {role: string; category: string | null; assigned?: boolean; accepted: boolean}[]; absences: AbsencePeriod[] }[];
  roles?: string[]; categories: string[]; hasMore: boolean;
  conflicts?: Record<string, { role: string; category: string | null; start: string | null; end?: string; assigned?: boolean; accepted: boolean }[]>;
  conflictsTruncated?: boolean;
  absentTotal?: number;
  daily?: Record<string, number>; total?: number;
};
type OpenRole = NonNullable<import("../../module-registry").ModuleContext["onOpenEventRole"]>;
type Props = { onOpenEventRole?: OpenRole; initialDate?: string; eventId?: string; departmentId: string; timeZone: string; revision: number;
  onConflicts?: (from: string, to: string, category: string, person: string, eventOnly: boolean, dayKey?: string, role?: string, response?: string) => void };

export function dutyTime(start: string | null, end?: string | null) {
  if (!start) return translate("events.allDay");
  return end ? start + "–" + end + (end < start ? " (+1)" : "") : start;
}

function conflictDayKey(person: Calendar["people"][number], day: string) {
  return person.dayKeys?.[day] ?? person.conflictDayKeys?.[day];
}

function calendarCell(data: Calendar, person: Calendar["people"][number], day: string, time: Intl.DateTimeFormat, away: string, showConflicts: boolean) {
  const unique = absenceDayLabels(person.absences, day, time, away);
  if (data.overnightDate) {
    const next = data.overnightDate;
    for (const label of absenceDayLabels(person.absences, next, time, away)) unique.push(formatUserDate(next) + " " + label);
  }
  const key = conflictDayKey(person, day);
  const duties = (showConflicts && key ? data.conflicts?.[key] ?? [] : []).map(duty =>
    [dutyTime(duty.start, duty.end), duty.category, duty.role,
      absenceDutyLabel(duty)].filter(Boolean).join(" · "));
  return { unique, duties };
}

type ReviewConflict = (day: string, person: string, key: string, category: string, role: string, response: string) => void;

type PositionOption = { label: string; open: () => void };
type PositionLookup = (day: string, person: string, key: string, category: string, role: string, response: string, start: string | null, end?: string) => Promise<PositionOption[] | undefined>;

function usePositionPicker(onPosition: PositionLookup | undefined, cancelLookup: () => void) {
  const [picker, setPicker] = useState<{ id: string; options: PositionOption[] }>();
  function closePicker() {
    cancelLookup();
    setPicker(undefined);
  }
  function positionButton(id: string, ...args: Parameters<PositionLookup>) {
    if (!onPosition) return null;
    return <>
      <button type="button" className="button button-quiet" aria-expanded={picker?.id === id}
        onClick={async () => {
          closePicker();
          if (picker?.id === id) return;
          const options = await onPosition(...args);
          if (options) setPicker({ id, options });
        }}>
        {{ en: "Open position", de: "Dienst öffnen", fr: "Ouvrir le poste", it: "Apri incarico" }[getActiveLanguage()]}
      </button>
      {picker?.id === id && <fieldset className="conflict-position-picker">
        <legend>{{ en: "Choose a position", de: "Dienst wählen", fr: "Choisir un poste", it: "Scegli un incarico" }[getActiveLanguage()]}</legend>
        {picker.options.map((option, i) => <button type="button" key={i} className="button button-secondary"
          onClick={() => { closePicker(); option.open(); }}>{option.label}</button>)}
      </fieldset>}
    </>;
  }
  return { closePicker, positionButton };
}

function ConflictSummary({ data, dates, onReview, positionButton, closePicker, allLabel }: ReturnType<typeof usePositionPicker> & {
  data: Calendar; dates: string[]; allLabel?: string;
  onReview?: ReviewConflict;
}) {
  const [totals, setTotals] = useState(false);
  const [splitRoles, setSplitRoles] = useState(false);
  const [reportDate, setReportDate] = useState("");
  const [reportTime, setReportTime] = useState("");
  const [reportResponse, setReportResponse] = useState("");
  const [reportRole, setReportRole] = useState("");
  const [reportTeam, setReportTeam] = useState("");
  const [blocked, setBlocked] = useState(false);
  if (!data.conflicts || data.conflictsTruncated) return null;
  const [heading, noCategory] = {
    en: ["Duty conflicts on this page", "No category"],
    de: ["Dienstkonflikte auf dieser Seite", "Ohne Kategorie"],
    fr: ["Conflits de service sur cette page", "Sans catégorie"],
    it: ["Conflitti di servizio in questa pagina", "Senza categoria"],
  }[getActiveLanguage()];
  const groups = dates.flatMap(day => {
    const categories = new Map<string, { name: string; duties: { person: string; category?: string | null; key: string; role: string; start: string | null; end?: string; assigned?: boolean; accepted: boolean }[] }>();
    for (const person of data.people) {
      const key = conflictDayKey(person, day);
      if (!key) continue;
      for (const duty of data.conflicts?.[key] ?? []) {
        const name = duty.category?.trim() ?? "";
        const id = name.normalize("NFC").toLowerCase();
        const group = categories.get(id) ?? { name, duties: [] };
        group.duties.push({ ...duty, key, person: person.displayName.trim() });
        categories.set(id, group);
      }
    }
    return [...categories.values()].map(group => ({ day, ...group }));
  });
  if (!groups.length) return allLabel ? <p role="status">{allLabel} (0)</p> : null;
  const [download, print, allDates, allTeams, allowPopup, ...columns] = {
    en: ["Export conflicts", "Print conflicts", "All conflict dates", "All teams", "Allow pop-ups to print.", "Date", "Team", "Time", "Person", "Role", "Response"],
    de: ["Konflikte exportieren", "Konflikte drucken", "Alle Konflikttage", "Alle Teams", "Zum Drucken Pop-ups erlauben.", "Datum", "Team", "Zeit", "Person", "Dienst", "Antwort"],
    fr: ["Exporter les conflits", "Imprimer les conflits", "Toutes les dates", "Toutes les équipes", "Autorisez les fenêtres contextuelles pour imprimer.", "Date", "Équipe", "Heure", "Personne", "Rôle", "Réponse"],
    it: ["Esporta conflitti", "Stampa conflitti", "Tutte le date", "Tutte le squadre", "Consenti i popup per stampare.", "Data", "Squadra", "Ora", "Persona", "Ruolo", "Risposta"],
  }[getActiveLanguage()];
  const teamId = (name: string) => "team:" + name.normalize("NFC").toLowerCase();
  const teams = new Map(groups.map(group => [teamId(group.name), group.name || noCategory]));
  const days = new Set(groups.map(group => group.day));
  const allRoles = { en: "All conflict roles", de: "Alle Dienste mit Konflikten",
    fr: "Tous les rôles en conflit", it: "Tutti i ruoli in conflitto" }[getActiveLanguage()];
  const roleId = (name: string) => name.trim().normalize("NFC").toLowerCase();
  const matching = groups.filter(group => (!reportDate || group.day === reportDate) && (!reportTeam || teamId(group.name) === reportTeam));
  const roleOptions = new Map<string, { label: string; count: number }>();
  for (const group of groups) for (const duty of group.duties) {
    const id = roleId(duty.role);
    if (!roleOptions.has(id)) roleOptions.set(id, { label: duty.role, count: 0 });
  }
  for (const group of matching) for (const duty of group.duties) roleOptions.get(roleId(duty.role))!.count++;
  const byRole = reportRole ? matching.flatMap(group => {
    const duties = group.duties.filter(duty => roleId(duty.role) === reportRole);
    return duties.length ? [{ ...group, duties }] : [];
  }) : matching;
  const allTimes = { en: "All start times", de: "Alle Startzeiten", fr: "Toutes les heures de début", it: "Tutti gli orari di inizio" }[getActiveLanguage()];
  const timeLabel = (value: string) => value === "all-day" ? translate("events.allDay") : value;
  const timeCounts = new Map<string, number>();
  for (const group of byRole) for (const duty of group.duties) {
    const time = duty.start ?? "all-day";
    timeCounts.set(time, (timeCounts.get(time) ?? 0) + 1);
  }
  const byTime = !totals && reportTime ? byRole.flatMap(group => {
    const duties = group.duties.filter(duty => (duty.start ?? "all-day") === reportTime);
    return duties.length ? [{ ...group, duties }] : [];
  }) : byRole;
  const responseCounts = { accepted: 0, pending: 0, assigned: 0 };
  for (const group of byTime) for (const duty of group.duties) responseCounts[absenceDutyStatus(duty)]++;
  const visible = reportResponse ? byTime.flatMap(group => {
    const duties = group.duties.filter(duty => absenceDutyStatus(duty) === reportResponse);
    return duties.length ? [{ ...group, duties }] : [];
  }) : byTime;
  const responseTotal = responseCounts.accepted + responseCounts.pending + responseCounts.assigned;
  const count = visible.reduce((sum, group) => sum + group.duties.length, 0);
  const [totalsLabel, peopleLabel, totalLabel] = {
    en: ["Show and export totals without names", "People", "Duties"],
    de: ["Summen ohne Namen anzeigen und exportieren", "Personen", "Dienste"],
    fr: ["Afficher et exporter les totaux sans noms", "Personnes", "Services"],
    it: ["Mostra ed esporta i totali senza nomi", "Persone", "Turni"],
  }[getActiveLanguage()];
  function reportRows(printing: boolean) {
    return totals ? [
      [columns[0], columns[1], columns[4], peopleLabel, translate("events.accepted"), translate("events.awaitingResponse"), ...(responseCounts.assigned ? [assignedLabel()] : []), totalLabel],
      ...visible.flatMap(group => {
        const roles = new Map<string, { label: string; people: Set<string>; confirmed: number; assigned: number; total: number }>();
        for (const duty of group.duties) {
          const key = roleId(duty.role);
          const entry = roles.get(key) ?? { label: duty.role, people: new Set<string>(), confirmed: 0, assigned: 0, total: 0 };
          entry.people.add(duty.key);
          entry.total++;
          if (duty.accepted) entry.confirmed++;
          else if (duty.assigned) entry.assigned++;
          roles.set(key, entry);
        }
        return [...roles.values()].map(entry => [
          printing ? formatUserDate(group.day) : group.day, group.name || noCategory, entry.label, String(entry.people.size),
          String(entry.confirmed), String(entry.total - entry.confirmed - entry.assigned), ...(responseCounts.assigned ? [String(entry.assigned)] : []), String(entry.total),
        ]);
      }),
    ] : [columns, ...visible.flatMap(group => group.duties.map(duty => [
      printing ? formatUserDate(group.day) : group.day, group.name || noCategory, dutyTime(duty.start, duty.end),
      duty.person, duty.role, absenceDutyLabel(duty),
    ]))];
  }
  function report(printing: boolean, matrix = false) {
    const rows = matrix ? comparisonRows(printing) : reportRows(printing);
    if (!printing) return downloadServiceCsv("duty-conflicts-" + (matrix ? "comparison-" : totals ? "totals-" : "") + (allLabel ? "all" : "page") + "-" + (reportDate || dates[0]) + ".csv", rows);
    const popup = window.open("", "_blank", "width=1100,height=760");
    setBlocked(!popup);
    if (!popup) return;
    popup.opener = null;
    printCalendar(popup, matrix ? `${allLabel ?? heading} · ${peopleLabel} / ${totalLabel}` : allLabel ?? heading, rows);
  }
  const [headings, ...summaryRows] = totals && count ? reportRows(true) : [];
  const comparison = new Map<string, Map<string, { people: number; duties: number }>>();
  const comparisonDays = new Set<string>();
  const breakdown = new Map<string, { team: string; role: string; label: string }>();
  const splitLabel = { en: "Compare roles within teams", de: "Dienste je Team vergleichen",
    fr: "Comparer les rôles par équipe", it: "Confronta i ruoli per squadra" }[getActiveLanguage()];
  const canCompare = visible.length > 1 || (visible.length === 1 &&
    new Set(visible[0].duties.map(duty => roleId(duty.role))).size > 1);
  if (totals && canCompare) for (const group of visible) {
    const team = teamId(group.name);
    comparisonDays.add(group.day);
    const buckets = new Map<string, { people: Set<string>; duties: number }>();
    for (const duty of group.duties) {
      const role = splitRoles ? roleId(duty.role) : "";
      const id = JSON.stringify([team, role]);
      if (!comparison.has(id)) {
        comparison.set(id, new Map());
        breakdown.set(id, { team, role, label: teams.get(team) + (splitRoles ? " · " + duty.role : "") });
      }
      const cell = buckets.get(id) ?? { people: new Set<string>(), duties: 0 };
      cell.people.add(duty.key);
      cell.duties++;
      buckets.set(id, cell);
    }
    for (const [id, cell] of buckets) comparison.get(id)!.set(group.day, {
      people: cell.people.size, duties: cell.duties,
    });
  }
  const [exportComparison, printComparison] = {
    en: ["Export comparison", "Print comparison"],
    de: ["Vergleich exportieren", "Vergleich drucken"],
    fr: ["Exporter la comparaison", "Imprimer la comparaison"],
    it: ["Esporta confronto", "Stampa confronto"],
  }[getActiveLanguage()];
  const comparisonHeading = splitRoles ? columns[1] + " · " + columns[4] : columns[1];
  function comparisonRows(printing: boolean) {
    const days = [...comparisonDays];
    return [
      [comparisonHeading, totalLabel, ...days.flatMap(day => printing ? [formatUserDate(day)] :
        [day + " " + peopleLabel, day + " " + totalLabel])],
      ...[...comparison].map(([id, cells]) => [
        breakdown.get(id)!.label,
        String([...cells.values()].reduce((sum, cell) => sum + cell.duties, 0)),
        ...days.flatMap(day => {
          const cell = cells.get(day);
          if (printing) return [cell ? `${cell.people} / ${cell.duties}` : "—"];
          return [String(cell?.people ?? 0), String(cell?.duties ?? 0)];
        }),
      ]),
    ];
  }
  return <details className="team-calendar-summary" open={allLabel ? true : undefined}>
    <summary>{allLabel ?? heading} ({groups.reduce((total, group) => total + group.duties.length, 0)})</summary>
    <div className="form-actions">
      <select aria-label={allDates} value={reportDate} onChange={e => { closePicker(); setReportDate(e.target.value); }}>
        <option value="">{allDates}</option>
        {[...days].map(day => <option key={day} value={day}>{formatUserDate(day)}</option>)}
      </select>
      <select aria-label={allTeams} value={reportTeam} onChange={e => { closePicker(); setReportTeam(e.target.value); }}>
        <option value="">{allTeams}</option>
        {[...teams].map(([id, name]) => <option key={id} value={id} data-no-translate>{name}</option>)}
      </select>
      <select aria-label={allRoles} value={reportRole} onChange={e => { closePicker(); setReportRole(e.currentTarget.value); }}>
        <option value="">{allRoles}</option>
        {reportRole && !roleOptions.has(reportRole) && <option value={reportRole} disabled>— (0)</option>}
        {[...roleOptions].map(([id, option]) => <option key={id} value={id} disabled={!option.count} data-no-translate>
          {option.label} ({option.count})
        </option>)}
      </select>
      {!totals && (timeCounts.size > 1 || reportTime) && <select className="conflict-time" aria-label={allTimes} value={reportTime}
        onChange={e => { closePicker(); setReportTime(e.currentTarget.value); }}>
        <option value="">{allTimes}</option>
        {reportTime && !timeCounts.has(reportTime) && <option value={reportTime} disabled>{timeLabel(reportTime)} (0)</option>}
        {[...timeCounts.keys()].sort().map(time => <option key={time} value={time}>{timeLabel(time)} ({timeCounts.get(time)})</option>)}
      </select>}
      <select className="conflict-response" aria-label={columns[5]} value={reportResponse}
        onChange={e => { closePicker(); setReportResponse(e.currentTarget.value); }}>
        <option value="">{allResponsesLabel()} ({responseTotal})</option>
        <option value="accepted" disabled={!responseCounts.accepted}>{translate("events.accepted")} ({responseCounts.accepted})</option>
        <option value="assigned" disabled={!responseCounts.assigned}>{assignedLabel()} ({responseCounts.assigned})</option>
        <option value="pending" disabled={!responseCounts.pending}>{translate("events.awaitingResponse")} ({responseCounts.pending})</option>
      </select>
      <label><input type="checkbox" checked={totals} onChange={e => { closePicker(); setTotals(e.target.checked); }} /> {totalsLabel}{(totals || reportTime) && ` · ${allTimes}`}</label>
      <button type="button" className="button button-secondary conflict-csv" disabled={!count} onClick={() => report(false)}>{download} ({count})</button>
      <button type="button" className="button button-secondary conflict-print" disabled={!count} onClick={() => report(true)}>{print} ({count})</button>
    </div>
    {blocked && <span role="alert">{allowPopup}</span>}
    {comparison.size > 0 && <div style={{ overflowX: "auto" }}>
      <div className="form-actions">
        <label><input type="checkbox" className="comparison-roles" checked={splitRoles}
          onChange={e => { closePicker(); setSplitRoles(e.currentTarget.checked); }} /> {splitLabel}</label>
        <button type="button" className="button button-secondary comparison-csv" onClick={() => report(false, true)}>{exportComparison}</button>
        <button type="button" className="button button-secondary comparison-print" onClick={() => report(true, true)}>{printComparison}</button>
      </div>
      <table className="conflict-comparison">
        <caption>{peopleLabel} / {totalLabel}</caption>
        <thead><tr><th scope="col">{comparisonHeading}</th>
          {[...comparisonDays].map(day => <th key={day} scope="col">{formatUserDate(day)}</th>)}
        </tr></thead>
        <tbody>{[...comparison].map(([id, cells]) => <tr key={id}>
          <th scope="row" data-no-translate>{breakdown.get(id)!.label}</th>
          {[...comparisonDays].map(day => {
            const cell = cells.get(day);
            return <td key={day}>{cell ? <button type="button" className="button button-secondary"
              aria-label={`${breakdown.get(id)!.label}, ${formatUserDate(day)}, ${peopleLabel} ${cell.people}, ${totalLabel} ${cell.duties}`}
              onClick={() => {
                const row = breakdown.get(id)!;
                closePicker();
                setReportDate(day);
                setReportTeam(row.team);
                if (splitRoles) setReportRole(row.role);
              }}>
              {cell.people} / {cell.duties}
            </button> : "—"}</td>;
          })}
        </tr>)}</tbody>
      </table>
    </div>}
    {headings && <div style={{ overflowX: "auto" }}>
      <table className="conflict-totals" aria-label={allLabel ?? heading}>
        <thead><tr>{headings.map((title, i) => <th scope="col" key={i}>{title}</th>)}</tr></thead>
        <tbody data-no-translate>{summaryRows.map((row, index) => <tr key={index}>
          {row.map((value, i) => <td key={i}>{value}</td>)}
        </tr>)}</tbody>
      </table>
    </div>}
    {!totals && visible.map(({day, name, duties}) => {
      const assigned = duties.filter(duty => duty.assigned).length;
      const accepted = duties.filter(duty => duty.accepted).length;
      return <details key={JSON.stringify([day,name])}>
        <summary>{formatUserDate(day)} · <span data-no-translate>{name || noCategory}</span> · {translate("events.accepted")} ({accepted}) · {translate("events.awaitingResponse")} ({duties.length - accepted - assigned}){assigned > 0 && " · " + assignedLabel() + " (" + assigned + ")"}</summary>
        <ul>{duties.map((duty,index) => {
          const id = JSON.stringify([day, name, duty.key, index]);
          const label = [dutyTime(duty.start, duty.end), duty.person, duty.role,
            absenceDutyLabel(duty)].join(" · ");
          return <li key={index} data-no-translate>{onReview && duty.person && duty.person.length <= 120
            ? <button type="button" className="team-calendar-conflict"
                onClick={() => { closePicker(); onReview(day, duty.person, duty.key, name, duty.role, absenceDutyStatus(duty)); }}>{label}</button>
            : label}
            {duty.person && duty.person.length <= 120 && positionButton(id, day, duty.person, duty.key,
              duty.category?.trim() ?? "", duty.role, absenceDutyStatus(duty), duty.start ?? null, duty.end)}
          </li>;
        })}</ul>
      </details>;
    })}
  </details>;
}

function printCalendar(popup: Window, title: string, rows: string[][]) {
  const doc = popup.document;
  doc.title = title;
  doc.documentElement.lang = getActiveLanguage();
  const style = doc.createElement("style");
  style.textContent = `
    @page { size: landscape; margin: 12mm; }
    body { font: 10pt/1.35 system-ui, sans-serif; }
    table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    table + table { break-before: page; }
    caption { text-align: left; font-weight: bold; font-size: 14pt; padding-bottom: 8pt; }
    tr { break-inside: avoid; }
    th, td { text-align: left; vertical-align: top; padding: 4pt; border: 1px solid #aaa;
      white-space: pre-wrap; overflow-wrap: anywhere; }
    th:first-child { width: 14%; }
    th:nth-child(2) { width: 18%; }
  `;
  doc.head.append(style);
  doc.body.replaceChildren();
  for (let start = 2; start < rows[0].length; start += 7) {
    const table = doc.createElement("table");
    table.createCaption().textContent = title;
    const head = table.createTHead();
    const body = table.createTBody();
    rows.forEach((values, index) => {
      const row = (index ? body : head).insertRow();
      for (const value of [...values.slice(0, 2), ...values.slice(start, start + 7)]) {
        const cell = doc.createElement(index ? "td" : "th");
        cell.textContent = value;
        row.append(cell);
      }
    });
    doc.body.append(table);
  }
  popup.focus();
  popup.print();
}

function AbsenceTeamCounts({ people, dates, complete, onBlocked, conflicts, onReview, positionButton, closePicker }: ReturnType<typeof usePositionPicker> & {
  conflicts?: Calendar["conflicts"]; onReview?: ReviewConflict;
  people: Calendar["people"]; dates: string[]; complete: boolean; onBlocked: (value: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [heading, all, page, missing, distinct, help, print] = {
    en: ["Absences by team", "All matching people", "Current page only", "No category", "People", "Partial days count once. Each person counts once per team and day, even without a duty conflict.", "Print team counts"],
    de: ["Abwesenheiten nach Team", "Alle Treffer", "Nur aktuelle Seite", "Ohne Kategorie", "Personen", "Teiltage zählen einmal. Jede Person zählt pro Team und Tag einmal, auch ohne Dienstkonflikt.", "Teamzahlen drucken"],
    fr: ["Absences par équipe", "Tous les résultats", "Page actuelle uniquement", "Sans catégorie", "Personnes", "Chaque personne compte une fois par équipe et par jour, même pour une absence partielle ou sans conflit.", "Imprimer les totaux"],
    it: ["Assenze per gruppo", "Tutti i risultati", "Solo pagina corrente", "Senza categoria", "Persone", "Ogni persona conta una volta per gruppo e giorno, anche per assenze parziali o senza conflitti.", "Stampa i totali"],
  }[getActiveLanguage()];
  const [split, setSplit] = useState(false);
  const [roleHeading, noRole, roleHelp] = {
    en: ["Absences by team and role", "No role", "Each person counts once per role, team and day, even without a duty conflict."],
    de: ["Abwesenheiten nach Team und Rolle", "Ohne Rolle", "Jede Person zählt pro Rolle, Team und Tag einmal, auch ohne Dienstkonflikt."],
    fr: ["Absences par équipe et rôle", "Sans rôle", "Chaque personne compte une fois par rôle, équipe et jour, même sans conflit."],
    it: ["Assenze per gruppo e ruolo", "Senza ruolo", "Ogni persona conta una volta per ruolo, gruppo e giorno, anche senza conflitti."]
  }[getActiveLanguage()];
  const available = people.length > 0 && people.every(person => person.matchingRoles);
  const byRole = available && split;
  const caption = byRole ? roleHeading : heading;
  const title = caption + " · " + (complete ? all : page);
  const [selection, setSelection] = useState<{ team: string; day: string; people: Calendar["people"] }>();
  const showNames = { en: "Show names", de: "Namen anzeigen", fr: "Afficher les noms", it: "Mostra nomi" }[getActiveLanguage()];
  const groups = new Map<string, { name: string; members: Calendar["people"]; counts: number[] }>();
  if (open) for (const person of people) {
    if (!Object.keys(person.dayKeys ?? {}).length) continue;
    const teams = new Map<string, string>();
    if (byRole) {
      for (const duty of person.matchingRoles ?? []) {
        const team = duty.category?.trim().normalize("NFC") ?? "";
        const role = duty.role.trim().normalize("NFC");
        if (role) teams.set(JSON.stringify([team.toLowerCase(), role.toLowerCase()]), (team || missing) + " · " + role);
      }
    } else for (const category of person.matchingCategories ?? person.categories) {
      const name = category.trim().normalize("NFC");
      if (name) teams.set(name.toLowerCase(), name);
    }
    if (!teams.size) teams.set("", byRole ? noRole : missing);
    for (const [key, name] of teams) {
      const row = groups.get(key) ?? { name, members: [] as Calendar["people"], counts: dates.map(() => 0) };
      row.members.push(person);
      dates.forEach((day, index) => { if (person.dayKeys?.[day]) row.counts[index]++; });
      groups.set(key, row);
    }
  }
  const teams = [...groups.entries()].sort(([,a],[,b]) => a.name.localeCompare(b.name));
  const active = selection?.people === people ? groups.get(selection.team) : undefined;
  const rows = teams
    .map(([,row]) => [row.name, String(row.members.length), ...row.counts.map(String)]);
  const table = [[caption, distinct, ...dates.map(day => formatUserDate(day))], ...rows];
  return <details className="absence-team-counts" onToggle={e => { setOpen(e.currentTarget.open); if (!e.currentTarget.open) { closePicker(); setSelection(undefined); } }}>
    <summary>{title}</summary>
    {open && <>
      {available && <label><input type="checkbox" checked={split} onChange={e => {
        closePicker(); setSelection(undefined);
        setSplit(e.currentTarget.checked);
      }} /> {roleHeading}</label>}
      <p>{byRole ? roleHelp : help}</p>
      <div className="event-absence-actions">
        <button className="button button-secondary" type="button" onClick={() =>
          downloadServiceCsv((byRole ? "role-absence-counts-" : "team-absence-counts-") + (complete ? "all-" : "page-") + dates[0] + ".csv", [[title, distinct, ...dates], ...rows])}>{caption} · CSV</button>
        <button className="button button-secondary" type="button" onClick={() => {
          const popup = window.open("", "_blank", "width=1100,height=760");
          onBlocked(!popup);
          if (popup) { popup.opener = null; printCalendar(popup, title, table); }
        }}>{print}</button>
      </div>
      {active && selection && <div className="absence-team-names" role="status">
        <strong data-no-translate>{active.name} · {formatUserDate(selection.day)}</strong>
        <ul>{active.members.map((person,index) => {
          const dayKey = person.dayKeys?.[selection.day];
          if (!dayKey) return null;
          return (
          <li key={index} data-no-translate>{person.displayName}
            {onReview && person.displayName && person.displayName.length <= 120 &&
              conflicts?.[dayKey]?.map((duty, i) => {
                const team = duty.category?.trim().normalize("NFC").toLowerCase() ?? "";
                const role = duty.role.trim().normalize("NFC").toLowerCase();
                const group = byRole ? JSON.stringify([team, role]) : team;
                if (group !== selection.team) return null;
                const response = absenceDutyStatus(duty);
                const category = duty.category?.trim() ?? "";
                return <div key={i}>
                  <button type="button" className="button button-secondary" onClick={() => {
                    closePicker();
                    onReview(selection.day, person.displayName, dayKey, category, duty.role, response);
                  }}>
                    {[dutyTime(duty.start, duty.end), duty.role,
                      absenceDutyLabel(duty)].join(" · ")}
                  </button>
                  {positionButton(JSON.stringify(["names", selection.day, dayKey, selection.team, i]),
                    selection.day, person.displayName, dayKey, category, duty.role, response, duty.start ?? null, duty.end)}
                </div>;
              })}
          </li>);
        })}</ul>
      </div>}
      <div style={{ overflowX: "auto" }}><table>
        <thead><tr>{table[0].map((cell,i) => <th key={i} scope="col">{cell}</th>)}</tr></thead>
        <tbody>{rows.map(([name,...values],i) => <tr key={i}><th scope="row" data-no-translate>{name}</th>
          {values.map((value,j) => {
            const day = dates[j - 1];
            const team = teams[i][0];
            const selected = active === teams[i][1] && selection?.day === day;
            return <td key={j}>{day && Number(value) > 0 ? <button type="button" className="staffing-person-link"
              aria-label={[showNames, name, formatUserDate(day), value].join(" · ")} aria-expanded={selected}
              onClick={() => { closePicker(); setSelection(selected ? undefined : { team, day, people }); }}>{value}</button> : value}</td>;
          })}</tr>)}</tbody>
      </table></div>
    </>}
  </details>;
}

function CalendarExport({ departmentId, parameters, dates, time, expected, showConflicts, current, onReview, onOpenEventRole }: {
  onOpenEventRole?: OpenRole;
  current: Calendar; onReview?: ReviewConflict;
  departmentId: string; parameters: string; dates: string[]; time: Intl.DateTimeFormat; expected: number; showConflicts: boolean;
}) {
  const language = getActiveLanguage();
  const t = calendarLabels[language];
  const lookup = useRef<AbortController | null>(null);
  useEffect(() => () => lookup.current?.abort(), [current, parameters]);
  async function openPosition(day: string, person: string, key: string, category: string, role: string, response: string, start: string | null, end?: string) {
    lookup.current?.abort();
    const controller = lookup.current = new AbortController();
    const eventId = new URLSearchParams(parameters).get("eventId");
    const query = new URLSearchParams({ from: day, to: day, calendar: "true", dayKey: key, role, response, page: "1",
      ...(eventId ? { eventId } : {}), ...(category ? { category } : {}) });
    try {
      const rows = [];
      const seen = new Set<string>();
      // Only offer a direct jump once the day’s lookup is complete. Fall back to
      // the paged review on repeated rows, an incomplete response or a large day.
      for (let page = 1; page <= 20; page++) {
        query.set("page", String(page));
        const result = await fetch(`/api/modules/event-absences/role-conflicts?${query}`, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        const more = result.headers.get("x-smart-church-has-more");
        if (!result.ok || (more !== "true" && more !== "false")) break;
        const batch = await result.json();
        if (controller.signal.aborted) return;
        if (!Array.isArray(batch) || !batch.length) break;
        for (const row of batch) {
          if (!row?.eventId || !Number.isInteger(row.roleNumber) || row.roleNumber < 1) throw new Error("Invalid conflict position");
          const identity = JSON.stringify([row.eventId, row.roleNumber]);
          if (seen.has(identity)) throw new Error("Repeated conflict position");
          seen.add(identity);
          rows.push(row);
        }
        if (more === "true") continue;
        const matches = rows.filter(row => row.role === role && (row.category?.trim() ?? "") === category
          && (row.startTime ?? null) === start && (end === undefined || row.endTime === end) && row.responseStatus === response
          && (!eventId || eventId === row.eventId));
        if (matches.length > 1 && matches.every(row => row.eventId && row.eventTitle && row.eventDate &&
            row.contactId && Number.isInteger(row.roleNumber) && row.roleNumber > 0)) {
          const options = matches.map(row => ({
            label: [formatUserDate(row.eventDate), dutyTime(row.startTime, row.endTime), row.eventTitle,
              row.location, row.room, role + " #" + row.roleNumber].filter(Boolean).join(" · "),
            open: () => onOpenEventRole?.(row.eventId, { roleNumber: row.roleNumber, role, contactId: row.contactId,
              conflict: { category, response, eventDate: row.eventDate, start, end: row.endTime } }),
          }));
          if (new Set(options.map(option => option.label)).size === options.length) return options;
        }
        const match = matches[0];
        if (matches.length === 1 && match.eventId && match.eventDate && match.contactId && Number.isInteger(match.roleNumber) && match.roleNumber > 0) {
          onOpenEventRole?.(match.eventId, { roleNumber: match.roleNumber, role, contactId: match.contactId,
            conflict: { category, response, eventDate: match.eventDate, start, end: match.endTime } });
          return;
        }
        break;
      }
    } catch {
      // The conflict panel handles errors and retries using the same filters.
    }
    if (!controller.signal.aborted) onReview?.(day, person, key, category, role, response);
  }
  const positionPicker = usePositionPicker(onOpenEventRole && onReview ? openPosition : undefined, () => lookup.current?.abort());
  const [label, cancel, failed] = {
    en: ["Export all matching people", "Cancel export", "Export incomplete. Refresh the calendar and try again."],
    de: ["Alle Treffer exportieren", "Export abbrechen", "Export unvollständig. Kalender aktualisieren und erneut versuchen."],
    fr: ["Exporter tous les résultats", "Annuler l’export", "Export incomplet. Actualisez le calendrier et réessayez."],
    it: ["Esporta tutti i risultati", "Annulla esportazione", "Esportazione incompleta. Aggiorna il calendario e riprova."],
  }[language];
  const active = useRef<AbortController | null>(null);
  useEffect(() => () => active.current?.abort(), []);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const printLabel = { en: "Print all matching people", de: "Alle Treffer drucken",
    fr: "Imprimer tous les résultats", it: "Stampa tutti i risultati" }[language];
  const [blocked, setBlocked] = useState(false);
  const [combined, setCombined] = useState<Calendar>();
  useEffect(() => () => lookup.current?.abort(), [combined]);
  const [reviewing, setReviewing] = useState(false);
  const [allLabel, stopReview, reviewFailed, reset] = {
    en: ["Duty conflicts across all pages", "Cancel review", "Incomplete conflict data. Refresh or narrow the date range.", "Show current page only"],
    de: ["Dienstkonflikte auf allen Seiten", "Prüfung abbrechen", "Unvollständige Konfliktdaten. Aktualisieren oder Zeitraum verkürzen.", "Nur aktuelle Seite anzeigen"],
    fr: ["Conflits sur toutes les pages", "Annuler la vérification", "Données incomplètes. Actualisez ou réduisez la période.", "Page actuelle uniquement"],
    it: ["Conflitti in tutte le pagine", "Annulla verifica", "Dati incompleti. Aggiorna o riduci il periodo.", "Mostra solo la pagina corrente"],
  }[language];
  async function download(print = false, review = false) {
    if (active.current) return;
    setReviewing(review);
    setError(false);
    const popup = print ? window.open("", "_blank", "width=1100,height=760") : null;
    setBlocked(print && !popup);
    if (print && !popup) return;
    if (popup) {
      popup.opener = null;
      popup.document.body.textContent = t.title + " …";
    }
    const controller = new AbortController();
    active.current = controller;
    controller.signal.addEventListener("abort", () => popup?.close(), { once: true });
    setProgress(0);
    try {
      const query = new URLSearchParams(parameters);
      const lines = [[t.person, t.category, ...dates]];
      const seen = new Set<string>();
      const people: Calendar["people"] = [];
      const conflicts: NonNullable<Calendar["conflicts"]> = Object.create(null);
      let count = 0;
      for (let page = 1; ; page++) {
        query.set("page", String(page));
        const response = await fetch("/api/modules/event-absences/team-calendar?" + query, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as Calendar;
        if (controller.signal.aborted || popup?.closed) return;
        const day = query.get("awayOn");
        if ((day ? data.daily?.[day] : data.total) !== expected || !data.people.length ||
          (showConflicts && (data.conflictsTruncated || !data.conflicts))) throw new Error();
        for (const person of data.people) {
          const keys = Object.values({ ...person.conflictDayKeys, ...person.dayKeys });
          if (!keys.length || keys.some(key => seen.has(key))) throw new Error();
          count++;
          keys.forEach(key => seen.add(key));
          if (review) {
            for (const key of keys) if (data.conflicts?.[key]?.length) conflicts[key] = data.conflicts[key];
            people.push(person);
            continue;
          }
          const roles = person.duties?.length ? person.duties.map(duty =>
            [duty.category, duty.role, absenceDutyLabel(duty)].filter(Boolean).join(" · "))
            : person.categories;
          const cells = dates.map(date => {
            const { unique, duties } = calendarCell(data, person, date, time, t.away, showConflicts);
            return [...unique, ...duties.map(duty => "⚠ " + duty)].join("\n");
          });
          lines.push([person.displayName, roles.join(", "), ...cells]);
        }
        setProgress(count);
        if (!data.hasMore) break;
        if (count >= expected) throw new Error();
      }
      if (count !== expected) throw new Error();
      if (review) {
        positionPicker.closePicker();
        setCombined({ people, conflicts, categories: current.categories, hasMore: false });
        return;
      }
      if (popup) return printCalendar(popup, t.title, lines);
      downloadServiceCsv("team-absences-" + dates[0] + "-" + dates[dates.length - 1] + ".csv", lines);
    } catch {
      popup?.close();
      if (!controller.signal.aborted) setError(true);
    } finally {
      if (active.current === controller) { active.current = null; setProgress(null); }
    }
  }
  return <><div className="event-absence-actions">
    {blocked && <span role="alert">{{ en: "Allow pop-ups to print.", de: "Zum Drucken Pop-ups erlauben.",
      fr: "Autorisez les fenêtres contextuelles pour imprimer.", it: "Consenti le finestre a comparsa per stampare." }[language]}</span>}
    {progress === null ? <>
      <button type="button" className="button button-secondary" onClick={() => download()}>{label} · CSV ({expected})</button>
      <button type="button" className="button button-secondary" onClick={() => download(true)}>{printLabel} ({expected})</button>
      {expected > current.people.length && <button type="button" className="button button-secondary"
        onClick={() => { positionPicker.closePicker(); combined ? setCombined(undefined) : void download(false, true); }}>{combined ? reset : showConflicts ? allLabel : ({
          en: "Compare absences across all pages", de: "Abwesenheiten aller Seiten vergleichen",
          fr: "Comparer les absences de toutes les pages", it: "Confronta le assenze di tutte le pagine",
        })[language]}</button>}
    </>
      : <button type="button" className="button button-secondary" onClick={() => active.current?.abort()}>{reviewing ? stopReview : cancel} ({progress}/{expected})</button>}
    {error && <span role="alert">{reviewing && showConflicts ? reviewFailed : failed}</span>}
  </div>
    {(combined ?? current).people.every(person => person.dayKeys) &&
      (combined ?? current).people.some(person => Object.keys(person.dayKeys ?? {}).length > 0) && <AbsenceTeamCounts {...positionPicker}
      conflicts={showConflicts ? (combined ?? current).conflicts : undefined} onReview={onReview}
      people={(combined ?? current).people} dates={dates} complete={Boolean(combined) || current.people.length === expected} onBlocked={setBlocked} />}
    {showConflicts && <ConflictSummary key={combined ? "all" : "page"} data={combined ?? current} dates={dates}
      allLabel={combined ? allLabel : undefined} {...positionPicker} onReview={onReview} />}
  </>;
}

function allResponsesLabel() {
  return { en: "All responses", de: "Alle Antworten", fr: "Toutes les réponses", it: "Tutte le risposte" }[getActiveLanguage()];
}

function assignedLabel() {
  return { en: "Assigned without response", de: "Eingeteilt ohne Antwort", fr: "Affecté sans réponse", it: "Assegnato senza risposta" }[getActiveLanguage()];
}

type AbsenceDutyResponse = { accepted: boolean; assigned?: boolean };
function absenceDutyStatus(duty: AbsenceDutyResponse) {
  return duty.accepted ? "accepted" : duty.assigned ? "assigned" : "pending";
}

function absenceDutyLabel(duty: AbsenceDutyResponse) {
  return duty.assigned ? assignedLabel() : translate(duty.accepted ? "events.accepted" : "events.awaitingResponse");
}

export function DutyResponseFilter({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const language = getActiveLanguage();
  return <label>{{ en: "Duty response", de: "Dienstantwort", fr: "Réponse au service", it: "Risposta al servizio" }[language]}
    <select value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{allResponsesLabel()}</option>
      <option value="accepted">{translate("events.accepted")}</option>
      <option value="assigned">{assignedLabel()}</option>
      <option value="pending">{translate("events.awaitingResponse")}</option>
    </select>
  </label>;
}

export function TeamAbsenceCalendar(props: Props) {
  const [open, setOpen] = useState(Boolean(props.initialDate));
  return <details className="event-absences-panel team-calendar" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{calendarLabels[getActiveLanguage()].title}</summary>
    {open && <CalendarBody {...props} />}
  </details>;
}

function CalendarBody({ initialDate, eventId, departmentId, timeZone, revision, onConflicts, onOpenEventRole }: Props) {
  const language = getActiveLanguage();
  const t = calendarLabels[language];
  const summary = {
    en: ["People absent during this period", "Daily counts include partial days and all matching pages."],
    de: ["Abwesende Personen im Zeitraum", "Die Tageszahlen umfassen auch stundenweise Abwesenheiten und alle Ergebnisseiten."],
    fr: ["Personnes absentes sur la période", "Les totaux quotidiens incluent les absences partielles et toutes les pages de résultats."],
    it: ["Persone assenti nel periodo", "I totali giornalieri includono le assenze parziali e tutte le pagine dei risultati."],
  }[language];
  const searchDuty = {
    en: "Search duty conflicts by name and date", de: "Dienstkonflikte nach Name und Datum suchen",
    fr: "Rechercher les conflits par nom et date", it: "Cerca conflitti per nome e data",
  }[language];
  const today = absenceDay(timeZone);
  const [showConflicts, setShowConflicts] = useState(false);
  const [conflictLabel, unavailable] = {
    en: ["Show duty conflicts", "Conflict details unavailable. Try a narrower date range."],
    de: ["Dienstkonflikte anzeigen", "Konfliktdetails nicht verfügbar. Wähle einen kürzeren Zeitraum."],
    fr: ["Afficher les conflits de service", "Détails indisponibles. Réduisez la période."],
    it: ["Mostra conflitti di servizio", "Dettagli non disponibili. Riduci il periodo."],
  }[language];
  const [overlaps, setOverlaps] = useState(true);
  const [eventOnly, setEventOnly] = useState(Boolean(eventId));
  const [from, setFrom] = useState(initialDate ?? today);
  const [days, setDays] = useState(initialDate ? 1 : 7);
  const [awayOn, setAwayOn] = useState("");
  const allDays = { en: "Show all days", de: "Alle Tage anzeigen", fr: "Afficher tous les jours", it: "Mostra tutti i giorni" }[language];
  const [page, setPage] = useState(1);
  const [responseFilter, setResponseFilter] = useState("");
  const [role, setRole] = useState("");
  const [category, setCategory] = useState("");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<{ key: string; data?: Calendar }>();
  const dates = Array.from({ length: days }, (_, i) => shift(from, i));
  const to = dates[days - 1];
  const parameters = new URLSearchParams({ from, to, ...(showConflicts ? { conflicts: "true" } : {}), ...(eventOnly && eventId ? { eventId, ...(overlaps && days === 1 ? { overlaps: "true" } : {}) } : {}), page: String(page), ...(awayOn ? { awayOn } : {}), ...(responseFilter ? { response: responseFilter } : {}), ...(role ? { role } : {}), ...(category ? { category } : {}), ...(query ? { q: query } : {}) }).toString();
  const key = JSON.stringify([departmentId, parameters, revision, retry]);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/modules/event-absences/team-calendar?" + parameters, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const data = await response.json() as Calendar;
        if (!Array.isArray(data.people) || !Array.isArray(data.categories)) throw new Error();
        if (!controller.signal.aborted) setResult({ key, data });
      } catch {
        if (!controller.signal.aborted) setResult({ key });
      }
    }
    void load();
    return () => controller.abort();
  }, [departmentId, key, parameters]);
  const ready = result?.key === key;
  const data = ready ? result?.data : undefined;
  const weekday = new Intl.DateTimeFormat(language, { weekday: "short", timeZone: "UTC" });
  const time = new Intl.DateTimeFormat(language, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  function move(date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date < "0001-01-01" || date > "9999-12-01") return;
    if (date !== initialDate) setEventOnly(false);
    setFrom(date);
    setAwayOn("");
    setPage(1);
  }

  return <>
    <p>{t.help}</p>
    <form className="event-absences-range" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setPage(1); }}>
      {eventId && <label><input type="checkbox" checked={eventOnly} onChange={e => {
        setEventOnly(e.target.checked); setPage(1); setAwayOn(""); setCategory("");
        if (e.target.checked && initialDate) { setFrom(initialDate); setDays(1); }
      }} />{{en:"Only volunteers assigned to this event", de:"Nur Mitarbeitende dieses Anlasses",
        fr:"Uniquement les bénévoles affectés à cet événement", it:"Solo volontari assegnati a questo evento"}[language]}</label>}
      {eventOnly && days === 1 && <label><input type="checkbox" checked={overlaps}
        onChange={e => { setOverlaps(e.target.checked); setPage(1); setAwayOn(""); }} />
        {{en:"Overlaps service time", de:"Überschneidung mit der Anlasszeit",
          fr:"Pendant l’événement", it:"Durante l’evento"}[language]}</label>}
      <label>{t.from}<input type="date" value={from} max="9999-12-01" onChange={event => move(event.target.value)} /></label>
      <label>{t.period}<select value={days} onChange={event => { setDays(Number(event.target.value)); setAwayOn(""); setPage(1); }}>
        {[1,7,14,31].map(value => <option key={value}>{value}</option>)}
      </select></label>
      <label>{t.category}<select value={category} onChange={event => { setCategory(event.target.value); setRole(""); setPage(1); }}>
        <option value="">{t.all}</option>
        {[...new Set([...(data?.categories ?? []), category])].filter(Boolean).map(name =>
          <option key={name} data-no-translate value={name}>{name}</option>)}
      </select></label>
      <label>{{en:"Staff role", de:"Dienst", fr:"Rôle", it:"Ruolo"}[language]}
        <select value={role} onChange={event => { setRole(event.target.value); setPage(1); }}>
          <option value="">{t.all}</option>
          {[...new Set([...(data?.roles ?? []), role])].filter(Boolean).map(name =>
            <option key={name} data-no-translate value={name}>{name}</option>)}
        </select>
      </label>
      <label><input type="checkbox" checked={showConflicts} onChange={e => setShowConflicts(e.target.checked)} />
        {conflictLabel}</label>
      <DutyResponseFilter value={responseFilter} onChange={next => { setResponseFilter(next); setPage(1); }} />
      <label>{t.person}<input type="search" value={search} maxLength={80} onChange={event => setSearch(event.target.value)} /></label>
      <button className="button button-secondary" type="submit">{t.apply}</button>
    </form>
    <div className="event-absence-actions">
      <button className="button button-secondary" type="button" aria-label={t.earlier} onClick={() => move(shift(from,-days))}><ChevronLeft size={16} /></button>
      <button className="button button-secondary" type="button" onClick={() => move(today)}>{t.today}</button>
      <button className="button button-secondary" type="button" aria-label={t.later} onClick={() => move(shift(from,days))}><ChevronRight size={16} /></button>
      <strong>{formatUserDate(from)} – {formatUserDate(to)}</strong><small>{timeZone}</small>
      {onConflicts && !!data?.people.length && <button type="button" className="button button-secondary"
        onClick={() => onConflicts(awayOn || from, awayOn || to, category, query, eventOnly, undefined, role, responseFilter)}>
        {{ en: "View duty conflicts", de: "Dienstkonflikte anzeigen", fr: "Voir les conflits de service", it: "Mostra conflitti di servizio" }[language]}
      </button>}
    </div>
    {awayOn && <div className="event-absence-actions">
      <strong>{t.away} · {formatUserDate(awayOn)}{data?.daily && " · " + (data.daily[awayOn] ?? 0)}</strong>
      <button type="button" className="button button-secondary" onClick={() => { setAwayOn(""); setPage(1); }}>{allDays}</button>
    </div>}
    {data && data.people.length > 0 && <CalendarExport onOpenEventRole={onOpenEventRole} key={key} departmentId={departmentId} parameters={parameters}
      dates={dates} time={time} expected={(awayOn ? data.daily?.[awayOn] : data.total) ?? 0} showConflicts={showConflicts} current={data}
      onReview={onConflicts && ((day, person, key, group, duty, response) =>
        onConflicts(day, day, group || category, person, eventOnly, key, duty, response))} />}
    {showConflicts && data && (data.conflictsTruncated || (data.people.length > 0 && !data.conflicts))
      ? <p role="alert">{unavailable}</p> : null}
    {!ready ? <p role="status">{t.loading}</p> : !data ? <p role="alert">{t.failed} <button type="button" className="button button-secondary"
      onClick={() => setRetry(value => value + 1)}>{t.retry}</button></p> :
      !data.people.length ? <p role="status">{t.empty}</p> :
        <div className="event-conflict-table-wrap" tabIndex={0} role="region" aria-label={t.title}>
          <table>
            {data.total !== undefined && <caption>{summary[0]} · {data.absentTotal ?? data.total}. {summary[1]}
              {data.absentTotal !== undefined && <> {({
                en: "Additional people with overnight conflicts outside this period",
                de: "Weitere Personen mit nächtlichen Dienstkonflikten nach diesem Zeitraum",
                fr: "Personnes supplémentaires avec des conflits de nuit après cette période",
                it: "Altre persone con conflitti notturni dopo questo periodo",
              })[language]} · {data.total - data.absentTotal}</>}
            </caption>}
            <thead><tr><th scope="col">{t.person}</th>{dates.map(day =>
            <th key={day} scope="col" aria-current={day === today ? "date" : undefined}>{weekday.format(new Date(day))}<br/>{formatUserDate(day)}
              {data.daily && <small><button type="button" className="button button-secondary"
                aria-label={t.away + " · " + formatUserDate(day) + " · " + (data.daily[day] ?? 0)}
                disabled={!data.daily[day]} aria-pressed={day === awayOn}
                onClick={() => { setAwayOn(day === awayOn ? "" : day); setPage(1); }}>
                {t.away} · {data.daily[day] ?? 0}</button></small>}</th>)}</tr></thead>
            <tbody>{data.people.map((person,index) => <tr key={index}>
              <th scope="row" data-no-translate>{person.displayName}
                {person.duties?.length ? person.duties.map((duty, slot) => <small key={slot}>
                  {[duty.category, duty.role, absenceDutyLabel(duty)].filter(Boolean).join(" · ")}
                </small>) : <small>{person.categories.join(", ")}</small>}
              </th>
              {dates.map(day => {
                const { unique, duties } = calendarCell(data, person, day, time, t.away, showConflicts);
                const content = <>{unique.map(label => <span key={label}>{label}</span>)}
                  {duties.map((duty, index) => <small key={index} data-no-translate>⚠ {duty}</small>)}</>;
                const personName = person.displayName.trim();
                return <td key={day}>{onConflicts && (unique.length > 0 || duties.length > 0) && personName && personName.length <= 120
                  ? <button type="button" className="team-calendar-conflict" title={searchDuty}
                      aria-label={[searchDuty, personName, formatUserDate(day), ...unique, ...duties].join(" · ")}
                      onClick={() => onConflicts(day, day, category, personName, eventOnly, conflictDayKey(person, day), role, responseFilter)}>{content}</button>
                  : content}</td>;
              })}
            </tr>)}</tbody>
          </table>
        </div>}
    {(page > 1 || data?.hasMore) && <nav className="event-absence-actions" aria-label={t.title}>
      <button className="button button-secondary" type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>{t.previous}</button>
      <span>{page}</span>
      <button className="button button-secondary" type="button" disabled={!data?.hasMore} onClick={() => setPage(page + 1)}>{t.next}</button>
    </nav>}
  </>;
}
