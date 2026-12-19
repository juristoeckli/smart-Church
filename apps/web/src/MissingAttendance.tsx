import { useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { formatUserDate } from "./date-format";
import { csvCell } from "./service-exports";
import { missingAttendance } from "./missing-attendance";

const labels = {
  en: ["Missing attendance", "Past local events through yesterday, excluding cancellations.", "Export missing reports", "Show more", "Responsible people", "Location"],
  de: ["Fehlende Anwesenheitszahlen", "Lokale Veranstaltungen bis gestern, ohne abgesagte Termine.", "Fehlende Berichte exportieren", "Mehr anzeigen", "Verantwortliche", "Ort"],
  fr: ["Présences manquantes", "Événements locaux jusqu’à hier, hors annulations.", "Exporter les rapports manquants", "Afficher plus", "Responsables", "Lieu"],
  it: ["Presenze mancanti", "Eventi locali fino a ieri, esclusi gli eventi annullati.", "Esporta rapporti mancanti", "Mostra altri", "Responsabili", "Luogo"],
};

export function MissingAttendance({ events, today, from, to, responsible, onOpen, onRecord }: {
  events: readonly ServiceEvent[]; today: string; from: string; to: string;
  responsible: (event: ServiceEvent) => string;
  onOpen: (event: ServiceEvent) => void; onRecord: (event: ServiceEvent) => void;
}) {
  const [limit, setLimit] = useState(25);
  const t = labels[getActiveLanguage()];
  const rows = missingAttendance(events, today, from, to);
  const headers = [translate("events.date"), translate("events.gathering"), t[5], t[4]];
  const location = (event: ServiceEvent) => [event.location, event.room].filter(Boolean).join(" · ");
  const date = (event: ServiceEvent, formatted: boolean) =>
    [formatted ? formatUserDate(event.eventDate) : event.eventDate, !event.isAllDay && event.startTime].filter(Boolean).join(" ");

  function download() {
    const data = [headers, ...rows.map(event => [date(event, false), event.title, location(event), responsible(event)])];
    const csv = "\uFEFF" + data.map(row => row.map(csvCell).join(",")).join("\r\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.download = "missing-attendance.csv";
    link.href = url;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  return <details className="event-details-section missing-attendance">
    <summary>{t[0]} ({rows.length})</summary>
    <p>{t[1]}</p>
    {rows.length > 0 && <>
      <button type="button" className="button button-secondary" onClick={download}>{t[2]}</button>
      <div className="table-scroll"><table className="people-table">
        <thead><tr>{headers.map(label => <th scope="col" key={label}>{label}</th>)}<th scope="col">{translate("events.recordAttendance")}</th></tr></thead>
        <tbody>{rows.slice(0, limit).map(event => <tr key={event.id}>
          <td>{date(event, true)}</td>
          <td><button type="button" className="event-name-trigger" onClick={() => onOpen(event)}>{event.title}</button></td>
          <td>{location(event)}</td><td data-no-translate>{responsible(event)}</td>
          <td><button type="button" className="button button-secondary" onClick={() => onRecord(event)}>{translate("events.recordAttendance")}</button></td>
        </tr>)}</tbody>
      </table></div>
      {rows.length > limit && <button type="button" className="button button-secondary" onClick={() => setLimit(limit + 25)}>{t[3]}</button>}
    </>}
  </details>;
}
