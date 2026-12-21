import type { ServiceEvent } from "@smart-church/contracts";
import type { IssueTarget } from "./EventCalendarFilter";
import { getActiveLanguage, translate } from "./i18n";
import { dutyLabels } from "./modules/church-calendar/duty-labels";
import { csvCell, printHtml } from "./service-exports";

export function ScheduleIssueReport({ events, matches, zone, onNotice }: {
  events: ServiceEvent[]; matches?: Map<string, IssueTarget[]>; zone: string; onNotice: (text: string) => void;
}) {
  if (!matches?.size || !events.length) return null;
  const lang = getActiveLanguage();
  const [title, print, blocked, ...headings] = {
    en: ["Schedule differences", "Print", "Allow pop-ups to print.", "Service", "Service date", "Service time", "Calendar", "Appointment", "Appointment date", "Start", "End", "Difference", "Time zone"],
    de: ["Terminabweichungen", "Drucken", "Pop-ups zum Drucken erlauben.", "Anlass", "Datum", "Uhrzeit", "Kalender", "Termin", "Termindatum", "Beginn", "Ende", "Abweichung", "Zeitzone"],
    fr: ["Écarts de planning", "Imprimer", "Autorisez les fenêtres pour imprimer.", "Événement", "Date", "Horaire", "Calendrier", "Rendez-vous", "Date du rendez-vous", "Début", "Fin", "Écart", "Fuseau horaire"],
    it: ["Differenze di orario", "Stampa", "Consenti le finestre popup per stampare.", "Evento", "Data", "Orario", "Calendario", "Appuntamento", "Data appuntamento", "Inizio", "Fine", "Differenza", "Fuso orario"],
  }[lang];
  const allDay = translate("events.allDay");
  const rows = events.flatMap(event => (matches.get(event.id) ?? []).map(item => [
    event.title, event.eventDate, event.isAllDay ? allDay : [event.startTime, event.endTime].filter(Boolean).join("–"),
    item.calendarName, item.title, item.date, item.time || allDay, item.end?.replace("T", " ") ?? "",
    dutyLabels[lang].scheduleOptions[item.kind], zone,
  ]));
  if (!rows.length) return null;
  function download() {
    const csv = "\uFEFF" + [headings, ...rows].map(row => row.map(csvCell).join(",")).join("\r\n");
    const link = document.createElement("a");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    link.href = url;
    link.download = "schedule-differences.csv";
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
  function printReport() {
    const popup = window.open("", "_blank", "width=1100,height=760");
    if (!popup) return onNotice(blocked);
    popup.opener = null;
    popup.document.open();
    popup.document.write(`<!doctype html><html lang="${lang}"><meta charset="utf-8"><title>${printHtml(title)}</title>
      <style>@page{size:landscape}body{font:13px system-ui}table{border-collapse:collapse}th,td{border:1px solid #888;padding:5px;overflow-wrap:anywhere}tr{break-inside:avoid}</style>
      <h1>${printHtml(title)}</h1><table><thead><tr>${headings.map(label => "<th>" + printHtml(label) + "</th>").join("")}</tr></thead>
      <tbody>${rows.map(row => "<tr>" + row.map(value => "<td>" + printHtml(value) + "</td>").join("") + "</tr>").join("")}</tbody></table></html>`);
    popup.document.close();
    popup.print();
  }
  return <>
    <button type="button" className="button button-secondary" onClick={download}>{title} · CSV ({rows.length})</button>
    <button type="button" className="button button-secondary" onClick={printReport}>{print} · {title}</button>
  </>;
}
