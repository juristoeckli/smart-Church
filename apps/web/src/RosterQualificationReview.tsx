import { useState } from "react";
import { downloadServiceCsv } from "./service-exports";
import type { ServiceEvent } from "@smart-church/contracts";
import type { StaffingMatrix } from "./StaffingRosterMatrix";
import { qualificationIssue, type VolunteerQualification } from "./VolunteerQualificationReview";
import { formatUserDate } from "./date-format";
import { getActiveLanguage } from "./i18n";

const labels = {
  en: ["Upcoming assignments needing qualification review", "Search event, role, volunteer or qualification", "Show more", "No matches", "Expired", "Verification required", "Not held", "Requirement unavailable"],
  de: ["Kommende Dienste mit zu prüfenden Qualifikationen", "Anlass, Dienst, Person oder Qualifikation suchen", "Mehr anzeigen", "Keine Treffer", "Abgelaufen", "Bestätigung erforderlich", "Nicht vorhanden", "Anforderung nicht verfügbar"],
  fr: ["Affectations à venir avec qualifications à vérifier", "Rechercher un événement, rôle, bénévole ou qualification", "Afficher plus", "Aucun résultat", "Expirée", "Vérification requise", "Non détenue", "Exigence indisponible"],
  it: ["Turni futuri con qualifiche da verificare", "Cerca evento, ruolo, volontario o qualifica", "Mostra altri", "Nessun risultato", "Scaduta", "Verifica richiesta", "Non posseduta", "Requisito non disponibile"],
};

export type QualificationTarget = { qualificationId: string; contactId: string; verify: boolean };

export function RosterQualificationReview({ matrix, qualifications, today, onOpenSlot, onReview }: {
  onReview?: (target: QualificationTarget) => void;
  matrix: StaffingMatrix;
  qualifications: VolunteerQualification[];
  today: string;
  onOpenSlot: (event: ServiceEvent, index: number) => void;
}) {
  const [search, setSearch] = useState("");
  const [openOnly, setOpenOnly] = useState(false);
  const [exportLabel, ...columns] = {
    en: ["Export filtered review", "Date", "Time", "Event", "Team", "Position", "Slot", "Volunteer", "Qualification issues"],
    de: ["Gefilterte Prüfung exportieren", "Datum", "Zeit", "Veranstaltung", "Team", "Dienst", "Platz", "Person", "Qualifikationsprobleme"],
    fr: ["Exporter la sélection", "Date", "Heure", "Événement", "Équipe", "Rôle", "Poste", "Bénévole", "Qualifications à vérifier"],
    it: ["Esporta risultati filtrati", "Data", "Ora", "Evento", "Squadra", "Ruolo", "Posto", "Volontario", "Qualifiche da verificare"],
  }[getActiveLanguage()];
  const [openLabel, openFilter] = {
    en: ["Unfilled", "Only unfilled positions with unavailable requirements"],
    de: ["Unbesetzt", "Nur unbesetzte Dienste mit nicht verfügbaren Anforderungen"],
    fr: ["Non pourvu", "Postes vacants avec exigences indisponibles uniquement"],
    it: ["Vacante", "Solo incarichi vacanti con requisiti non disponibili"],
  }[getActiveLanguage()];
  const [limit, setLimit] = useState(20);
  const [title, find, more, empty, expired, verification, missing, unavailable] = labels[getActiveLanguage()];
  const reasons = { expired, verification, missing, unavailable };
  const catalog = new Map(qualifications.map(item => [item.id, item]));
  const assignments = matrix.rows.flatMap(({ event, date, time, roles }) => {
    if (event.cancelledAt || event.eventDate < today) return [];
    return [...roles.values()].flat().flatMap(({ contactId, assignee, name, index, status }) => {
      const open = status === "Unfilled";
      if ((!contactId && !open) || status === "Declined") return [];
      const problems = (event.positions?.[index]?.qualificationIds ?? []).flatMap(id => {
        const item = catalog.get(id);
        const issue = contactId ? qualificationIssue(contactId, item, event.eventDate) : item?.active ? undefined : "unavailable";
        if (!issue) return [];
        const expiry = contactId && issue === "expired" && item?.expirations?.[contactId];
        const text = [item?.name, reasons[issue], expiry && formatUserDate(expiry)].filter(Boolean).join(" · ");
        const target = contactId && item?.active ? { qualificationId: id, contactId, verify: issue === "verification" } : undefined;
        return [{ text, target }];
      });
      const team = event.positions?.[index]?.category ?? "";
      const volunteer = open ? openLabel : assignee;
      const label = [date, time, event.title, team, name + " #" + (index + 1), volunteer].filter(Boolean).join(" · ");
      return problems.length ? [{ event, index, label, problems, open, team, name, volunteer, time }] : [];
    });
  }).sort((a, b) => a.event.eventDate.localeCompare(b.event.eventDate) || a.event.startTime.localeCompare(b.event.startTime));
  if (!assignments.length) return null;
  const query = search.trim().toLocaleLowerCase();
  const openCount = assignments.filter(row => row.open).length;
  const matches = assignments.filter(row => (!openOnly || row.open) && [row.label, ...row.problems.map(problem => problem.text)].some(value => value.toLocaleLowerCase().includes(query)));
  return <details className="qualification-verification">
    <summary>{title} ({assignments.length})</summary>
    <label>{find}<input type="search" value={search} onChange={e => { setSearch(e.currentTarget.value); setLimit(20); }} /></label>
    {(openCount > 0 || openOnly) && <label><input type="checkbox" checked={openOnly}
      onChange={event => { setOpenOnly(event.currentTarget.checked); setLimit(20); }} /> {openFilter} ({openCount})</label>}
    <button type="button" className="button button-secondary qualification-review-export" disabled={!matches.length}
      onClick={() => downloadServiceCsv("roster-qualification-review.csv", [columns,
        ...matches.map(({ event, time, team, name, index, volunteer, problems }) => [
          event.eventDate, time, event.title, team, name, index + 1, volunteer, problems.map(problem => problem.text).join(" / "),
        ]),
      ])}>{exportLabel} · CSV ({matches.length})</button>
    {!matches.length && <p role="status">{empty}</p>}
    <ul className="qualification-review-list">
      {matches.slice(0, limit).map(({ event, index, label, problems }) => <li key={event.id + ":" + index}>
        <button type="button" className="button button-secondary" data-no-translate onClick={() => onOpenSlot(event, index)}>{label}</button>
        <div data-no-translate>{problems.map(({ text, target }, i) => target && onReview
          ? <button key={i} className="button button-quiet" type="button" onClick={() => onReview(target)}>{text}</button>
          : <span key={i}>{text}</span>)}</div>
      </li>)}
    </ul>
    {matches.length > limit && <button type="button" className="button button-secondary" onClick={() => setLimit(limit + 20)}>{more} ({matches.length - limit})</button>}
  </details>;
}
