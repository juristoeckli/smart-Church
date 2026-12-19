type ExportAppointment = {
  appointmentId: string; originalOccurrenceStartAt?: string; occurrenceStartAt: string; occurrenceEndAt: string;
  title: string; subtitle: string; place: string; calendarName: string; allDay: boolean;
  resourceWindow?: { startsAt: string; endsAt: string } | null;
  roles: string; linkedSchedule: string;
};

function escapeText(value: string) {
  return value.replace(/\\/g,"\\\\").replace(/\r\n?|\n/g,"\\n").replace(/[;,]/g,"\\$&");
}

function fold(line: string) {
  const encoder = new TextEncoder();
  let result = "", bytes = 0;
  for (const character of line) {
    const length = encoder.encode(character).length;
    if (bytes + length > 75) {
      result += "\r\n ";
      bytes = 1;
    }
    result += character;
    bytes += length;
  }
  return result;
}

const stamp = (date: Date) => date.toISOString().slice(0,19).replace(/[-:]/g,"") + "Z";

export function calendarSnapshot(rows: ExportAppointment[], now = new Date()) {
  const lines = ["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Smart-Church//Calendar snapshot//EN","CALSCALE:GREGORIAN"];
  for (const row of rows) {
    const original = row.originalOccurrenceStartAt ?? row.occurrenceStartAt;
    lines.push("BEGIN:VEVENT","UID:" + encodeURIComponent(row.appointmentId + "-" + original) + "@smart-church",
      "DTSTAMP:" + stamp(now),"CLASS:PRIVATE","SUMMARY:" + escapeText(row.title));
    if (row.allDay) {
      const start = row.occurrenceStartAt.slice(0,10);
      const end = row.occurrenceEndAt.slice(0,10);
      const exclusive = new Date(end + "T00:00:00Z");
      if (end <= start || !/^T00:00(?::00)?$/.test(row.occurrenceEndAt.slice(10))) exclusive.setUTCDate(exclusive.getUTCDate()+1);
      lines.push("DTSTART;VALUE=DATE:" + start.replaceAll("-",""),"DTEND;VALUE=DATE:" + stamp(exclusive).slice(0,8));
    } else {
      if (!row.resourceWindow) throw new Error("Missing appointment time");
      const start = new Date(row.resourceWindow.startsAt), end = new Date(row.resourceWindow.endsAt);
      if (!Number.isFinite(end.valueOf()) || end < start) throw new Error("Invalid appointment time");
      lines.push("DTSTART:" + stamp(start));
      if (end > start) lines.push("DTEND:" + stamp(end));
    }
    if (row.place) lines.push("LOCATION:" + escapeText(row.place));
    const description = [row.calendarName,row.subtitle,row.roles,row.linkedSchedule].filter(Boolean).join("\n");
    if (description) lines.push("DESCRIPTION:" + escapeText(description));
    lines.push("END:VEVENT");
  }
  return [...lines,"END:VCALENDAR"].map(fold).join("\r\n") + "\r\n";
}
