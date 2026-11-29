import type { ServiceEvent } from "@smart-church/contracts";

type SongUsageEvent = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime">;

export function buildWorshipSongUsage(events: readonly ServiceEvent[], today: string, days: number | null) {
  const start = new Date(today + "T00:00:00Z");
  if (days !== null) start.setUTCDate(start.getUTCDate() - days);
  const since = days === null ? "" : start.toISOString().slice(0, 10);
  const usage = new Map<string, SongUsageEvent[]>();
  const seen = new Set<string>();
  for (const event of events) {
    if (event.cancelledAt || event.eventDate >= today || event.eventDate < since || seen.has(event.id)) continue;
    seen.add(event.id);
    for (const id of new Set(event.timePlan?.map(item => item.songId))) {
      if (!id) continue;
      const history = usage.get(id) ?? [];
      history.push({ id: event.id, title: event.title, eventDate: event.eventDate, startTime: event.startTime });
      usage.set(id, history);
    }
  }
  for (const history of usage.values()) history.sort((a, b) =>
    b.eventDate.localeCompare(a.eventDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "") || a.title.localeCompare(b.title));
  return usage;
}
