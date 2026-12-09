import { addDays, localDateTime, occurrenceStarts, startOfDay, type Recurrence } from "../../calendar-occurrences.js";

type Series = { starts_at: string; recurrence: Recurrence };

function calendarPeriod(date: Date, frequency: Recurrence["frequency"]) {
  const first = new Date(date);
  if (frequency === "weekly") return addDays(first, -((first.getUTCDay() + 6) % 7));
  if (frequency === "monthly" || frequency === "monthly_weekday" || frequency === "yearly") first.setUTCDate(1);
  return first;
}

function nextPeriod(date: Date, frequency: Recurrence["frequency"], interval: number) {
  if (frequency === "daily" || frequency === "weekly") return addDays(date, interval * (frequency === "weekly" ? 7 : 1));
  const next = new Date(date);
  if (frequency === "yearly") next.setUTCFullYear(next.getUTCFullYear() + interval);
  else next.setUTCMonth(next.getUTCMonth() + interval);
  return next;
}

export function countedCalendarOccurrenceStarts(series: Series, through: string) {
  const rule = series.recurrence;
  const count = Math.min(rule.count ?? 0, 500);
  if (rule.frequency === "manual") {
    return occurrenceStarts(series, series.starts_at, through, count).map(localDateTime);
  }
  const interval = Math.min(365, Math.max(1, Math.floor(Number(rule.interval) || 1)));
  const limit = rule.endsOn && rule.endsOn < through.slice(0, 10) ? rule.endsOn : through.slice(0, 10);
  const lastDay = startOfDay(limit);
  const dates: string[] = [];
  const matchSeries = { ...series, recurrence: { ...rule, count: undefined } };
  const first = calendarPeriod(startOfDay(series.starts_at), rule.frequency);
  for (let period = first; dates.length < count && period <= lastDay; period = nextPeriod(period, rule.frequency, interval)) {
    // Skip ineligible periods while reusing Calendar's matcher for weekday and date rules.
    const periodEnd = addDays(nextPeriod(period, rule.frequency === "yearly" ? "monthly" : rule.frequency, 1), -1);
    const throughDate = periodEnd > lastDay ? limit : localDateTime(periodEnd).slice(0, 10);
    const matches = occurrenceStarts(matchSeries, localDateTime(period), throughDate + "T23:59:59", count - dates.length);
    dates.push(...matches.map(localDateTime));
  }
  return dates;
}
