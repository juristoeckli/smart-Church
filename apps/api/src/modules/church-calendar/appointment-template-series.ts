import { parseCalendarTemplateTiming, type CalendarTemplateTiming } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { calendarOccurrenceExists, startOfDay, wallDate, type Recurrence } from "../../calendar-occurrences.js";
import { countedCalendarOccurrenceStarts } from "./counted-occurrences.js";

type RecurringTiming = CalendarTemplateTiming & { recurrence: NonNullable<CalendarTemplateTiming["recurrence"]> };
type Adjustment = { starts_at: string; ends_at: string | null };
const adjustmentLimit = 100;
const minutesPerDay = 1440;

export async function captureTemplateSeriesAdjustments(
  db: PoolClient, location: { departmentId: string; calendarId: string }, appointmentId: string, timing: RecurringTiming,
): Promise<{ timing: CalendarTemplateTiming } | { status: number; body: { error: string } }> {
  const { rows: [source] } = await db.query<{ starts_at: string; recurrence: Recurrence }>(
    `SELECT to_char(starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,recurrence
     FROM church_calendar_appointments
     WHERE id=$1 AND department_id=$2 AND calendar_id=$3 AND archived_at IS NULL
       AND jsonb_typeof(recurrence)='object' FOR SHARE`,
    [appointmentId, location.departmentId, location.calendarId],
  );
  if (!source) return { status: 404, body: { error: "Saved series not found in this calendar." } };

  const { rows } = await db.query<Adjustment>(
    `SELECT to_char(exception.original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,NULL::text AS ends_at
     FROM church_calendar_appointment_exceptions exception
     WHERE exception.appointment_id=$1 AND exception.cancelled AND exception.original_start >= $2::timestamp
       AND exception.original_start::time=($2::timestamp)::time
     UNION ALL
     SELECT to_char(extra.starts_at,'YYYY-MM-DD"T"HH24:MI:SS'),to_char(extra.ends_at,'YYYY-MM-DD"T"HH24:MI:SS')
     FROM church_calendar_extra_dates extra
     WHERE extra.appointment_id=$1 AND NOT EXISTS (
       SELECT 1 FROM church_calendar_appointment_exceptions exception
       WHERE exception.appointment_id=extra.appointment_id AND exception.original_start=extra.starts_at AND exception.cancelled
     )
     ORDER BY starts_at`,
    [appointmentId, source.starts_at],
  );
  if (!rows.length) return { timing };

  const counted = source.recurrence.count ? new Set(countedCalendarOccurrenceStarts(source, rows[rows.length - 1].starts_at)) : null;
  const anchor = startOfDay(source.starts_at).getTime();
  const minutesFromAnchor = (value: number) => (value - anchor) / 60_000;
  const excludedDayOffsets: number[] = [];
  const extraDates: Array<{ startMinuteOffset: number; endMinuteOffset: number }> = [];
  for (const { starts_at, ends_at } of rows) {
    const regular = counted ? counted.has(starts_at) : calendarOccurrenceExists(source, starts_at);
    if (ends_at === null && regular) {
      excludedDayOffsets.push(minutesFromAnchor(startOfDay(starts_at).getTime()) / minutesPerDay);
    } else if (ends_at !== null && !regular) {
      const startMinuteOffset = timing.allDay
        ? minutesFromAnchor(startOfDay(starts_at).getTime())
        : Math.floor(minutesFromAnchor(wallDate(starts_at).getTime()));
      const endMinutes = minutesFromAnchor(wallDate(ends_at).getTime());
      const endMinuteOffset = timing.allDay
        ? Math.max(startMinuteOffset + minutesPerDay, Math.ceil(endMinutes / minutesPerDay) * minutesPerDay)
        : Math.floor(endMinutes);
      extraDates.push({ startMinuteOffset, endMinuteOffset });
    }
    if (excludedDayOffsets.length > adjustmentLimit || extraDates.length > adjustmentLimit) {
      return { status: 400, body: { error: "Appointment templates can save up to 100 skipped dates and 100 extra dates." } };
    }
  }
  if (!excludedDayOffsets.length && !extraDates.length) return { timing };

  const captured = parseCalendarTemplateTiming({
    ...timing, recurrence: { ...timing.recurrence, adjustments: { excludedDayOffsets, extraDates } },
  });
  return captured ? { timing: captured } : { status: 400, body: { error: "The saved series dates cannot be reused with this template timing." } };
}
