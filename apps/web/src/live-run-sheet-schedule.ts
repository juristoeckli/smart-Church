import type { TimedRunSheetItem } from "@smart-church/contracts";
export { timedRunSheet } from "@smart-church/contracts";

export function scheduledRunSheetProgress(items: TimedRunSheetItem[], minute: number) {
  const current = items.find((entry) => entry.start <= minute && minute < entry.end);
  const next = items.find((entry) => entry.start > minute);
  return { current, next, minutesLeft: current ? current.end - minute : 0 };
}
