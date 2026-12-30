export type OmittedEventEnd = { title: string; date: string; start: string; endDate: string; end: string };

export function churchToolsEventEnd(start: { date: string; time: string }, value: unknown, fallback: unknown,
  timeZone: string, allDay: boolean) {
  if (allDay) return { end: null };
  const clock = typeof fallback === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d/.test(fallback) ? fallback : undefined;
  // The start parser's default clock is not evidence of an explicit end.
  if (!clock && !(typeof value === "string" && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(value))) return { end: null };
  const parsed = parseChurchToolsEventDateTime(value, start.date, clock, timeZone);
  if (!parsed) return { end: null };
  if (parsed.date === start.date && parsed.time > start.time) return { end: parsed.time };
  if (parsed.time < start.time && Date.parse(parsed.date) - Date.parse(start.date) === 86_400_000) {
    return { end: parsed.time };
  }
  return { end: null, omitted: { date: start.date, start: start.time, endDate: parsed.date, end: parsed.time } };
}

export function parseChurchToolsEventDateTime(value: unknown, dateFallback?: string, timeFallback?: string, timeZone = "Europe/Zurich") {
  if (typeof value === "string" && value) {
    const localDateTime = value.match(/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/);
    if (localDateTime && /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) {
      const instant = new Date(value);
      if (Number.isFinite(instant.getTime())) {
        const parts = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(instant);
        const part = (type: string) => parts.find((item) => item.type === type)?.value ?? "";
        return { date: `${part("year")}-${part("month")}-${part("day")}`, time: `${part("hour")}:${part("minute")}` };
      }
    }
    if (localDateTime) return { date: localDateTime[1], time: localDateTime[2] };
    if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return { date: value, time: timeFallback?.slice(0, 5) || "09:00" };
  }
  if (dateFallback && /^\d{4}-\d{2}-\d{2}$/.test(dateFallback)) return { date: dateFallback, time: timeFallback?.slice(0, 5) || "09:00" };
  return null;
}
