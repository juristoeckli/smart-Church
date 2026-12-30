import type { ServiceEvent } from "@smart-church/contracts";
import { translate } from "./i18n";

export function serviceLabels(events: ServiceEvent[]) {
  const groups = new Map<string, string[]>();
  for (const event of events) {
    const start = event.startTime?.slice(0, 5);
    const end = event.endTime?.slice(0, 5);
    const time = event.isAllDay ? translate("events.allDay") :
      start && end ? start + "–" + end + (end < start ? " (+1)" : "") : start;
    const label = [event.eventDate, event.title, time, event.location?.trim(), event.room?.trim()].filter(Boolean).join(" · ");
    const ids = groups.get(label) ?? [];
    ids.push(event.id);
    groups.set(label, ids);
  }
  const labels = new Map<string, string>();
  for (const [label, ids] of groups) {
    // Resolve identical display names independently of selection or API order.
    ids.sort().forEach((id, index) => labels.set(id, ids.length > 1 ? label + " · #" + (index + 1) : label));
  }
  return (event: ServiceEvent) => labels.get(event.id) ?? event.title;
}
