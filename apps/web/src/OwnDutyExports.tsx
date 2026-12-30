import { Download, Printer } from "lucide-react";
import { useState } from "react";
import { getActiveLanguage } from "./i18n";
import { dutyResponse } from "./staffing-directory";
import { scheduledRoleCues } from "./RunSheetStaffing";
import type { ServiceEvent, ServicePosition } from "@smart-church/contracts";
import { csvCell, printHtml } from "./service-exports";

import { calendarSnapshot } from "./modules/church-calendar/appointment-export";
import { zonedInputToUtc } from "./modules/resource-scheduler/zoned-input";

type OwnDuty = {
  eventId: string;
  start: string;
  end?: string;
  allDay: boolean;
  date: string;
  event: string;
  time: string;
  location: string;
  role: string;
  status: string;
  cancelled: boolean;
  cues: string[];
  direct?: string[];
};

export function personalRoleLabel(event: ServiceEvent, position: ServicePosition, index: number) {
  const key = position.name.trim().normalize("NFC").toLowerCase();
  const duplicate = event.positions?.some((other, otherIndex) => otherIndex !== index && other.canRespond
    && other.name.trim().normalize("NFC").toLowerCase() === key);
  return duplicate ? position.name + " #" + (index + 1) : position.name;
}

export function buildOwnDutyRows(events: readonly ServiceEvent[], matchesPosition: (position: ServicePosition) => boolean, pendingOnly: boolean, formatTime: (event: ServiceEvent) => string, includeDirect = true): OwnDuty[] {
  return events.flatMap((event) => {
    if (pendingOnly && event.cancelledAt) return [];
    const plan = event.timePlan ?? [];
    let roleCues: ReturnType<typeof scheduledRoleCues> | undefined;
    const duties: OwnDuty[] = (event.positions ?? []).flatMap((position, index) => {
      if (!position.canRespond || !position.contactId || !matchesPosition(position)) return [];
      const status = dutyResponse(position);
      if (pendingOnly && status !== "pending") return [];
      if (!roleCues && plan.length && !event.cancelledAt && status !== "declined") {
        roleCues = scheduledRoleCues(event);
      }
      return [{
        eventId: event.id, start: event.startTime?.slice(0, 5) ?? "", end: event.endTime?.slice(0, 5), allDay: Boolean(event.isAllDay),
        date: event.eventDate,
        event: event.title,
        time: formatTime(event),
        location: [event.location, event.room].filter(Boolean).join(" · "),
        role: personalRoleLabel(event, position, index),
        cues: status !== "declined" && roleCues ? roleCues(position.name).map(cue => cue.label) : [],
        status: status === "accepted" ? "Confirmed" : status === "declined" ? "Declined" : status === "pending" ? "Requested" : "Assigned",
        cancelled: Boolean(event.cancelledAt),
      }];
    });
    const first = duties.find(activeDuty);
    if (includeDirect && !pendingOnly && first && roleCues && event.viewerAgendaContactId) {
      const linked = new Set(duties.flatMap(duty => duty.cues));
      first.direct = roleCues().map(cue => cue.label).filter(label => !linked.has(label));
    }
    return duties;
  });
}

const headings = ["Date", "Event", "Time", "Location", "My role", "Response", "Event status"];
const columns = (include: boolean, direct: boolean) => include ? [...headings, "Run-sheet items", ...(direct ? ["Assigned directly to me"] : [])] : headings;
const values = (duty: OwnDuty, include: boolean, direct: boolean) => [duty.date, duty.event, duty.time, duty.location, duty.role, duty.status, duty.cancelled ? "Cancelled" : "", ...(include ? [duty.cues.join("\n"), ...(direct ? [duty.direct?.join("\n") ?? ""] : [])] : [])];

export function ownDutyCsv(rows: readonly OwnDuty[], include = false) {
  const direct = include && rows.some(row => row.direct?.length);
  return `\uFEFF${[columns(include, direct), ...rows.map(row => values(row, include, direct))].map((row) => row.map(csvCell).join(",")).join("\r\n")}`;
}

type DutyScope = "all" | "pending" | "confirmed" | "assigned" | "declined";

