import type { ServiceEvent } from "@smart-church/contracts";

type Record = Pick<ServiceEvent, "eventDate" | "attendanceAdults" | "attendanceChildren" | "attendanceRecordedAt">;

function measure(events: readonly Record[]) {
  const count = events.length;
  const adults = events.reduce((sum, event) => sum + (event.attendanceAdults ?? 0), 0);
  const children = events.reduce((sum, event) => sum + (event.attendanceChildren ?? 0), 0);
  return { count, adults, children, visits: adults + children, average: count ? (adults + children) / count : null };
}

function compare(current: Record[], previous: Record[]) {
  const now = measure(current);
  const prior = measure(previous);
  const change = now.average !== null && prior.average !== null && prior.average > 0
    ? (now.average - prior.average) / prior.average : null;
  return { now, prior, change };
}

// Inputs are already bounded to the selected dates and the same dates one year earlier.
export function attendanceTrends(current: readonly Record[], previous: readonly Record[] | null) {
  const months = new Map<string, { current: Record[]; previous: Record[] }>();
  const selected: Record[] = [];
  const baseline: Record[] = [];
  for (const side of ["current", "previous"] as const) {
    for (const event of (side === "current" ? current : previous) ?? []) {
      if (!event.attendanceRecordedAt) continue;
      const date = event.eventDate;
      const key = side === "current" ? date.slice(0, 7)
        : String(Number(date.slice(0, 4)) + 1).padStart(4, "0") + date.slice(4, 7);
      const pair = months.get(key) ?? { current: [], previous: [] };
      pair[side].push(event);
      months.set(key, pair);
      (side === "current" ? selected : baseline).push(event);
    }
  }
  return {
    total: compare(selected, baseline),
    months: [...months].sort(([a], [b]) => b.localeCompare(a)).map(([month, pair]) =>
      ({ month, ...compare(pair.current, pair.previous) })),
  };
}
