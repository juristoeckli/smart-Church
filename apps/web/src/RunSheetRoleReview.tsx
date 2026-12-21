import { useState } from "react";
import { serviceRoleSlotLimit, type ServicePosition, type ServiceEvent } from "@smart-church/contracts";
import { downloadServiceCsv, printHtml } from "./service-exports";
import { roleKey } from "./service-plan-responsibility-ui";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";
import { existingRoleAlternatives, runSheetRoleGaps, runSheetVacancy } from "./MissingRunSheetRoles";
import { scheduledRoleCues } from "./RunSheetStaffing";
import { getActiveLanguage } from "./i18n";
import type { OpenRosterCue } from "./StaffingCoverage";

function localVacancyLabel() {
  return {
    en: "Event-only position", de: "Position nur für diesen Anlass",
    fr: "Poste pour cet événement uniquement", it: "Posizione solo per questo evento",
  }[getActiveLanguage()];
}

function alternativesLabel() {
  return {
    en: "Possible existing positions", de: "Mögliche vorhandene Positionen",
    fr: "Postes existants possibles", it: "Possibili posizioni esistenti",
  }[getActiveLanguage()];
}

type DraftRole = { alternatives: string[]; key: string; name: string; matches: ServiceStaffingRole[] };

function VacancyBatch({ event, label, roles, onEdit }: {
  event: ServiceEvent; label: string; roles: DraftRole[];
  onEdit: (event: ServiceEvent, draft: ServicePosition[]) => void;
}) {
  const [choices, setChoices] = useState(new Map<string, string>());
  const [heading, skip, unique, review, limit, clear] = {
    en: ["Prepare vacancies", "Skip", "Select unique matches", "Review in editor", "Available positions", "Clear choices"],
    de: ["Freie Positionen vorbereiten", "Auslassen", "Eindeutige Treffer wählen", "Im Editor prüfen", "Verfügbare Plätze", "Auswahl löschen"],
    fr: ["Préparer les postes vacants", "Ignorer", "Sélectionner les correspondances uniques", "Vérifier dans l’éditeur", "Places disponibles", "Effacer les choix"],
    it: ["Prepara posti vacanti", "Salta", "Seleziona corrispondenze univoche", "Verifica nell’editor", "Posti disponibili", "Cancella scelte"],
  }[getActiveLanguage()];
  const remaining = Math.max(0, serviceRoleSlotLimit - (event.positions?.length ?? 0));
  const vacancies = roles.flatMap(({ name, matches, key }) => {
    if (!matches.length && choices.get(key) === "local") return [runSheetVacancy(name)];
    const entry = matches.find(option => option.id === choices.get(key));
    return entry ? [runSheetVacancy(name, entry)] : [];
  });
  return <details className="roster-vacancy-batch">
    <summary>{heading} · <bdi data-no-translate>{label}</bdi> ({vacancies.length}/{roles.length})</summary>
    <button type="button" className="button button-secondary" disabled={!roles.some(row => !row.alternatives.length && row.matches.length === 1)}
      onClick={() => {
        const next = new Map(choices);
        for (const row of roles) if (!row.alternatives.length && row.matches.length === 1) next.set(row.key, row.matches[0].id);
        setChoices(next);
      }}>{unique}</button>
    <button type="button" className="button button-secondary" disabled={!choices.size} onClick={() => setChoices(new Map())}>{clear}</button>
    {roles.map(row => <label key={row.key}><bdi data-no-translate>{row.name}</bdi>
      {row.alternatives.length > 0 && <small>{alternativesLabel()} · <bdi data-no-translate>{row.alternatives.join(", ")}</bdi></small>}
      <select value={choices.get(row.key) ?? ""} onChange={e => {
        const next = new Map(choices);
        if (e.target.value) next.set(row.key, e.target.value);
        else next.delete(row.key);
        setChoices(next);
      }}>
        <option value="">{skip}</option>
        {!row.matches.length && <option value="local">{localVacancyLabel()}</option>}
        {row.matches.map(entry => <option key={entry.id} value={entry.id} data-no-translate>
          {[entry.category, entry.name].filter(Boolean).join(" · ")}
        </option>)}
      </select>
    </label>)}
    <p role="status">{limit} · {remaining}</p>
    <button type="button" className="button button-primary" disabled={!vacancies.length || vacancies.length > remaining}
      onClick={() => onEdit(event, [...(event.positions ?? []), ...vacancies])}>{review} ({vacancies.length})</button>
  </details>;
}

