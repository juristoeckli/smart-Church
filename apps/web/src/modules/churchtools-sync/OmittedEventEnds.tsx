import { getActiveLanguage } from "../../i18n";

export type OmittedEventEnd = { title: string; date: string; start: string; endDate: string; end: string };

const labels = {
  en: ["Events without an imported end time", "The end must be later on the same day. Check staffing overlaps manually for these events."],
  de: ["Termine ohne importierte Endzeit", "Das Ende muss am selben Tag nach dem Beginn liegen. Bitte prüfe Dienstüberschneidungen bei diesen Terminen manuell."],
  fr: ["Événements sans heure de fin importée", "La fin doit être plus tard le même jour. Vérifiez les conflits de planning manuellement."],
  it: ["Eventi senza orario di fine importato", "La fine deve essere successiva all'inizio nello stesso giorno. Verifica manualmente le sovrapposizioni dei turni."],
};

export function OmittedEventEnds({ events }: { events?: OmittedEventEnd[] }) {
  if (!events?.length) return null;
  const [title, help] = labels[getActiveLanguage()];
  return <details className="sync-feedback">
    <summary>{title} ({events.length})</summary>
    <p>{help}</p>
    <ul>{events.map((event, index) => <li key={index} data-no-translate>
      {event.title} · {event.date} {event.start} – {event.endDate} {event.end}
    </li>)}</ul>
  </details>;
}
