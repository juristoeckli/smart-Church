import { calendarRepeatDayMatcher, parseCalendarTemplateTiming, type CalendarTemplateTiming } from "@smart-church/contracts";
import type { InitialSeriesAdjustments, initialSeriesAdjustmentsPayload } from "./CalendarInitialSeriesAdjustments";

type Frequency = NonNullable<CalendarTemplateTiming["recurrence"]>["frequency"];

export type AppointmentRecurrence = {
  frequency: Frequency; interval: number; weekdays: number[]; weekday?: number; weekOfMonth?: number;
  endsOn?: string; count?: number; dates?: string[];
};

export type AppointmentTimingDraft = {
  startsAt: string; endsAt: string; allDay: boolean; timeZone: string; repeat: boolean; frequency: Frequency;
  interval: number; weekdays: number[]; weekday: number; weekOfMonth: number; endsOn: string; count: string; manualDates: string;
};

const minuteMs = 60_000;
const minutesPerDay = 1440;
const dayMs = minuteMs * minutesPerDay;

function dayTimestamp(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || day.startsWith("0000-")) return Number.NaN;
  const value = new Date(day + "T00:00:00Z");
  return Number.isFinite(value.getTime()) && value.toISOString().slice(0, 10) === day ? value.getTime() : Number.NaN;
}

function isLastWeekdayOfMonth(day: number, date: Date) {
  return new Date(day + 7 * dayMs).getUTCMonth() !== date.getUTCMonth();
}

function wallTimestamp(value: string) {
  const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(value);
  if (!match || Number(match[2]) > 23 || Number(match[3]) > 59 || Number(match[4] ?? 0) > 59) return Number.NaN;
  return dayTimestamp(match[1]) + (Number(match[2]) * 60 + Number(match[3])) * minuteMs + Number(match[4] ?? 0) * 1000;
}

function formatWallMinute(timestamp: number) {
  const date = new Date(timestamp);
  if (!Number.isFinite(date.getTime())) return "";
  const value = date.toISOString().slice(0, 16);
  return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) && !value.startsWith("0000-") ? value : "";
}

export function appointmentRecurrenceFromDraft(draft: AppointmentTimingDraft): AppointmentRecurrence | null {
  if (!draft.repeat) return null;
  return {
    frequency: draft.frequency, interval: draft.interval, weekdays: draft.frequency === "weekly" ? draft.weekdays : [],
    ...(draft.frequency === "monthly_weekday" ? { weekday: draft.weekday, weekOfMonth: draft.weekOfMonth } : {}),
    ...(draft.endsOn ? { endsOn: draft.endsOn } : {}), ...(draft.count ? { count: Number(draft.count) } : {}),
    ...(draft.frequency === "manual" ? { dates: draft.manualDates.split(",").map((date) => date.trim()).filter(Boolean) } : {}),
  };
}

