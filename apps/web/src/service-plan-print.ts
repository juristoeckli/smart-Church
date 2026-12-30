import { songSegmentOverruns } from "./live-run-sheet-schedule";
import { planArrangement, planSongFields, rehearsalSeconds, servicePlanSongDetails } from "./service-plan-song-details";
import { scheduleServicePlan, servicePlanHeadingDurations, type ServicePlanItem, type ServicePosition, type WorshipSong } from "@smart-church/contracts";
import { cueAssignmentLines, effectiveServicePlanRoles, servicePlanResponsibilityText } from "./service-plan-responsibility-ui";
import { printHtml } from "./service-exports";

interface ServicePlanPrintOptions {
  title: string;
  plan: ServicePlanItem[];
  eventStartTime?: string;
  songs: WorshipSong[];
  context?: string;
  cancelled?: boolean;
  responsible?: string;
  assigneesForRole?: (role: string) => string[];
  positions?: ServicePosition[];
  assignmentLines?: (item: ServicePlanItem) => string[];
  responsiblesForItem?: (item: ServicePlanItem) => string[];
}

export function servicePlanSectionHeading(plan: ServicePlanItem[], index: number): string | undefined {
  if (plan[index].isSectionHeading) return undefined;
  const section = plan[index].section?.trim() || undefined;
  const previous = plan[index - 1]?.section?.trim() || undefined;
  return section !== previous ? section ?? "Unsectioned items" : undefined;
}

export { servicePlanSongDetails };
type ServicePlanPrintRow = { section: string } | {
  cueId?: string;
  teamCells?: string[];
  musicFields?: (string | number)[];
  number: number; start: string; minutes: string | number; title: string; notes?: string;
  roleAssignments?: string;
  roles: string; assignedNames: string; responsibilityText?: string; songDetails: string;
};

function printSectionDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder ? `${minutes} min ${remainder} sec` : `${minutes} min`;
}

function servicePlanPrintRows({ plan, eventStartTime, songs, assigneesForRole, responsiblesForItem, assignmentLines, positions }: ServicePlanPrintOptions) {
  const timing = scheduleServicePlan(plan, eventStartTime);
  const headingDurations = servicePlanHeadingDurations(plan);
  const songById = new Map(songs.map(song => [song.id, song]));
  const seconds = new Map<number, number>();
  const musicFields = new Map<number, (string | number)[]>();
  const music = plan.map((item, index) => {
    if (item.isSectionHeading || item.songRestricted || !item.songId) return "";
    const song = songById.get(item.songId);
    if (!song) return "";
    const selected = item.arrangementUnavailable ? null : item.arrangementId;
    const version = planArrangement(song, selected);
    const length = rehearsalSeconds(version);
    const fields = planSongFields(song, version, selected);
    musicFields.set(index, [song.title, fields.name ?? "", fields.key ?? "", fields.bpm ?? "", fields.meter ?? "", length ?? ""]);
    if (length) seconds.set(index, length);
    return [servicePlanSongDetails(song, version, selected),
      length && "Playing time: " + printSectionDuration(length)].filter(Boolean).join(" · ");
  });
  const overruns = songSegmentOverruns(plan, seconds);
  let number = 0;
  return plan.flatMap<ServicePlanPrintRow>((item, index) => {
    if (item.isSectionHeading) {
      const duration = printSectionDuration(headingDurations.get(index) ?? 0);
      const label = item.sectionDurationSeconds === undefined ? "Total" : "Planned";
      const title = item.songRestricted ? "Restricted song" : item.title;
      return [{ section: `${title} · ${label} ${duration}` }];
    }
    const excess = overruns.get(index);
    const songDetails = [music[index], excess && "Slot overrun: " + printSectionDuration(excess),
      music[index] && item.songId && songById.get(item.songId)?.authors].filter(Boolean).join(" · ");
    const roles = effectiveServicePlanRoles(item);
    const staff = new Map(roles.map(role => [role, [...new Set(assigneesForRole?.(role) ?? [])]]));
    const direct = [...new Set(responsiblesForItem?.(item) ?? [])];
    const assignedNames = [...new Set([...staff.values()].flat().concat(direct))];
    const lines = assignmentLines?.(item) ?? cueAssignmentLines(roles, direct, assigneesForRole ? role => staff.get(role)! : undefined);
    const responsibilityText = servicePlanResponsibilityText(item, assigneesForRole, positions);
    const scheduled = timing?.[index];
    const start = scheduled ? `${scheduled.dayOffset ? `${scheduled.dayOffset > 0 ? "+" : ""}${scheduled.dayOffset}d ` : ""}${scheduled.startTime}`
      : item.timing ? item.timing === "before-service" ? "Before service" : "Service" : item.startTime ?? "";
    const section = servicePlanSectionHeading(plan, index);
    return [...(section ? [{ section }] : []), {
      cueId: item.songRestricted ? undefined : item.agendaItemId,
      musicFields: musicFields.get(index),
      number: ++number,
      start,
      minutes: item.durationMinutes ?? "",
      title: item.songRestricted ? "Restricted song" : item.title,
      notes: item.songRestricted ? undefined : item.notes,
      roles: roles.join(", "),
      roleAssignments: lines.join("\n"),
      assignedNames: assignedNames.join(", "),
      responsibilityText,
      songDetails,
    }];
  });
}

