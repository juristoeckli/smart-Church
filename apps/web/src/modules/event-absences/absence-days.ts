export type AbsencePeriod = { startsOn: string; endsOn: string; startsAtUtc?: string | null; endsAtUtc?: string | null };

export function absenceDayLabels(periods: readonly AbsencePeriod[], day: string, time: Intl.DateTimeFormat, away: string) {
  const intervals: { start: number; end: number }[] = [];
  for (const period of periods) {
    if (period.startsOn > day || period.endsOn < day) continue;
    if (!period.startsAtUtc || !period.endsAtUtc) return [away];
    const start = period.startsOn < day ? -Infinity : Date.parse(period.startsAtUtc);
    const end = period.endsOn > day ? Infinity : Date.parse(period.endsAtUtc);
    if (start < end) intervals.push({ start, end });
  }
  const merged: typeof intervals = [];
  for (const interval of intervals.sort((a, b) => a.start - b.start)) {
    const last = merged.at(-1);
    if (last && interval.start <= last.end) last.end = Math.max(last.end, interval.end);
    else merged.push(interval);
  }
  const labels = merged.map(({ start, end }) => {
    const from = start === -Infinity ? "00:00" : time.format(start);
    const to = end === Infinity ? "24:00" : time.format(end);
    return { from, to: to === "00:00" ? "24:00" : to };
  });
  // Clocks can repeat an hour in autumn. Show the offsets if wall times look reversed or overlapping.
  if (labels.some(({ from, to }, i) => from >= to || (i > 0 && labels[i - 1].to > from))) {
    const { locale, timeZone } = time.resolvedOptions();
    const offset = new Intl.DateTimeFormat(locale, { timeZone, hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset" });
    return merged.map(({ start, end }, i) => (start === -Infinity ? "00:00" : offset.format(start)) + "–" +
      (labels[i].to === "24:00" ? "24:00" : offset.format(end)));
  }
  return labels.map(({ from, to }) => from + "–" + to);
}

export function absenceDay(timeZone: string, instant = new Date()) {
  return new Intl.DateTimeFormat("sv-SE", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
}

export function addAbsenceDays(day: string, days: number) {
  const date = new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