export function captureAppointmentTemplateTiming({ startsAt, endsAt, allDay, timeZone, recurrence, seriesStartsAt = startsAt, adjustments }: {
  startsAt: string; endsAt: string; allDay: boolean; timeZone: string | null;
  recurrence: AppointmentRecurrence | null; seriesStartsAt?: string;
  adjustments?: ReturnType<typeof initialSeriesAdjustmentsPayload>;
}, allowInvalidRecurrence = false): CalendarTemplateTiming | undefined {
  const start = wallTimestamp(startsAt);
  const end = wallTimestamp(endsAt);
  const startDay = dayTimestamp(startsAt.slice(0, 10));
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return undefined;
  const timing = {
    allDay, timeZone: timeZone || null,
    startMinute: allDay ? 0 : Math.floor((start - startDay) / minuteMs),
    durationMinutes: allDay ? Math.max(1, Math.ceil((end - startDay) / dayMs)) * minutesPerDay
      : Math.floor(end / minuteMs) - Math.floor(start / minuteMs),
    recurrence: null,
  };
  if (!recurrence) return parseCalendarTemplateTiming(timing) ?? undefined;
  const seriesDay = dayTimestamp(seriesStartsAt.slice(0, 10));
  const offset = (date: string) => (dayTimestamp(date) - seriesDay) / dayMs;
  const rule = {
    frequency: recurrence.frequency, interval: recurrence.interval ?? 1,
    ...(recurrence.frequency === "weekly" ? { weekdays: recurrence.weekdays ?? [] } : {}),
    ...(recurrence.frequency === "monthly_weekday" ? { weekday: recurrence.weekday, weekOfMonth: recurrence.weekOfMonth } : {}),
    ...(recurrence.endsOn !== undefined ? { endAfterDays: offset(recurrence.endsOn) } : {}),
    ...(recurrence.count !== undefined ? { count: recurrence.count } : {}),
    ...(recurrence.frequency === "manual" ? { dateOffsets: (recurrence.dates ?? []).map(offset) } : {}),
    ...(adjustments ? { adjustments: {
      excludedDayOffsets: (adjustments.excludedDates ?? []).map(offset),
      extraDates: (adjustments.extraDates ?? []).map(({ startsAt, endsAt }) => ({
        startMinuteOffset: (wallTimestamp(startsAt) - seriesDay) / minuteMs,
        endMinuteOffset: (wallTimestamp(endsAt) - seriesDay) / minuteMs,
      })),
    } } : {}),
  };
  return parseCalendarTemplateTiming({ ...timing, recurrence: rule })
    ?? (allowInvalidRecurrence ? parseCalendarTemplateTiming(timing) ?? undefined : undefined);
}

export function timingFromAppointmentTemplate(timing: CalendarTemplateTiming, selectedDay: string): AppointmentTimingDraft | undefined {
  const day = dayTimestamp(selectedDay);
  if (!Number.isFinite(day)) return undefined;
  const start = day + timing.startMinute * minuteMs;
  const startsAt = formatWallMinute(start);
  const endsAt = formatWallMinute(start + timing.durationMinutes * minuteMs);
  const dateAtOffset = (offset: number) => formatWallMinute(day + offset * dayMs).slice(0, 10);
  const rule = timing.recurrence;
  const endsOn = rule?.endAfterDays !== undefined ? dateAtOffset(rule.endAfterDays) : "";
  const manualDates = rule?.dateOffsets?.map(dateAtOffset) ?? [];
  if (!startsAt || !endsAt || (rule?.endAfterDays !== undefined && !endsOn) || manualDates.some(date => !date)) return undefined;
  const selected = new Date(day);
  return {
    startsAt, endsAt, allDay: timing.allDay, timeZone: timing.timeZone ?? "",
    repeat: Boolean(rule), frequency: rule?.frequency ?? "weekly", interval: rule?.interval ?? 1, weekdays: rule?.weekdays ?? [],
    weekday: rule?.weekday ?? selected.getUTCDay(),
    weekOfMonth: rule?.weekOfMonth ?? (isLastWeekdayOfMonth(day, selected) ? -1 : Math.floor((selected.getUTCDate() - 1) / 7) + 1),
    endsOn, count: rule?.count === undefined ? "" : String(rule.count), manualDates: manualDates.join(", "),
  };
}

export function seriesAdjustmentsFromAppointmentTemplate(timing: CalendarTemplateTiming, selectedDay: string): InitialSeriesAdjustments | undefined {
  const adjustments = timing.recurrence?.adjustments;
  if (!adjustments) return { excludedDates: [], extraDates: [] };
  const day = dayTimestamp(selectedDay);
  const excludedDates = adjustments.excludedDayOffsets.map(offset => formatWallMinute(day + offset * dayMs).slice(0, 10));
  if (excludedDates.some(date => !date)) return undefined;
  const extraDates: InitialSeriesAdjustments["extraDates"] = [];
  for (const { startMinuteOffset, endMinuteOffset } of adjustments.extraDates) {
    const startsAt = formatWallMinute(day + startMinuteOffset * minuteMs);
    const exclusiveEnd = day + endMinuteOffset * minuteMs;
    const payloadEnd = formatWallMinute(exclusiveEnd);
    const endsAt = timing.allDay ? formatWallMinute(exclusiveEnd - dayMs) : payloadEnd;
    if (!startsAt || !payloadEnd || !endsAt) return undefined;
    extraDates.push({ startsAt: startsAt + ":00", endsAt: endsAt + ":00" });
  }
  return { excludedDates, extraDates };
}

