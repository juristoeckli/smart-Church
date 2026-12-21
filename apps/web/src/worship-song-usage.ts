import type { ServiceEvent, ServicePlanTemplate, WorshipSong } from "@smart-church/contracts";

type SongUsageEvent = Pick<ServiceEvent, "id" | "title" | "eventDate" | "startTime"> & { arrangements: (string | undefined)[]; cues: { index: number; title: string; arrangementId?: string; date: string; time: string; minutes?: number }[] };

export function songTemplateIndex(plans: readonly ServicePlanTemplate[]) {
  const index = new Map<string, { plan: ServicePlanTemplate; indices: number[] }[]>();
  for (const plan of plans) {
    if (!plan.active) continue;
    const references = new Map<string, number[]>();
    plan.items.forEach((item, position) => {
      if (!item.songId || item.songRestricted || item.isSectionHeading) return;
      const indices = references.get(item.songId) ?? [];
      indices.push(position);
      references.set(item.songId, indices);
    });
    for (const [id, indices] of references) {
      const matches = index.get(id) ?? [];
      matches.push({ plan, indices });
      index.set(id, matches);
    }
  }
  return index;
}

export function affectedSongTemplates(plans: readonly ServicePlanTemplate[], songId: string,
  defaultChanged: boolean, removed: ReadonlySet<string>) {
  return plans.flatMap(plan => {
    if (!plan.active) return [];
    const items = plan.items.flatMap((item, index) => {
      if (item.songId !== songId || item.songRestricted || item.arrangementUnavailable || item.isSectionHeading) return [];
      if (item.arrangementId ? !removed.has(item.arrangementId) : !defaultChanged) return [];
      return [{ number: index + 1, title: item.title, arrangementId: item.arrangementId }];
    });
    return items.length ? [{ id: plan.id, name: plan.name, items }] : [];
  });
}

export type SongUsageRange = { from?: string; to?: string; includeUpcoming?: boolean };

export function buildWorshipSongUsage(events: readonly ServiceEvent[], today: string, period: number | SongUsageRange | null,
  upcoming = false, activeDefaults?: ReadonlyMap<string, string | undefined>,
  selection: "all" | "default" | "unavailable" = "all",
  schedule?: typeof import("@smart-church/contracts").scheduleServicePlan) {
  let range: SongUsageRange = {};
  if (typeof period === "number") {
    const start = new Date(today + "T00:00:00Z");
    start.setUTCDate(start.getUTCDate() + (upcoming ? period - 1 : -period));
    const boundary = start.toISOString().slice(0, 10);
    range = upcoming ? { to: boundary } : { from: boundary };
  } else if (period) range = period;
  const { from, to } = range;
  const usage = new Map<string, SongUsageEvent[]>();
  const seen = new Set<string>();
  for (const event of events) {
    if (event.cancelledAt || (upcoming ? event.eventDate < today : !range.includeUpcoming && event.eventDate >= today) || seen.has(event.id)) continue;
    if ((from && event.eventDate < from) || (to && event.eventDate > to)) continue;
    seen.add(event.id);
    const times = !event.isAllDay && event.timePlan?.some(item => item.songId && !item.songRestricted)
      ? schedule?.(event.timePlan, event.startTime) : null;
    const bySong = new Map<string, SongUsageEvent["cues"]>();
    for (const [index, item] of (event.timePlan ?? []).entries()) {
      if (!item.songId || item.songRestricted || item.isSectionHeading) continue;
      const cues = bySong.get(item.songId) ?? [];
      // A current default can resolve a planned service, but cannot establish what was played in the past.
      const plannedDefault = event.eventDate >= today ? activeDefaults?.get(item.songId) : undefined;
      if (selection === "default" && (item.arrangementUnavailable || item.arrangementId != null || !plannedDefault)) continue;
      if (selection === "unavailable" && !item.arrangementUnavailable) continue;
      const timing = times?.[index];
      const date = timing?.dayOffset
        ? new Date(Date.parse(event.eventDate + "T00:00:00Z") + timing.dayOffset * 86400000).toISOString().slice(0, 10)
        : event.eventDate;
      cues.push({ index, title: item.title, date, time: event.isAllDay ? "" : timing?.startTime ?? item.startTime ?? "",
        minutes: item.durationMinutes, arrangementId: item.arrangementUnavailable ? undefined : item.arrangementId ?? plannedDefault });
      bySong.set(item.songId, cues);
    }
    for (const [id, cues] of bySong) {
      const history = usage.get(id) ?? [];
      history.push({ id: event.id, title: event.title, eventDate: event.eventDate, startTime: event.isAllDay ? "" : event.startTime ?? "", cues, arrangements: [...new Set(cues.map(cue => cue.arrangementId))] });
      usage.set(id, history);
    }
  }
  for (const history of usage.values()) history.sort((a, b) =>
    (upcoming ? 1 : -1) * (a.eventDate.localeCompare(b.eventDate) || (a.startTime ?? "").localeCompare(b.startTime ?? ""))
    || a.title.localeCompare(b.title));
  return usage;
}

/** Count a service once even when multiple matching versions were scheduled. */
export function matchingArrangementUsage(usage: ReadonlyMap<string, SongUsageEvent[]>, allowed: ReadonlyMap<string, ReadonlySet<string>>) {
  const result = new Map<string, SongUsageEvent[]>();
  for (const [songId, versions] of allowed) {
    const history = usage.get(songId);
    if (!history || !versions.size) continue;
    const matches = history.flatMap(event => {
      const arrangements = event.arrangements.filter(id => id !== undefined && versions.has(id));
      return arrangements.length ? [{ ...event, arrangements, cues: event.cues.filter(cue => cue.arrangementId !== undefined && versions.has(cue.arrangementId)) }] : [];
    });
    if (matches.length) result.set(songId, matches);
  }
  return result;
}

export function usageArrangementNames(song: WorshipSong, event: SongUsageEvent) {
  return event.arrangements.flatMap(id => {
    const arrangement = id && song.arrangements.find(item => item.id === id);
    return arrangement ? [arrangement.name] : [];
  });
}

export function songOccurrenceRows(songs: readonly WorshipSong[], usage: ReadonlyMap<string, SongUsageEvent[]>) {
  return songs.flatMap(song => {
    const history = usage.get(song.id) ?? [];
    return history.flatMap(event => event.cues.map(cue => {
      const arrangement = cue.arrangementId && song.arrangements.find(option => option.id === cue.arrangementId);
      return [song.title, song.authors ?? "", song.ccliNumber ?? "", history.length, event.eventDate, event.startTime,
        event.title, arrangement ? arrangement.name : "", cue.index + 1, cue.title, cue.date, cue.time, cue.minutes ?? ""];
    }));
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