const agendaColumns = ["#", "Start", "Minutes", "Item", "Responsibility", "Song"];

export async function downloadServicePlanPdf(plan: ServicePlanPrintOptions | ServicePlanPrintOptions[], filename: string) {
  const { downloadServiceTablePdf } = await import("./service-table-pdf");
  const plans = Array.isArray(plan) ? plan : [plan];
  await downloadServiceTablePdf(plans.map(plan => servicePlanPdfTable(plan)), filename);
}

function pdfCellChunks(value: string) {
  const chunks: string[] = [];
  let lines: string[] = [];
  for (const line of value.split(/\r\n?|\n/)) {
    for (const part of line.match(/.{1,210}(?:\s|$)|.{1,210}/gsu) ?? [""]) {
      if (lines.length >= 7 || lines.join("\n").length + part.length >= 239) {
        chunks.push(lines.join("\n"));
        lines = [];
      }
      lines.push(part);
    }
  }
  chunks.push(lines.join("\n"));
  return chunks;
}

export type CsvRunSheet = ServicePlanPrintOptions & { eventDate: string };
export type TeamNoteColumn = { label: string; notes: Map<string, string[]> };

export function servicePlanCsvRows(plans: CsvRunSheet[], teams?: Map<string, TeamNoteColumn>[]) {
  const headers = new Map<string, string>();
  for (const columns of teams ?? []) for (const [id, column] of columns) headers.set(id, column.label);
  const rows: (string | number)[][] = [["Date", "Run sheet", "Context", "Status", "Event responsible", "Section",
    "#", "Start", "Minutes", "Cue", "Notes", "Roles", "Assigned people", "Responsibilities",
    "Song", "Arrangement", "Key", "BPM", "Time signature", "Playing seconds", "Song details", "Assignments by role", ...headers.values()]];
  for (const [index, options] of plans.entries()) {
    const prefix = [options.eventDate, options.title, options.context ?? "", options.cancelled ? "Cancelled" : "", options.responsible ?? ""];
    let section = "";
    for (const row of servicePlanPrintRows(options)) {
      if ("section" in row) {
        section = row.section;
        rows.push([...prefix, section, ...Array(rows[0].length - prefix.length - 1).fill("")]);
        continue;
      }
      rows.push([...prefix, section, row.number, row.start, row.minutes, row.title, row.notes ?? "", row.roles,
        row.assignedNames, row.responsibilityText ?? "", ...(row.musicFields ?? ["", "", "", "", "", ""]), row.songDetails, row.roleAssignments ?? "",
        ...Array.from(headers.keys(), key => row.cueId ? teams?.[index]?.get(key)?.notes.get(row.cueId)?.join("\n") ?? "" : "")]);
    }
  }
  return rows;
}

export function teamPlanTables(plans: CsvRunSheet[], teams: Map<string, TeamNoteColumn>[]) {
  return plans.flatMap((plan, index) => {
    const columns = [...teams[index].values()];
    if (!columns.length) return [servicePlanPdfTable(plan)];
    return Array.from({ length: Math.ceil(columns.length / 2) }, (_, page) =>
      servicePlanPdfTable(plan, columns.slice(page * 2, page * 2 + 2)));
  });
}