export function ownDutyPrintHtml(rows: readonly OwnDuty[], departmentLocation: string, pendingOnly: boolean, include = false, scope: DutyScope = "all") {
  const direct = include && rows.some(row => row.direct?.length);
  const title = pendingOnly ? "My pending duties" : scope === "confirmed" ? "My confirmed duties" : scope === "declined" ? "My declined duties" : scope === "assigned" ? "My duties without a request" : "My service schedule";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
    <style>@page{margin:12mm}body{font:12px/1.4 Arial,sans-serif;color:#17211a}h1{font-size:22px}table{width:100%;border-collapse:collapse}
    caption{text-align:left;padding:6px 0}thead{display:table-header-group}tr{break-inside:avoid}
    td{white-space:pre-line}th,td{text-align:left;overflow-wrap:anywhere;vertical-align:top;border:1px solid #cfd6d0;padding:6px}th{background:#f1f5f1}
    @media print{button{display:none}}</style></head><body><button id="print-own-duty" type="button">Print schedule</button>
    <h1>${title}</h1><p>${printHtml(departmentLocation)}</p><table><caption>Your selected assignments</caption><thead><tr>${columns(include, direct).map((heading) => `<th scope="col">${heading}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((duty) => `<tr>${values(duty, include, direct).map((value) => `<td>${printHtml(value)}</td>`).join("")}</tr>`).join("")}</tbody></table></body></html>`;
}

function activeDuty(row: OwnDuty) {
  return !row.cancelled && row.status !== "Declined";
}

export function ownDutyCalendar(rows: readonly OwnDuty[], timeZone: string, include = false) {
  const groups = new Map<string, OwnDuty[]>();
  for (const row of rows) {
    if (!activeDuty(row)) continue;
    const group = groups.get(row.eventId) ?? [];
    group.push(row);
    groups.set(row.eventId, group);
  }
  return calendarSnapshot(Array.from(groups.values(), group => {
    const first = group[0];
    const { date, start, end, allDay } = first;
    const endDate = end && end < start
      ? new Date(Date.parse(date + "T00:00:00Z") + 86400000).toISOString().slice(0, 10)
      : date;
    const resourceWindow = allDay ? null : {
      startsAt: zonedInputToUtc(date + "T" + start, timeZone),
      endsAt: zonedInputToUtc(endDate + "T" + (end || start), timeZone),
    };
    return {
      appointmentId: "duty-" + first.eventId, originalOccurrenceStartAt: "service",
      occurrenceStartAt: date, occurrenceEndAt: date, allDay, resourceWindow,
      title: first.event, place: first.location, calendarName: "", subtitle: "",
      roles: group.map(row => row.role + " · " + row.status).join("\n"),
      linkedSchedule: include ? [...new Set(group.flatMap(row => [...row.cues, ...(row.direct ?? [])]))].sort((a, b) => a.localeCompare(b, "en", { numeric: true })).join("\n") : "",
    };
  }));
}

export function OwnDutyExports({ timeZone, rows, departmentLocation, scope, onNotice, month }: {
  timeZone: string;
  month?: string;
  rows: OwnDuty[];
  departmentLocation: string;
  scope: DutyScope;
  onNotice: (message: string) => void;
}) {
  const pendingOnly = scope === "pending";
  const confirmedOnly = scope === "confirmed";
  const [withCues, setWithCues] = useState(false);
  const available = rows.some(row => row.cues.length || row.direct?.length);
  const include = available && withCues;
  function download(calendar = false) {
    let content: string;
    try {
      content = calendar ? ownDutyCalendar(rows, timeZone, include) : ownDutyCsv(rows, include);
    } catch {
      onNotice("Unable to export the schedule. Check service times and the location time zone.");
      return;
    }
    const url = URL.createObjectURL(new Blob([content], { type: calendar ? "text/calendar;charset=utf-8" : "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = (pendingOnly ? "my-pending-duties" : confirmedOnly ? "my-confirmed-duties" : scope === "assigned" ? "my-assigned-duties" : scope === "declined" ? "my-declined-duties" : "my-service-schedule") + (month ? "-" + month : "") + (calendar ? ".ics" : ".csv");
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }

  function print() {
    const popup = window.open("", "_blank", "width=960,height=750");
    if (!popup) {
      onNotice("Allow pop-ups to print your service schedule.");
      return;
    }
    popup.opener = null;
    popup.document.open();
    popup.document.write(ownDutyPrintHtml(rows, [departmentLocation, month].filter(Boolean).join(" · "), pendingOnly, include, scope));
    popup.document.close();
    popup.document.getElementById("print-own-duty")?.addEventListener("click", () => popup.print());
  }

  return <>
    {month && <span role="status">{month} · {({
      en: "My duties", de: "Meine Dienste", fr: "Mes services", it: "I miei servizi"
    })[getActiveLanguage()]} ({rows.length}) · {({
      en: "Awaiting response", de: "Antwort ausstehend", fr: "En attente", it: "In attesa"
    })[getActiveLanguage()]} ({rows.filter(row => !row.cancelled && row.status === "Requested").length})</span>}
    {available && <label><input type="checkbox" checked={include} onChange={e => setWithCues(e.currentTarget.checked)} />
      {scope !== "all" ? ({
        en: "Include run-sheet items for these roles", de: "Ablaufpunkte für diese Dienste einschließen",
        fr: "Inclure les éléments du déroulé pour ces rôles", it: "Includi le voci della scaletta per questi ruoli"
      })[getActiveLanguage()] : ({ en: "Include run-sheet items for my roles and direct assignments", de: "Ablaufpunkte für meine Dienste und direkten Zuweisungen einschließen",
        fr: "Inclure les éléments du déroulé pour mes rôles et mes affectations directes", it: "Includi le voci della scaletta per i miei ruoli e incarichi diretti" })[getActiveLanguage()]}
    </label>}
    <button className="button button-secondary" type="button" disabled={!rows.length} onClick={() => download()}><Download size={15} />Export my duties</button>
    <button className="button button-secondary" type="button" disabled={!rows.some(activeDuty)} onClick={() => download(true)}>
      <Download size={15} />{({ en: "Active duties (.ics)", de: "Aktive Dienste (.ics)", fr: "Services actifs (.ics)", it: "Servizi attivi (.ics)" })[getActiveLanguage()]}
    </button>
    <button className="button button-secondary" type="button" disabled={!rows.length} onClick={print}><Printer size={15} />Print my duties</button>
  </>;
}
