import { calendarRepeatDayMatcher } from "./calendar-recurrence.js";
import type { EventRecurrence } from "./index.js";

export const serviceIntervals = ["weekly", "biweekly", "monthly", "monthly_weekday", "monthly_last"] as const;
const day = 86400000;

export function serviceRecurrenceDates(startDate: string, endDate: string, interval: EventRecurrence["interval"], excludedDates: readonly string[] = [],
  movedDates: EventRecurrence["movedDates"] = []) {
  const start = Date.parse(startDate + "T00:00:00Z");
  const end = Date.parse(endDate + "T00:00:00Z");
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start || end - start > 366 * day
    || new Date(start).toISOString().slice(0, 10) !== startDate || new Date(end).toISOString().slice(0, 10) !== endDate) return [];
  const anchor = new Date(start);
  const weekday = interval === "monthly_weekday" || interval === "monthly_last";
  const matches = calendarRepeatDayMatcher(start, weekday ? {
    frequency: "monthly_weekday", weekday: anchor.getUTCDay(),
    weekOfMonth: interval === "monthly_last" ? -1 : Math.ceil(anchor.getUTCDate() / 7),
  } : { frequency: "weekly", interval: interval === "biweekly" ? 2 : 1 });
  if (weekday && !matches(start)) return [];
  const dates: string[] = [];
  for (let time = start; time <= end; time += day) {
    const date = new Date(time);
    // Fixed dates retain the existing month-end clamp without drifting in March.
    if (interval === "monthly" ? date.getUTCDate() === anchor.getUTCDate() ||
      (date.getUTCDate() < anchor.getUTCDate() && new Date(time + day).getUTCDate() === 1) : matches(time)) {
      dates.push(date.toISOString().slice(0, 10));
    }
  }
  if (!excludedDates.length && !movedDates.length) return dates;
  const excluded = new Set(excludedDates);
  if (excluded.size !== excludedDates.length || excluded.has(startDate) || excludedDates.some(date => !dates.includes(date))) return [];
  const moves = new Map<string, string>();
  for (const { from, to } of movedDates) {
    const target = Date.parse(to + "T00:00:00Z");
    if (from === startDate || !dates.includes(from) || moves.has(from) || excluded.has(from)
      || !Number.isFinite(target) || new Date(target).toISOString().slice(0, 10) !== to
      || target <= start || target - start > 366 * day) return [];
    moves.set(from, to);
  }
  const scheduled = dates.filter(date => !excluded.has(date)).map(date => moves.get(date) ?? date);
  return new Set(scheduled).size === scheduled.length ? scheduled.sort() : [];
}

export function seriesDutyRosters<T extends { contactId?: string }>(dates: readonly string[], positions: readonly T[],
  openDuties: EventRecurrence["openDuties"] = []) {
  const rosters = new Map(dates.map(date => [date, [...positions]]));
  for (const { date, positionIndex, contactId } of openDuties) {
    const roster = rosters.get(date);
    if (!roster || !Number.isInteger(positionIndex) || roster[positionIndex]?.contactId?.toLowerCase() !== contactId.toLowerCase()) return null;
    const open = { ...roster[positionIndex] };
    delete open.contactId;
    roster[positionIndex] = open;
  }
  return rosters;
}

// A grant is valid through its expiry date. Only the latest actual assignment
// for each slot needs checking, even when the same person has multiple roles.
export function lastDutyDates(rosters: ReadonlyMap<string, readonly { contactId?: string }[]>) {
  const latest: (string | undefined)[] = [];
  for (const [date, roster] of rosters) {
    roster.forEach((position, index) => {
      if (position.contactId && date > (latest[index] ?? "")) latest[index] = date;
    });
  }
  return latest;
}