export function RunSheetRoleReview({ events, formatDate, formatTime = event => event.startTime, onOpenCue, onOpenSlot, onEdit, catalog }: {
  catalog: { roles: ServiceStaffingRole[]; loading: boolean; error: unknown };
  events: ServiceEvent[];
  formatDate: (date: string) => string;
  formatTime?: (event: ServiceEvent) => string;
  onOpenCue: OpenRosterCue;
  onOpenSlot?: (event: ServiceEvent, index: number, trigger: HTMLButtonElement) => void;
  onEdit: (event: ServiceEvent, draft?: ServicePosition[]) => void;
}) {
  const [onlyAlternatives, setOnlyAlternatives] = useState(false);
  const [team, setTeam] = useState("");
  const [teamLabel, allTeams, uncategorized] = {
    en: ["Catalog team", "All catalog teams", "No category"],
    de: ["Katalogteam", "Alle Katalogteams", "Ohne Kategorie"],
    fr: ["Équipe du catalogue", "Toutes les équipes du catalogue", "Sans catégorie"],
    it: ["Squadra del catalogo", "Tutte le squadre del catalogo", "Senza categoria"],
  }[getActiveLanguage()];
  const [printBlocked, setPrintBlocked] = useState(false);
  const [printLabel, popupHelp] = {
    en: ["Print missing roles", "Allow pop-ups to print missing roles."],
    de: ["Fehlende Dienste drucken", "Zum Drucken bitte Pop-ups erlauben."],
    fr: ["Imprimer les rôles manquants", "Autorisez les fenêtres contextuelles pour imprimer."],
    it: ["Stampa ruoli mancanti", "Consenti le finestre a comparsa per stampare."],
  }[getActiveLanguage()];
  const [eventId, setEventId] = useState("");
  const [allEvents, unavailable, timeColumn, roomColumn] = {
    en: ["All events", "No longer available", "Time", "Room"],
    de: ["Alle Anlässe", "Nicht mehr verfügbar", "Zeit", "Raum"],
    fr: ["Tous les événements", "Indisponible", "Heure", "Salle"],
    it: ["Tutti gli eventi", "Non più disponibile", "Ora", "Sala"],
  }[getActiveLanguage()];
  const [role, setRole] = useState("");
  const [source, setSource] = useState("");
  const [match, setMatch] = useState("");
  const [anyMatch, noMatch, singleMatch, ambiguous, catalogUnavailable] = {
    en: ["All catalog results", "No active match", "One active match", "Multiple active matches", "Catalog unavailable"],
    de: ["Alle Katalogergebnisse", "Kein aktiver Treffer", "Ein aktiver Treffer", "Mehrere aktive Treffer", "Katalog nicht verfügbar"],
    fr: ["Tous les résultats", "Aucune correspondance active", "Une correspondance active", "Plusieurs correspondances actives", "Catalogue indisponible"],
    it: ["Tutti i risultati", "Nessuna corrispondenza attiva", "Una corrispondenza attiva", "Più corrispondenze attive", "Catalogo non disponibile"],
  }[getActiveLanguage()];
  const [allSources, download, ...columns] = {
    en: ["All sources", "Export missing roles", "Source", "Date", "Event", "Location", "Role", "Run-sheet item", "Catalog matches"],
    de: ["Alle Quellen", "Fehlende Dienste exportieren", "Quelle", "Datum", "Anlass", "Ort", "Dienst", "Ablaufpunkt", "Katalogtreffer"],
    fr: ["Toutes les sources", "Exporter les rôles manquants", "Source", "Date", "Événement", "Lieu", "Rôle", "Élément du déroulé", "Correspondances du catalogue"],
    it: ["Tutte le fonti", "Esporta ruoli mancanti", "Fonte", "Data", "Evento", "Luogo", "Ruolo", "Voce della scaletta", "Corrispondenze nel catalogo"],
  }[getActiveLanguage()];
  const [heading, all, edit, imported] = {
    en: ["Run-sheet roles without a position", "All missing roles", "Edit positions", "Imported event"],
    de: ["Ablaufdienste ohne Position", "Alle fehlenden Dienste", "Positionen bearbeiten", "Importierter Anlass"],
    fr: ["Rôles du déroulé sans poste", "Tous les rôles manquants", "Modifier les postes", "Événement importé"],
    it: ["Ruoli della scaletta senza posizione", "Tutti i ruoli mancanti", "Modifica posizioni", "Evento importato"],
  }[getActiveLanguage()];
  const draftLabel = {
    en: "Review new vacancy", de: "Neue freie Position prüfen",
    fr: "Vérifier le nouveau poste vacant", it: "Verifica il nuovo posto vacante",
  }[getActiveLanguage()];
  const teams = new Map<string, string>();
  const teamByRole = new Map<string, Set<string>>();
  const catalogByName = new Map<string, ServiceStaffingRole[]>();
  if (!catalog.loading && !catalog.error) for (const entry of catalog.roles) {
    if (entry.archivedAt) continue;
    const key = roleKey(entry.name);
    const category = entry.category?.trim() ?? "";
    const teamKey = "team:" + roleKey(category);
    teams.set(teamKey, category || uncategorized);
    const assignedTeams = teamByRole.get(key) ?? new Set<string>();
    assignedTeams.add(teamKey);
    teamByRole.set(key, assignedTeams);
    if (team && team !== teamKey) continue;
    const matches = catalogByName.get(key) ?? [];
    matches.push(entry);
    catalogByName.set(key, matches);
  }
  const roles = new Map<string, string>();
  const rows = events.flatMap(event => {
    if (event.cancelledAt || !event.timePlan?.length) return [];
    const { existing, missing } = runSheetRoleGaps(event.timePlan, event.positions ?? []);
    if (!missing.size) return [];
    const schedule = scheduledRoleCues(event);
    return [...missing].map(([key, { name }]) => {
      roles.set(key, name);
      const aliases = new Set(existingRoleAlternatives(key, existing).map(roleKey));
      const slots = aliases.size ? (event.positions ?? []).flatMap((position, index) =>
        aliases.has(roleKey(position.name))
          ? [{ index, label: ["#" + (index + 1), position.category?.trim(), position.name.trim()].filter(Boolean).join(" · ") }]
          : []) : [];
      return { event, key, name, slots, alternatives: slots.map(slot => slot.label), cues: schedule(name) };
    });
  });
  if (!rows.length) return null;
  const eventLabel = (event: ServiceEvent) =>
    [formatDate(event.eventDate), formatTime(event), event.title, event.location, event.room].filter(Boolean).join(" · ");
  const sourceName = (event: ServiceEvent) => event.importedFrom === "churchtools" ? "ChurchTools"
    : event.importedFrom === "elvanto" ? "Elvanto" : "Smart-Church";
  const sources = new Set(rows.map(row => sourceName(row.event)));
  const scoped = rows.filter(row => (!role || row.key === role) && (!source || sourceName(row.event) === source));
  const possible = scoped.filter(row => row.alternatives.length);
  const bySource = onlyAlternatives ? possible : scoped;
  const teamCounts = new Map<string, number>();
  for (const row of bySource) {
    for (const key of teamByRole.get(row.key) ?? []) teamCounts.set(key, (teamCounts.get(key) ?? 0) + 1);
  }
  const filtered = team ? bySource.filter(row => catalogByName.has(row.key)) : bySource;
  const services = new Map(filtered.map(({ event }) => [event.id, event]));
  const candidates = filtered.filter(row => !eventId || row.event.id === eventId);
  const catalogReady = !catalog.loading && !catalog.error;
  function matchType(key: string) {
    const count = catalogByName.get(key)?.length ?? 0;
    return count > 1 ? "multiple" : count === 1 ? "single" : "none";
  }
  const visible = match ? candidates.filter(row => catalogReady && matchType(row.key) === match) : candidates;
  function catalogNames(key: string) {
    return (catalogByName.get(key) ?? []).map(entry => [entry.category, entry.name].filter(Boolean).join(" · "));
  }
  function printGaps() {
    const popup = window.open("", "_blank", "width=1000,height=760");
    setPrintBlocked(!popup);
    if (!popup) return;
    popup.opener = null;
    const sections = new Map<ServiceEvent, string[]>();
    for (const { event, name, cues, key, alternatives } of visible) {
      const entries = sections.get(event) ?? [];
      const matches = catalogReady ? catalogNames(key).map(printHtml).join("<br>") || printHtml(noMatch) : printHtml(catalogUnavailable);
      entries.push(`<tr><th scope="row">${printHtml(name)}${alternatives.length ? "<br>" + printHtml(alternativesLabel() + " · " + alternatives.join(", ")) : ""}</th><td>${cues.map(cue => printHtml(cue.label)).join("<br>")}</td><td>${matches}</td></tr>`);
      sections.set(event, entries);
    }
    const headers = columns.slice(4).map(value => `<th scope="col">${printHtml(value)}</th>`).join("");
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${getActiveLanguage()}"><meta charset="utf-8"><title>${printHtml(heading)}</title>
      <style>body{font:13px system-ui;color:#172030}h1{font-size:21px}table{width:100%;border-collapse:collapse;margin-bottom:20px}
      th,td{text-align:left;vertical-align:top;padding:7px;border:1px solid #abb3bf;overflow-wrap:anywhere}
      thead th{background:#edf1f5}thead tr:first-child th{font-size:15px}tr{break-inside:avoid}</style>
      <h1>${printHtml(heading)} (${visible.length}/${rows.length})</h1>
      ${[...sections].map(([event, entries]) => `<table><thead><tr><th colspan="3">${printHtml(eventLabel(event))} · ${printHtml(sourceName(event))}</th></tr>
        <tr>${headers}</tr></thead><tbody>${entries.join("")}</tbody></table>`).join("")}</html>`);
    popup.document.close();
    popup.print();
  }
  function exportGaps() {
    downloadServiceCsv("missing-run-sheet-roles.csv", [[...columns, timeColumn, roomColumn, alternativesLabel()], ...visible.flatMap(({ event, key, name, cues, alternatives }) =>
      cues.map(cue => [sourceName(event), formatDate(event.eventDate), event.title, event.location ?? "", name, cue.label,
        catalogReady ? catalogNames(key).join(" | ") : "—", formatTime(event), event.room ?? "", alternatives.join(" | ")]))]);
  }
  const batches = new Map<ServiceEvent, DraftRole[]>();
  for (const { event, key, name, alternatives } of visible) {
    const matches = catalogByName.get(key) ?? [];
    if (!catalogReady || event.importedFrom || name.length > 80) continue;
    const group = batches.get(event) ?? [];
    group.push({ key, name, matches, alternatives });
    batches.set(event, group);
  }
  return <details className="run-sheet-role-review">
    <summary>{heading} ({visible.length}/{rows.length})</summary>
    <select aria-label={heading} value={role} onChange={event => setRole(event.target.value)}>
      <option value="">{all}</option>
      {role && !roles.has(role) && <option value={role} disabled>{unavailable}</option>}
      {[...roles].map(([key, name]) => <option key={key} value={key} data-no-translate>{name}</option>)}
    </select>
    <select aria-label={columns[0]} value={source} onChange={event => setSource(event.target.value)}>
      <option value="">{allSources}</option>
      {[...new Set([...sources, ...(source ? [source] : [])])].map(name => <option key={name} value={name}>{name}</option>)}
    </select>
    {(onlyAlternatives || possible.length > 0) && <label><input type="checkbox" checked={onlyAlternatives}
      onChange={e => setOnlyAlternatives(e.currentTarget.checked)} /> {alternativesLabel()} ({possible.length})</label>}
    {(teamCounts.size > 0 || team) && <select aria-label={teamLabel} value={team} onChange={e => setTeam(e.currentTarget.value)}>
      <option value="">{allTeams} ({bySource.length})</option>
      {team && !teamCounts.has(team) && <option value={team} disabled>{teams.get(team) ?? unavailable} (0)</option>}
      {[...teamCounts].map(([key, count]) => <option key={key} value={key} data-no-translate>{teams.get(key)} ({count})</option>)}
    </select>}
    {(services.size > 1 || eventId) && <select aria-label={columns[2]} value={eventId} onChange={e => setEventId(e.currentTarget.value)}>
      <option value="">{allEvents} ({services.size})</option>
      {eventId && !services.has(eventId) && <option value={eventId} disabled>{unavailable}</option>}
      {[...services.values()].map(event => <option key={event.id} value={event.id} data-no-translate>
        {eventLabel(event)} · {sourceName(event)}
      </option>)}
    </select>}
    <select aria-label={columns[6]} value={match} onChange={event => setMatch(event.target.value)}>
      <option value="">{anyMatch} ({candidates.length})</option>
      {[["none", noMatch], ["single", singleMatch], ["multiple", ambiguous]].map(([value, label]) =>
        <option key={value} value={value} disabled={!catalogReady}>{label} ({catalogReady
          ? candidates.filter(row => matchType(row.key) === value).length : "—"})</option>)}
    </select>
    {!catalogReady && <span role="status">{catalogUnavailable}</span>}
    <button type="button" className="button button-secondary export-role-gaps" disabled={!visible.length}
      onClick={exportGaps}>{download}</button>
    <button type="button" className="button button-secondary print-role-gaps" disabled={!visible.length}
      onClick={printGaps}>{printLabel}</button>
    {printBlocked && <p role="alert">{popupHelp}</p>}
    {[...batches].map(([event, entries]) => entries.length > 1 && <VacancyBatch
      key={JSON.stringify([event.id, event.rosterRevision, entries.map(row => [row.key, row.alternatives, row.matches.map(match => match.id)])])}
      event={event} label={eventLabel(event)} roles={entries} onEdit={onEdit} />)}
    <ul>{visible.map(({ event, key, name, cues, slots }) => <li key={JSON.stringify([event.id, key])}>
      <strong data-no-translate>{eventLabel(event)} · {name}</strong>
      {slots.length > 0 && <small> · {alternativesLabel()}
        {slots.map(slot => <span key={slot.index} data-no-translate> · {onOpenSlot
          ? <button type="button" className="staffing-person-link existing-role-slot"
              onClick={e => onOpenSlot(event, slot.index, e.currentTarget)}>{slot.label}</button>
          : slot.label}</span>)}
      </small>}
      {catalogReady && <small> · {({ none: noMatch, single: singleMatch, multiple: ambiguous })[matchType(key)]}</small>}
      {cues.map(cue => <div key={cue.index}><button type="button" className="staffing-person-link" data-no-translate
        onClick={() => onOpenCue(event, { label: cue.label, agendaItemId: cue.agendaItemId, role: name })}>{cue.label}</button></div>)}
      {event.importedFrom ? <small>{imported}</small> :
        <button type="button" className="button button-secondary" onClick={() => onEdit(event)}>{edit}</button>}
      {!event.importedFrom && (event.positions?.length ?? 0) < serviceRoleSlotLimit && name.length <= 80 && catalogReady &&
        (catalogByName.get(key) ?? [undefined]).map(entry => <button type="button" className="button button-secondary vacancy-draft" key={entry?.id ?? key}
          onClick={() => onEdit(event, [...(event.positions ?? []), runSheetVacancy(name, entry)])}>
          {draftLabel} · {!entry && <>{localVacancyLabel()} · </>}
          <bdi data-no-translate>{entry ? [entry.category, entry.name].filter(Boolean).join(" · ") : name}</bdi>
        </button>)}
    </li>)}</ul>
  </details>;
}
