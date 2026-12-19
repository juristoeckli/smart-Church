import type { ServiceEvent } from "@smart-church/contracts";

export function missingAttendance(events: readonly ServiceEvent[], today: string, from: string, to: string) {
  return events.filter(event => !event.attendanceRecordedAt && !event.importedFrom && !event.cancelledAt &&
    event.eventDate < today && (!from || event.eventDate >= from) && (!to || event.eventDate <= to))
    .sort((a, b) => b.eventDate.localeCompare(a.eventDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "")
      || a.title.localeCompare(b.title));
}
