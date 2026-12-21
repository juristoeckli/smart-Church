import { isPastorServiceRole, type ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage } from "../../i18n";
import { formatUserDate } from "../../date-format";
import { downloadServiceCsv } from "../../service-exports";
import { matchesChurchToolsRoster, serviceTeamChecks } from "../../staffing-directory";

export function ServiceTeamReview({ events, directory, openEvent }: {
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
  const rows = events.map(event => ({
    event, start: event.isAllDay ? "" : event.startTime,
    missing: serviceTeamChecks.filter(team => matchesChurchToolsRoster(event, team, directory, isPastorServiceRole))
  })).filter(row => row.missing.length);
  if (!rows.length) return null;
  return <details className="event-schedule-disclosure service-team-review">
    <summary>{title} ({rows.length})</summary>
    <div className="stack">
      <p>{serviceTeamChecks.map(team => {
        const count = rows.filter(row => row.missing.includes(team)).length;
        return count ? labels[team] + " (" + count + ")" : "";
      }).filter(Boolean).join(" · ")}</p>
      <button type="button" className="button button-secondary" onClick={() => downloadServiceCsv("service-team-review.csv", [
        [date, time, service, title], ...rows.map(({ event, start, missing }) =>
          [event.eventDate, start, event.title, missing.map(team => labels[team]).join(", ")])
      ])}>{title} (CSV)</button>
      <ul>{rows.map(({ event, start, missing }) => <li key={event.id}>
        <button type="button" className="button button-quiet" data-no-translate onClick={() => openEvent(event)}>
          {[formatUserDate(event.eventDate), start, event.title].filter(Boolean).join(" · ")}
        </button>
        <span>{missing.map(team => labels[team]).join(", ")}</span>
      </li>)}</ul>
    </div>
  </details>;
}
