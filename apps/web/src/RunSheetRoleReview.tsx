import { useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { runSheetRoleGaps } from "./MissingRunSheetRoles";
import { scheduledRoleCues } from "./RunSheetStaffing";
import { getActiveLanguage } from "./i18n";
import type { OpenRosterCue } from "./StaffingCoverage";

export function RunSheetRoleReview({ events, formatDate, onOpenCue, onEdit }: {
  events: ServiceEvent[];
  formatDate: (date: string) => string;
  onOpenCue: OpenRosterCue;
  onEdit: (event: ServiceEvent) => void;
}) {
  const [role, setRole] = useState("");
  const [heading, all, edit, imported] = {
    en: ["Run-sheet roles without a position", "All missing roles", "Edit positions", "Imported event"],
    de: ["Ablaufdienste ohne Position", "Alle fehlenden Dienste", "Positionen bearbeiten", "Importierter Anlass"],
    fr: ["Rôles du déroulé sans poste", "Tous les rôles manquants", "Modifier les postes", "Événement importé"],
    it: ["Ruoli della scaletta senza posizione", "Tutti i ruoli mancanti", "Modifica posizioni", "Evento importato"],
  }[getActiveLanguage()];
  const roles = new Map<string, string>();
  const rows = events.flatMap(event => {
    if (event.cancelledAt || !event.timePlan?.length) return [];
    const { missing } = runSheetRoleGaps(event.timePlan, event.positions ?? []);
    if (!missing.size) return [];
    const schedule = scheduledRoleCues(event);
    return [...missing].map(([key, { name }]) => {
      roles.set(key, name);
      return { event, key, name, cues: schedule(name) };
    });
  });
  if (!rows.length) return null;
  const selected = roles.has(role) ? role : "";
  const visible = rows.filter(row => !selected || row.key === selected);
  return <details className="run-sheet-role-review">
    <summary>{heading} ({visible.length}/{rows.length})</summary>
    <select aria-label={heading} value={selected} onChange={event => setRole(event.target.value)}>
      <option value="">{all}</option>
      {[...roles].map(([key, name]) => <option key={key} value={key} data-no-translate>{name}</option>)}
    </select>
    <ul>{visible.map(({ event, key, name, cues }) => <li key={JSON.stringify([event.id, key])}>
      <strong data-no-translate>{formatDate(event.eventDate)} · {event.title} · {name}</strong>
      {cues.map(cue => <div key={cue.index}><button type="button" className="staffing-person-link" data-no-translate
        onClick={() => onOpenCue(event, { label: cue.label, agendaItemId: cue.agendaItemId, role: name })}>{cue.label}</button></div>)}
      {event.importedFrom ? <small>{imported}</small> :
        <button type="button" className="button button-secondary" onClick={() => onEdit(event)}>{edit}</button>}
    </li>)}</ul>
  </details>;
}
