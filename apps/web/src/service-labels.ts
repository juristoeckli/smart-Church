import type { ServiceEvent } from "@smart-church/contracts";
import { translate } from "./i18n";

export function serviceTimeLabel(event: Pick<ServiceEvent, "startTime" | "endTime" | "isAllDay">) {
  if (event.isAllDay) return translate("events.allDay");
  const start = event.startTime?.slice(0, 5) ?? "";
  const end = event.endTime?.slice(0, 5);
  return start && end ? start + "–" + end + (end < start ? " (+1)" : "") : start;
}

export function serviceLabels(events: ServiceEvent[], separateDate = false) {
  const groups = new Map<string, { label: string; ids: string[] }>();
  for (const event of events) {
    const time = serviceTimeLabel(event);
    const label = [separateDate ? undefined : event.eventDate, event.title, time, event.location?.trim(), event.room?.trim()].filter(Boolean).join(" · ");
    const key = JSON.stringify([event.eventDate, label]);
    const group = groups.get(key) ?? { label, ids: [] };
    group.ids.push(event.id);
    groups.set(key, group);
  }
  const labels = new Map<string, string>();
  for (const { label, ids } of groups.values()) {
    // Resolve identical display names independently of selection or API order.
    ids.sort().forEach((id, index) => labels.set(id, ids.length > 1 ? label + " · #" + (index + 1) : label));
  }
  return (event: ServiceEvent) => labels.get(event.id) ?? event.title;
}
