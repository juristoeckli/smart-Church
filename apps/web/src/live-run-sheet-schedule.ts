import { liveSegments, isZeroDurationSong, type ServicePlanItem, type TimedRunSheetItem } from "@smart-church/contracts";
export { timedRunSheet } from "@smart-church/contracts";

export function scheduledSongGroups(plan: ServicePlanItem[]) {
  const groups = new Map<ServicePlanItem, ServicePlanItem[]>();
  for (const { start, anchor, end } of liveSegments(plan)) {
    const songs = plan.slice(start, end).filter((item, offset) => start + offset !== anchor && !item.isSectionHeading);
    if (songs.length) groups.set(plan[anchor], songs);
  }
  return groups;
}

export function scheduledRunSheetProgress(items: TimedRunSheetItem[], minute: number) {
  const current = items.find((entry) => entry.start <= minute && minute < entry.end);
  const next = items.find((entry) => entry.start > minute && !isZeroDurationSong(entry.item));
  return { current, next, minutesLeft: current ? current.end - minute : 0 };
}
