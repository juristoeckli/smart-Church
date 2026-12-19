import { calendarOccurrenceExists, cleanLocalDateTime, type Recurrence } from "../../calendar-occurrences.js";
import { appointmentInstants, canonicalTimeZone } from "../../calendar-time.js";
import { countedCalendarOccurrenceStarts } from "./counted-occurrences.js";

const adjustmentLimit = 100;
const dateOnly = /^(?!0000)\d{4}-\d{2}-\d{2}$/;
const dateTimeSchema = { type: "string", minLength: 16, maxLength: 25 } as const;

type ExtraDate = { startsAt: string; endsAt: string };
type Series = { startsAt: string; endsAt: string; recurrence?: Recurrence | null; allDay?: boolean };
type NormalizedAdjustments = { excludedStarts: string[]; extraDates: ExtraDate[] };

export type NewCalendarSeriesAdjustmentsInput = { excludedDates?: string[]; extraDates?: ExtraDate[] };

export const newCalendarSeriesAdjustmentsSchema = {
  type: "object",
  additionalProperties: false,
  properties: {
    excludedDates: { type: "array", maxItems: adjustmentLimit, uniqueItems: true,
      items: { type: "string", minLength: 10, maxLength: 10, pattern: dateOnly.source } },
    extraDates: { type: "array", maxItems: adjustmentLimit, items: {
      type: "object", additionalProperties: false, required: ["startsAt", "endsAt"],
      properties: { startsAt: dateTimeSchema, endsAt: dateTimeSchema },
    } },
  },
} as const;

function validCalendarDate(date: unknown): date is string {
  return typeof date === "string" && date.length === 10 && dateOnly.test(date)
    && cleanLocalDateTime(date + "T00:00:00") !== null;
}

export function normalizeNewCalendarSeriesAdjustments(
  input: NewCalendarSeriesAdjustmentsInput | undefined, series: Series, authoredZone: string,
): NormalizedAdjustments | string {
  if (input === undefined) return { excludedStarts: [], extraDates: [] };
  if (!series.recurrence) return "Initial skipped and extra dates require a repeating appointment.";
  if (!input || Array.isArray(input) || typeof input !== "object") return "Choose valid series date adjustments.";

  const { excludedDates = [], extraDates = [] } = input;
  if (!Array.isArray(excludedDates) || !Array.isArray(extraDates)
    || excludedDates.length > adjustmentLimit || extraDates.length > adjustmentLimit) {
    return "Choose up to 100 skipped dates and 100 extra dates.";
  }
  const seriesStart = cleanLocalDateTime(series.startsAt);
  if (!seriesStart) return "Choose a valid series start time.";
  const rule = series.recurrence;
  if ((rule.endsOn != null && !validCalendarDate(rule.endsOn))
    || (rule.frequency === "manual" && (!Array.isArray(rule.dates) || !rule.dates.every(validCalendarDate)))) {
    return "Choose valid recurrence dates before adding skipped or extra dates.";
  }
  const seriesClock = seriesStart.slice(10);
  const excludedStarts: string[] = [];
  const excluded = new Set<string>();
  for (const date of excludedDates) {
    if (!validCalendarDate(date)) {
      return "Choose valid skipped dates.";
    }
    const original = date + seriesClock;
    if (excluded.has(original)) return "Choose each skipped date once.";
    excludedStarts.push(original);
    excluded.add(original);
  }

  const normalizedExtras: ExtraDate[] = [];
  const extraStarts = new Set<string>();
  const timeZone = extraDates.length && !series.allDay ? canonicalTimeZone(authoredZone) : null;
  for (const extra of extraDates) {
    const startsAt = cleanLocalDateTime(extra?.startsAt);
    const endsAt = cleanLocalDateTime(extra?.endsAt);
    if (!startsAt || !endsAt || startsAt.startsWith("0000-") || endsAt.startsWith("0000-") || endsAt < startsAt) {
      return "Choose valid start and end times for each extra date.";
    }
    if (!series.allDay && (!timeZone || appointmentInstants(startsAt, endsAt, timeZone)?.shifted !== false)) {
      return "Choose extra-date start and end times that exist in the appointment's time zone.";
    }
    if (excluded.has(startsAt) || extraStarts.has(startsAt)) {
      return "Each extra date needs a distinct occurrence start.";
    }
    extraStarts.add(startsAt);
    normalizedExtras.push({ startsAt, endsAt });
  }

  const row = { starts_at: seriesStart, recurrence: series.recurrence };
  const latest = [...excludedStarts, ...extraStarts].sort().at(-1);
  const counted = latest && row.recurrence.count ? new Set(countedCalendarOccurrenceStarts(row, latest)) : null;
  const isRegular = (original: string) => counted ? counted.has(original) : calendarOccurrenceExists(row, original);
  if (excludedStarts.some(original => !isRegular(original))) return "Skipped dates must be regular occurrences in this series.";
  if (normalizedExtras.some(extra => isRegular(extra.startsAt))) {
    return "An extra date must have a different start time from the series occurrences.";
  }

  return {
    excludedStarts: excludedStarts.sort(),
    extraDates: normalizedExtras.sort((left, right) => left.startsAt.localeCompare(right.startsAt)),
  };
}