export function matchesMonthlyTemplateStart(draft: AppointmentTimingDraft) {
  if (!draft.repeat || draft.frequency !== "monthly_weekday") return true;
  const day = dayTimestamp(draft.startsAt.slice(0, 10));
  const start = new Date(day);
  const ordinalMatches = draft.weekOfMonth === -1
    ? isLastWeekdayOfMonth(day, start)
    : Math.floor((start.getUTCDate() - 1) / 7) + 1 === draft.weekOfMonth;
  return start.getUTCDay() === draft.weekday && ordinalMatches;
}

function recurringDayMatcher(start: number, rule: AppointmentRecurrence) {
  const interval = Math.min(365, Math.max(1, Math.floor(Number(rule.interval) || 1)));
  const count = rule.count !== undefined && Number.isInteger(rule.count) && rule.count >= 1 && rule.count <= 500 ? rule.count : undefined;
  const through = rule.endsOn ? dayTimestamp(rule.endsOn) : Infinity;
  if (rule.frequency === "manual") {
    const dates = [...new Set((rule.dates ?? []).map(dayTimestamp))]
      .filter(day => day >= start && day <= through).sort((left, right) => left - right);
    const regular = new Set(dates.slice(0, count ?? dates.length));
    return (day: number) => regular.has(day);
  }
  const matchesDay = calendarRepeatDayMatcher(start, rule);
  const matchesPattern = (day: number) => day <= through && matchesDay(day);

  if (count === undefined) return matchesPattern;
  if (rule.frequency === "daily") return (day: number) => matchesPattern(day) && (day - start) / (dayMs * interval) < count;

  const regular = new Set<number>();
  let next = start;
  return (day: number) => {
    if (!matchesPattern(day)) return false;
    while (next <= day && regular.size < count) {
      if (matchesPattern(next)) regular.add(next);
      const current = new Date(next);
      if (rule.frequency === "weekly") {
        next += (current.getUTCDay() === 0 ? 7 * (interval - 1) + 1 : 1) * dayMs;
      } else if (new Date(next + dayMs).getUTCMonth() === current.getUTCMonth()) {
        next += dayMs;
      } else {
        current.setUTCDate(1);
        if (rule.frequency === "yearly") current.setUTCFullYear(current.getUTCFullYear() + interval);
        else current.setUTCMonth(current.getUTCMonth() + interval);
        next = current.getTime();
      }
    }
    return regular.has(day);
  };
}

export function reviewAppointmentSeriesAdjustments(
  draft: Pick<AppointmentTimingDraft, "startsAt">, rule: AppointmentRecurrence, adjustments: NonNullable<ReturnType<typeof initialSeriesAdjustmentsPayload>>,
) {
  const review = { excludedDates: [] as string[], extraStarts: [] as string[] };
  const initial = wallTimestamp(draft.startsAt);
  const start = dayTimestamp(draft.startsAt.slice(0, 10));
  if (!Number.isFinite(initial) || !Number.isFinite(start)) return review;

  const isRegular = recurringDayMatcher(start, rule);
  review.excludedDates = (adjustments.excludedDates ?? []).filter(date => !isRegular(dayTimestamp(date)));
  review.extraStarts = (adjustments.extraDates ?? []).filter(({ startsAt }) => {
    const date = dayTimestamp(startsAt.slice(0, 10));
    return wallTimestamp(startsAt) - date === initial - start && isRegular(date);
  }).map(({ startsAt }) => startsAt);
  return review;
}
