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

export function withinScheduleRange(day: string, range: EventDateRange) {
  return (!range.from || day >= range.from) && (!range.to || day <= range.to);
}
