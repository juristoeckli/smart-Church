type CalendarRepeatDayRule = {
  frequency: "daily" | "weekly" | "monthly" | "monthly_weekday" | "yearly" | "manual";
  interval?: number;
  weekdays?: number[];
  weekday?: number;
  weekOfMonth?: number;
};

const dayMs = 86_400_000;

// Callers handle manual dates, series end dates and occurrence limits.
export function calendarRepeatDayMatcher(startDay: number, rule: CalendarRepeatDayRule) {
  const interval = Math.min(365, Math.max(1, Math.floor(Number(rule.interval) || 1)));
  const start = new Date(startDay);
  const startWeekday = start.getUTCDay();
  const startMonday = startDay - ((startWeekday + 6) % 7) * dayMs;
  const weeklyDays = rule.weekdays?.length ? rule.weekdays : [startWeekday];

  return (day: number) => {
    if (day < startDay) return false;
    if (rule.frequency === "daily") return ((day - startDay) / dayMs) % interval === 0;
    const date = new Date(day);
    if (rule.frequency === "weekly") {
      const weeks = Math.floor((day - startMonday) / (7 * dayMs));
      return weeks % interval === 0 && weeklyDays.includes(date.getUTCDay());
    }
    const years = date.getUTCFullYear() - start.getUTCFullYear();
    if (rule.frequency === "yearly") {
      return years % interval === 0 && date.getUTCMonth() === start.getUTCMonth()
        && date.getUTCDate() === start.getUTCDate();
    }
    const months = years * 12 + date.getUTCMonth() - start.getUTCMonth();
    if (months % interval !== 0) return false;
    if (rule.frequency === "monthly") return date.getUTCDate() === start.getUTCDate();
    if (rule.frequency === "monthly_weekday") {
      const ordinalMatches = rule.weekOfMonth === -1
        ? new Date(day + 7 * dayMs).getUTCMonth() !== date.getUTCMonth()
        : Math.floor((date.getUTCDate() - 1) / 7) + 1 === rule.weekOfMonth;
      return date.getUTCDay() === rule.weekday && ordinalMatches;
    }
    return false;
  };
}