export function servicePlanPdfTable(options: ServicePlanPrintOptions, columns: TeamNoteColumn[] = []) {
  const rows = servicePlanPrintRows(options).flatMap<ServicePlanPrintRow>(row => {
    if ("section" in row) return [row];
    const notes = pdfCellChunks(row.notes ?? "");
    const duties = pdfCellChunks([row.roleAssignments, row.responsibilityText].filter(Boolean).join("\n"));
    const music = pdfCellChunks(row.songDetails);
    const cells = columns.map(column => pdfCellChunks(row.cueId ? column.notes.get(row.cueId)?.join("\n") ?? "" : ""));
    return Array.from({ length: Math.max(notes.length, duties.length, music.length, ...cells.map(cell => cell.length)) }, (_, i) => ({
      teamCells: cells.map(cell => cell[i] ?? ""),
      number: row.number, title: i ? row.title + " (continued)" : row.title, notes: notes[i],
      start: i ? "" : row.start, minutes: i ? "" : row.minutes,
      roles: duties[i] ?? "", assignedNames: "", songDetails: music[i] ?? "",
    }));
  });
  // Oversized cue titles or section headings still need to flow across pages.
  const keepRows = rows.every(row => ("section" in row ? [row.section] : [row.title, row.notes ?? "",
    [row.roles, row.assignedNames, row.responsibilityText].filter(Boolean).join("\n"), row.songDetails])
    .every(text => text.length < 240 && text.split(/\r\n?|\n/).length < 8));
  return {
    keepRows,
    repeatService: columns.length > 0,
    title: options.title,
    context: [options.context ?? "", options.responsible ? "Responsible person: " + options.responsible : ""],
    notice: options.cancelled ? "Cancelled" : undefined,
    headings: [...agendaColumns, ...columns.map(column => column.label)],
    widths: columns.length === 2 ? ["4%", "8%", "8%", "19%", "13%", "14%", "17%", "17%"]
      : columns.length === 1 ? ["5%", "9%", "8%", "24%", "17%", "17%", "20%"]
      : ["5%", "8%", "7%", "36%", "23%", "21%"],
    rows: rows.map(row => "section" in row ? row : { cells: [
      String(row.number), row.start, String(row.minutes),
      { main: row.title, detail: row.notes ? [row.notes] : [] },
      [row.roles, row.assignedNames, row.responsibilityText].filter(Boolean).join("\n"),
      row.songDetails, ...(row.teamCells ?? []),
    ] }),
  };
}

function servicePlanSectionHtml(options: ServicePlanPrintOptions): string {
  const { title, context, cancelled, responsible } = options;
  const rows = servicePlanPrintRows(options).map((row, index) => {
    if ("section" in row) {
      return `${index === 0 ? "" : "</tbody><tbody>"}<tr><th scope="rowgroup" colspan="6">${printHtml(row.section)}</th></tr>`;
    }
    return `<tr><td>${row.number}</td><td>${printHtml(row.start)}</td>
      <td>${printHtml(row.minutes)}</td><td><strong>${printHtml(row.title)}</strong>${row.notes ? `<div class="notes">${printHtml(row.notes)}</div>` : ""}</td>
      <td><div class="notes">${printHtml(row.roleAssignments ?? "")}</div>${row.responsibilityText ? `<div class="notes">${printHtml(row.responsibilityText)}</div>` : ""}</td>
      <td>${printHtml(row.songDetails)}</td></tr>`;
  });
  return `<section>      <h1>${printHtml(title)}</h1>${context ? `<p>${printHtml(context)}</p>` : ""}
      ${cancelled ? "<p><strong>Cancelled</strong></p>" : ""}
      ${responsible ? `<p>Responsible person: ${printHtml(responsible)}</p>` : ""}
      <table><caption>Service run sheet</caption><thead><tr>${agendaColumns.map(heading => `<th scope="col">${heading}</th>`).join("")}</tr></thead>
      <tbody>${rows.join("")}</tbody></table></section>`;
}

export function servicePlanPrintHtml(options: ServicePlanPrintOptions | ServicePlanPrintOptions[]): string {
  const plans = Array.isArray(options) ? options : [options];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Service run sheet</title>
      <style>
        @page { margin: 14mm; }
        body { font: 12px/1.4 Arial, sans-serif; color: #17211a; }
        section + section { break-before: page; }
        h1 { margin-bottom: 0; }
        table { width: 100%; border-collapse: collapse; }
        thead { display: table-header-group; }
        tr { break-inside: avoid; }
        th, td { border: 1px solid #aaa; padding: 6px; text-align: left; vertical-align: top; overflow-wrap: anywhere; }
        th { background: #eee; }
        .notes { white-space: pre-wrap; margin-top: 4px; }
        @media print { button { display: none; } }
      </style></head><body>
      <button type="button" id="print-run-sheet">Print run sheet${plans.length > 1 ? "s" : ""}</button>
${plans.map(servicePlanSectionHtml).join("")}</body></html>`;
}

export function openServicePlanPrint(options: ServicePlanPrintOptions | ServicePlanPrintOptions[]): boolean {
  const popup = window.open("", "_blank", "popup");
  if (!popup) return false;
  popup.opener = null;
  popup.document.open();
  popup.document.write(servicePlanPrintHtml(options));
  popup.document.close();
  popup.document.getElementById("print-run-sheet")?.addEventListener("click", () => popup.print());
  popup.focus();
  return true;
}
