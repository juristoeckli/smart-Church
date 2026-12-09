import { parseCalendarTemplateTiming, type CalendarTemplateTiming } from "@smart-church/contracts";
import { emptyInitialSeriesAdjustments, type InitialSeriesAdjustments, type initialSeriesAdjustmentsPayload } from "./CalendarInitialSeriesAdjustments";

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
  if (!adjustments) return emptyInitialSeriesAdjustments();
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
