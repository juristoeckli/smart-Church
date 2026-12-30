import { liveSegments, isZeroDurationSong, type ServicePlanItem, type TimedRunSheetItem } from "@smart-church/contracts";
export { timedRunSheet } from "@smart-church/contracts";

export function cueDate(serviceDate: string, dayOffset: number) {
  if (!dayOffset) return serviceDate;
  const day = new Date(serviceDate + "T00:00:00Z");
  day.setUTCDate(day.getUTCDate() + dayOffset);
  return day.toISOString().slice(0, 10);
}

export function nextTeamCue(plan: ServicePlanItem[], index: number, title: string, agendaItemId: string | undefined,
  cues: readonly ServicePlanItem[]) {
  const active = plan[index];
  if (!active || active.title !== title || (agendaItemId && active.agendaItemId !== agendaItemId)) return;
  const segments = liveSegments(plan);
  const current = segments.findIndex(segment => segment.anchor === index);
  if (current < 0) return;
  const visible = new Set(cues);
  for (const { start, end, anchor } of segments.slice(current + 1)) {
    const items = plan.slice(start, end).filter(item => !item.songRestricted && !item.isSectionHeading && visible.has(item));
    if (items.length) return { anchor: plan[anchor], items };
  }
}

export function scheduledTeamCue(plan: ServicePlanItem[], rows: TimedRunSheetItem[], minute: number,
  cues: readonly ServicePlanItem[]) {
  if (!cues.length) return;
  const visible = new Set(cues);
  const byAnchor = new Map(liveSegments(plan).map(segment => [plan[segment.anchor], segment]));
  for (const row of rows) {
    if (row.start <= minute) continue;
    const group = byAnchor.get(row.item);
    if (!group) continue;
    const items = plan.slice(group.start, group.end).filter(item => !item.songRestricted && !item.isSectionHeading && visible.has(item));
    if (items.length) return { anchor: row.item, items, minutesUntil: row.start - minute };
  }
}

export function runSheetSections(plan: readonly ServicePlanItem[]) {
  const sections = new Map<ServicePlanItem, string>();
  let heading: string | undefined;
  for (const [index, item] of plan.entries()) {
    if (item.timing !== plan[index - 1]?.timing) heading = undefined;
    if (item.isSectionHeading) {
      heading = item.songRestricted ? undefined : item.title.trim();
      continue;
    }
    const section = item.section?.trim() || heading;
    if (section && !item.songRestricted) sections.set(item, section);
  }
  return sections;
}

/** A zero-minute song shares its live segment. Report the excess once, on the last timed song. */
export const missingSlotLabels = {
  en: "No scheduled minutes", de: "Keine Minuten eingeplant",
  fr: "Aucune durée prévue", it: "Nessun minuto previsto",
};

export function songsWithoutScheduledMinutes(plan: ServicePlanItem[]) {
  const missing = new Set<number>();
  for (const { start, anchor, end } of liveSegments(plan)) {
    const slot = plan[anchor];
    if (slot.songRestricted || (slot.durationMinutes ?? 0) > 0) continue;
    for (let i = start; i < end; i++) {
      const item = plan[i];
      if (item.songId && !item.songRestricted && !item.isSectionHeading) missing.add(i);
    }
  }
  return missing;
}

export function songSegmentOverruns(plan: ServicePlanItem[], secondsByIndex: ReadonlyMap<number, number>) {
  return new Map(songTimingWarnings(plan, secondsByIndex).map(row => [row.last, row.excess]));
}

export function songTimingWarnings(plan: ServicePlanItem[], secondsByIndex: ReadonlyMap<number, number>) {
  const warnings: { anchor: number; last: number; excess: number; minutesNeeded: number }[] = [];
  for (const { start, end, anchor } of liveSegments(plan)) {
    const minutes = plan[anchor].durationMinutes;
    if (!minutes || minutes < 0 || plan[anchor].songRestricted) continue;
    let total = 0;
    let last = -1;
    for (let i = start; i < end; i++) {
      const item = plan[i];
      const seconds = secondsByIndex.get(i);
      if (!item.songId || item.songRestricted || item.isSectionHeading || item.arrangementUnavailable || !seconds) continue;
      total += seconds;
      last = i;
    }
    if (last >= 0 && total > minutes * 60) {
      warnings.push({ anchor, last, excess: total - minutes * 60, minutesNeeded: Math.ceil(total / 60) });
    }
  }
  return warnings;
}

export function scheduledSongGroups(plan: ServicePlanItem[]) {
  const groups = new Map<ServicePlanItem, ServicePlanItem[]>();
  for (const { start, anchor, end } of liveSegments(plan)) {
    const songs = plan.slice(start, end).filter((item, offset) => start + offset !== anchor && !item.isSectionHeading);
    if (songs.length) groups.set(plan[anchor], songs);
  }
  return groups;
}

export function untimedRunSheetItems(plan: ServicePlanItem[], rows: TimedRunSheetItem[]) {
  const timed = new Set(rows.filter(row => !isZeroDurationSong(row.item)).map(row => row.item));
  return liveSegments(plan).flatMap(({ start, anchor, end }) => timed.has(plan[anchor])
    ? [] : plan.slice(start, end).filter(item => !item.isSectionHeading));
}

export function scheduledRunSheetProgress(items: TimedRunSheetItem[], minute: number) {
  const current = items.find((entry) => entry.start <= minute && minute < entry.end);
  const next = items.find((entry) => entry.start > minute && !isZeroDurationSong(entry.item));
  return { current, next, minutesLeft: current ? current.end - minute : 0 };
}
