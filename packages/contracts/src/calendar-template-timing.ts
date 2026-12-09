type CalendarTemplateFrequency = "daily" | "weekly" | "monthly" | "monthly_weekday" | "yearly" | "manual";

export type CalendarTemplateSeriesAdjustments = {
  excludedDayOffsets: number[];
  extraDates: Array<{ startMinuteOffset: number; endMinuteOffset: number }>;
};

export type CalendarTemplateTiming = {
  allDay: boolean;
  startMinute: number;
  durationMinutes: number;
  timeZone: string | null;
  recurrence: {
    frequency: CalendarTemplateFrequency;
    interval: number;
    weekdays?: number[];
    weekday?: number;
    weekOfMonth?: number;
    endAfterDays?: number;
    count?: number;
    dateOffsets?: number[];
    adjustments?: CalendarTemplateSeriesAdjustments;
  } | null;
};

const daysInCalendarRange = 3_652_059;
const minutesPerDay = 1440;
const calendarFrequencies: CalendarTemplateFrequency[] = ["daily", "weekly", "monthly", "monthly_weekday", "yearly", "manual"];

function integer(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function orderedIntegers(value: unknown, low: number, high: number, limit: number) {
  if (!Array.isArray(value) || value.length > limit || !value.every(item => integer(item, low, high))) return null;
  return [...new Set(value as number[])].sort((left, right) => left - right);
}

function relativeAdjustments(value: unknown, startMinute: number, allDay: boolean): CalendarTemplateSeriesAdjustments | null {
  if (!record(value) || Object.keys(value).length !== 2
    || !Object.hasOwn(value, "excludedDayOffsets") || !Object.hasOwn(value, "extraDates")) return null;
  const excludedDayOffsets = orderedIntegers(value.excludedDayOffsets, 0, daysInCalendarRange, 100);
  if (!excludedDayOffsets || !Array.isArray(value.excludedDayOffsets)
    || excludedDayOffsets.length !== value.excludedDayOffsets.length
    || !Array.isArray(value.extraDates) || value.extraDates.length > 100) return null;
  const starts = new Set(excludedDayOffsets.map(day => day * minutesPerDay + startMinute));
  const extraDates: CalendarTemplateSeriesAdjustments["extraDates"] = [];
  const maxOffset = daysInCalendarRange * minutesPerDay;
  for (const extra of value.extraDates) {
    if (!record(extra) || Object.keys(extra).length !== 2) return null;
    const { startMinuteOffset, endMinuteOffset } = extra;
    if (!integer(startMinuteOffset, -maxOffset, maxOffset) || !integer(endMinuteOffset, -maxOffset, maxOffset)
      || endMinuteOffset < startMinuteOffset || starts.has(startMinuteOffset)
      || (allDay && (startMinuteOffset % minutesPerDay !== 0 || endMinuteOffset % minutesPerDay !== 0
        || endMinuteOffset === startMinuteOffset))) return null;
    starts.add(startMinuteOffset);
    extraDates.push({ startMinuteOffset, endMinuteOffset });
  }
  return { excludedDayOffsets, extraDates: extraDates.sort((left, right) => left.startMinuteOffset - right.startMinuteOffset) };
}

function recurrenceForTemplate(value: unknown, startMinute: number, allDay: boolean): CalendarTemplateTiming["recurrence"] | undefined {
  if (value === null) return null;
  if (!record(value) || Object.keys(value).some(key =>
    !["frequency", "interval", "weekdays", "weekday", "weekOfMonth", "endAfterDays", "count", "dateOffsets", "adjustments"].includes(key))) return undefined;
  const { frequency, interval, weekdays, weekday, weekOfMonth, endAfterDays, count, dateOffsets } = value;
  if (!calendarFrequencies.some(candidate => candidate === frequency) || !integer(interval, 1, 365)
    || (endAfterDays !== undefined && !integer(endAfterDays, 0, daysInCalendarRange))
    || (count !== undefined && !integer(count, 1, 500))) return undefined;

  const result: NonNullable<CalendarTemplateTiming["recurrence"]> = {
    frequency: frequency as CalendarTemplateFrequency, interval,
    ...(endAfterDays !== undefined ? { endAfterDays } : {}), ...(count !== undefined ? { count } : {}),
  };
  if (weekdays !== undefined) {
    if (frequency !== "weekly") return undefined;
    const days = orderedIntegers(weekdays, 0, 6, 7);
    if (!days) return undefined;
    result.weekdays = days;
  }
  if (frequency === "monthly_weekday") {
    if (!integer(weekday, 0, 6) || (weekOfMonth !== -1 && !integer(weekOfMonth, 1, 4))) return undefined;
    result.weekday = weekday;
    result.weekOfMonth = weekOfMonth;
  } else if (weekday !== undefined || weekOfMonth !== undefined) return undefined;

  if (frequency === "manual") {
    const offsets = orderedIntegers(dateOffsets, 0, daysInCalendarRange, 100);
    if (!offsets?.length) return undefined;
    result.dateOffsets = offsets;
  } else if (dateOffsets !== undefined) return undefined;
  if (value.adjustments !== undefined) {
    const adjustments = relativeAdjustments(value.adjustments, startMinute, allDay);
    if (!adjustments) return undefined;
    result.adjustments = adjustments;
  }
  return result;
}

export function parseCalendarTemplateTiming(value: unknown): CalendarTemplateTiming | null {
  if (!record(value) || Object.keys(value).some(key =>
    !["allDay", "startMinute", "durationMinutes", "timeZone", "recurrence"].includes(key))) return null;
  const { allDay, startMinute, durationMinutes } = value;
  if (typeof allDay !== "boolean" || !integer(startMinute, 0, minutesPerDay - 1)
    || !integer(durationMinutes, 0, daysInCalendarRange * minutesPerDay)
    || (allDay && (startMinute !== 0 || durationMinutes === 0 || durationMinutes % minutesPerDay !== 0))) return null;

  let timeZone: string | null = null;
  if (value.timeZone !== null) {
    if (typeof value.timeZone !== "string" || !/^[A-Za-z][A-Za-z0-9_+/-]{0,79}$/.test(value.timeZone)) return null;
    try {
      timeZone = new Intl.DateTimeFormat("en", { timeZone: value.timeZone }).resolvedOptions().timeZone;
    } catch {
      return null;
    }
  }
  const recurrence = recurrenceForTemplate(value.recurrence, startMinute, allDay);
  return recurrence === undefined ? null : { allDay, startMinute, durationMinutes, timeZone, recurrence };
}
