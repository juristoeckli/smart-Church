import { useState } from "react";
import { serviceRoleSlotLimit, type ServicePosition, type ServiceEvent } from "@smart-church/contracts";
import { roleKey } from "./service-plan-responsibility-ui";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";
import { runSheetRoleGaps, runSheetVacancy } from "./MissingRunSheetRoles";
import { scheduledRoleCues } from "./RunSheetStaffing";
import { getActiveLanguage } from "./i18n";
import type { OpenRosterCue } from "./StaffingCoverage";

export function RunSheetRoleReview({ events, formatDate, onOpenCue, onEdit, catalog }: {
  catalog: { roles: ServiceStaffingRole[]; loading: boolean; error: unknown };
  events: ServiceEvent[];
  formatDate: (date: string) => string;
  onOpenCue: OpenRosterCue;
  onEdit: (event: ServiceEvent, draft?: ServicePosition[]) => void;
}) {
  const [role, setRole] = useState("");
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
  const catalogByName = new Map<string, ServiceStaffingRole[]>();
  if (!catalog.loading && !catalog.error) for (const entry of catalog.roles) {
    if (entry.archivedAt) continue;
    const key = roleKey(entry.name);
    const matches = catalogByName.get(key) ?? [];
    matches.push(entry);
    catalogByName.set(key, matches);
  }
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
      {!event.importedFrom && (event.positions?.length ?? 0) < serviceRoleSlotLimit && name.length <= 80 &&
        catalogByName.get(key)?.map(entry => <button type="button" className="button button-secondary vacancy-draft" key={entry.id}
          onClick={() => onEdit(event, [...(event.positions ?? []), runSheetVacancy(name, entry)])}>
          {draftLabel} · <bdi data-no-translate>{[entry.category, entry.name].filter(Boolean).join(" · ")}</bdi>
        </button>)}
    </li>)}</ul>
  </details>;
}
