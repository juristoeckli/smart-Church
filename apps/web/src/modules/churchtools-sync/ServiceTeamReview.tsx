import { useState } from "react";
import { isPastorServiceRole, type ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { downloadServiceCsv } from "../../service-exports";
import { churchToolsTeamReasons, serviceTeamChecks, type MissingTeamReason } from "../../staffing-directory";

export function ServiceTeamReview({ events, directory, openEvent, marked, mark }: {
  marked: ReadonlySet<string>;
  mark: (ids: string[]) => void;
  events: readonly ServiceEvent[];
  directory: ReadonlyMap<string, string>;
  openEvent: (event: ServiceEvent) => void;
}) {
  const [title, date, time, service, pastor, audio, video, music, host] = {
    en: ["Teams without visible assignments", "Date", "Time", "Service", "Pastor or preacher", "Audio", "Video or projection", "Music", "Host"],
    de: ["Teams ohne sichtbare Einteilung", "Datum", "Zeit", "Gottesdienst", "Pastor oder Predigt", "Ton", "Video oder Projektion", "Musik", "Moderation"],
    fr: ["Équipes sans affectation visible", "Date", "Heure", "Culte", "Pasteur ou prédicateur", "Son", "Vidéo ou projection", "Musique", "Présidence"],
    it: ["Squadre senza incarichi visibili", "Data", "Ora", "Culto", "Pastore o predicatore", "Audio", "Video o proiezione", "Musica", "Conduzione"]
  }[getActiveLanguage()];
  const labels = { missingPreaching: pastor, missingAudio: audio, missingVideo: video, missingMusic: music, missingModeration: host };
  const [why, absent, vacant, declined, hidden, unknown] = {
    en: ["Reason", "No matching role", "Vacant", "Declined", "Name hidden", "Name unavailable"],
    de: ["Grund", "Kein passender Dienst", "Offen", "Abgesagt", "Name verborgen", "Name nicht verfügbar"],
    fr: ["Motif", "Aucun rôle correspondant", "Vacant", "Refusé", "Nom masqué", "Nom indisponible"],
    it: ["Motivo", "Nessun ruolo corrispondente", "Vacante", "Rifiutato", "Nome nascosto", "Nome non disponibile"]
  }[getActiveLanguage()];
  const reasons = { absent, vacant, declined, hidden, unknown };
  const [reason, setReason] = useState<MissingTeamReason | "">("");
  const [all, markMatches, none] = {
    en: ["All reasons", "Mark matching services", "No services match this reason."],
    de: ["Alle Gründe", "Passende Gottesdienste markieren", "Keine Gottesdienste mit diesem Grund."],
    fr: ["Tous les motifs", "Sélectionner les cultes correspondants", "Aucun culte pour ce motif."],
    it: ["Tutti i motivi", "Seleziona i culti corrispondenti", "Nessun culto per questo motivo."]
  }[getActiveLanguage()];
  const entries = events.map(event => ({
    event, start: event.isAllDay ? "" : event.startTime,
    missing: serviceTeamChecks.flatMap(team => {
      const issues = churchToolsTeamReasons(event, team, directory, isPastorServiceRole);
      return issues.length ? [{ team, issues, detail: labels[team] + " (" + issues.map(key => reasons[key]).join(", ") + ")" }] : [];
    })
  })).filter(row => row.missing.length);
  if (!entries.length) return null;
  const rows = reason ? entries.map(row => ({
    ...row, missing: row.missing.filter(item => item.issues.includes(reason))
  })).filter(row => row.missing.length) : entries;
  const unmarked = rows.map(row => row.event.id).filter(id => !marked.has(id));
  return <details className="event-schedule-disclosure service-team-review">
    <summary>{title} ({rows.length})</summary>
    <div className="stack">
      <label>{why}<select value={reason} onChange={e => setReason(e.currentTarget.value as typeof reason)}>
        <option value="">{all} ({entries.length})</option>
        {(Object.keys(reasons) as MissingTeamReason[]).map(key => {
          const count = entries.filter(row => row.missing.some(item => item.issues.includes(key))).length;
          return <option key={key} value={key} disabled={!count}>{reasons[key]} ({count})</option>;
        })}
      </select></label>
      {!rows.length && <p role="status">{none}</p>}
      <p>{serviceTeamChecks.map(team => {
        const count = rows.filter(row => row.missing.some(item => item.team === team)).length;
        return count ? labels[team] + " (" + count + ")" : "";
      }).filter(Boolean).join(" · ")}</p>
      <button type="button" className="button button-secondary" disabled={!rows.length} onClick={() => downloadServiceCsv("service-team-review.csv", [
        [date, time, service, title, why], ...rows.map(({ event, start, missing }) =>
          [event.eventDate, start, event.title, missing.map(item => labels[item.team]).join(", "), missing.map(item => item.detail).join(" · ")])
      ])}>{title} (CSV)</button>
      <button type="button" className="button button-secondary" disabled={!unmarked.length}
        onClick={() => mark(unmarked)}>{markMatches} ({unmarked.length})</button>
      <ul>{rows.map(({ event, start, missing }) => <li key={event.id}>
        <button type="button" className="button button-quiet" data-no-translate onClick={() => openEvent(event)}>
          {[formatUserDate(event.eventDate), start, event.title].filter(Boolean).join(" · ")}
        </button>
        <span>{missing.map(item => item.detail).join(" · ")}</span>
      </li>)}</ul>
    </div>
  </details>;
}
