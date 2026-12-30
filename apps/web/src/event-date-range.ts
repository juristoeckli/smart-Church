export type EventDateRange = { from: string; to: string };

export function schedulePeriod(today: string, period: "week" | "nextWeek" | "sunday" | "next28" | "month" | "nextMonth" | "previousMonth"): EventDateRange {
  const start = new Date(today + "T00:00:00Z");
  const week = period === "week" || period === "nextWeek";
  if (week) start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 6) % 7 + (period === "nextWeek" ? 7 : 0));
  else if (period === "sunday") start.setUTCDate(start.getUTCDate() + (7 - start.getUTCDay()) % 7);
  else if (period === "next28") {
    const end = new Date(start);
    end.setUTCDate(end.getUTCDate() + 27);
    return { from: today, to: end.toISOString().slice(0, 10) };
  }
  else start.setUTCMonth(start.getUTCMonth() + Number(period === "nextMonth") - Number(period === "previousMonth"), 1);
  const end = new Date(start);
  if (week) end.setUTCDate(start.getUTCDate() + 6);
  else if (period !== "sunday") end.setUTCMonth(start.getUTCMonth() + 1, 0);
  return { from: start.toISOString().slice(0, 10), to: end.toISOString().slice(0, 10) };
}

export function shiftScheduleRange(range: EventDateRange, direction: -1 | 1, week = false): EventDateRange | null {
  const parse = (value: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return NaN;
    const time = Date.parse(value + "T00:00:00Z");
    return Number.isFinite(time) && new Date(time).toISOString().startsWith(value) ? time : NaN;
  };
  const from = parse(range.from);
  const to = parse(range.to);
  if (!(from <= to)) return null;
  const day = 86400000;
  const offset = direction * (week ? 7 * day : to - from + day);
  if (from + offset < Date.parse("0001-01-01") || to + offset > Date.parse("9999-12-31")) return null;
  return { from: new Date(from + offset).toISOString().slice(0, 10), to: new Date(to + offset).toISOString().slice(0, 10) };
}

export function withinScheduleRange(day: string, range: EventDateRange) {
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}
