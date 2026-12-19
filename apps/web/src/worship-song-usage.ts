import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";

type SongUsageEvent = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime"> & { arrangements: (string | undefined)[] };

export type SongUsageRange = { from?: string; to?: string };

export function buildWorshipSongUsage(events: readonly ServiceEvent[], today: string, period: number | SongUsageRange | null) {
  let range: SongUsageRange = {};
  if (typeof period === "number") {
    const start = new Date(today + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() - period);
    range = { from: start.toISOString().slice(0, 10) };
  } else if (period) range = period;
  const { from, to } = range;
  const usage = new Map<string, SongUsageEvent[]>();
  const seen = new Set<string>();
  for (const event of events) {
    if (event.cancelledAt || event.eventDate >= today || seen.has(event.id)) continue;
    if ((from && event.eventDate < from) || (to && event.eventDate > to)) continue;
    seen.add(event.id);
    const bySong = new Map<string, Set<string | undefined>>();
    for (const item of event.timePlan ?? []) {
      if (!item.songId || item.songRestricted || item.isSectionHeading) continue;
      const versions = bySong.get(item.songId) ?? new Set<string | undefined>();
      versions.add(item.arrangementId);
      bySong.set(item.songId, versions);
    }
    for (const [id, versions] of bySong) {
      const history = usage.get(id) ?? [];
      history.push({ id: event.id, title: event.title, eventDate: event.eventDate, startTime: event.isAllDay ? "" : event.startTime, arrangements: [...versions] });
      usage.set(id, history);
    }
  }
  for (const history of usage.values()) history.sort((a, b) =>
    b.eventDate.localeCompare(a.eventDate) || (b.startTime ?? "").localeCompare(a.startTime ?? "") || a.title.localeCompare(b.title));
  return usage;
}

export function usageArrangementNames(song: WorshipSong, event: SongUsageEvent) {
  return event.arrangements.flatMap(id => {
    const arrangement = id && song.arrangements.find(item => item.id === id);
    return arrangement ? [arrangement.name] : [];
  });
}

export function songUsageRows(songs: readonly WorshipSong[], usage: ReadonlyMap<string, SongUsageEvent[]>) {
  return songs.flatMap(song => {
    const history = usage.get(song.id) ?? [];
    const fields = [song.title, song.authors ?? "", song.ccliNumber ?? "", history.length];
    if (!history.length) return [[...fields, "", "", "", ""]];
    return history.map(event => [...fields, event.eventDate, event.startTime, event.title,
      usageArrangementNames(song, event).join(" · ")]);
  });
}
