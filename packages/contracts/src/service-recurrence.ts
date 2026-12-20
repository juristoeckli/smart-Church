import { calendarRepeatDayMatcher } from "./calendar-recurrence.js";
import type { EventRecurrence } from "./index.js";

export const serviceIntervals = ["weekly", "biweekly", "monthly", "monthly_weekday", "monthly_last"] as const;
const day = 86400000;

export function serviceRecurrenceDates(startDate: string, endDate: string, interval: EventRecurrence["interval"], excludedDates: readonly string[] = []) {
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
  if (!excludedDates.length) return dates;
  const excluded = new Set(excludedDates);
  if (excluded.size !== excludedDates.length || excluded.has(startDate) || excludedDates.some(date => !dates.includes(date))) return [];
  return dates.filter(date => !excluded.has(date));
}
