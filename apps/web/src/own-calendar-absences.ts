import { useEffect, useState } from "react";

type Absence = { startsOn: string; endsOn: string; startsAtUtc?: string; endsAtUtc?: string };
type AbsenceResult = { loading?: boolean; rows: Absence[]; failed: boolean; conflicts: ReadonlySet<string> };
const empty: AbsenceResult = { rows: [], failed: false, conflicts: new Set() };

export function ownCalendarAbsenceForDate(rows: Absence[], date: string) {
  const covering = rows.filter(({ startsOn, endsOn }) => startsOn <= date && date <= endsOn);
  if (covering.some(({ startsAtUtc, endsAtUtc }) => !startsAtUtc || !endsAtUtc)) return "all-day";
  return covering.length ? "timed" : null;
}

export function useOwnCalendarAbsences(departmentId: string, enabled: boolean, revision: number, month: string, records: readonly unknown[]): AbsenceResult {
  const [state, setState] = useState<(AbsenceResult & { departmentId: string; revision: number; month: string; records: readonly unknown[] })>();
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    void fetch("/api/events/volunteer-absences?month=" + encodeURIComponent(month), {
      headers: { "x-department-id": departmentId }, signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) throw new Error();
      const result = await response.json() as { linked: boolean; rows: Absence[]; conflicts?: string[] };
      if (!controller.signal.aborted) setState({ departmentId, revision, month, records,
        rows: result.linked ? result.rows : [], conflicts: new Set(result.linked ? result.conflicts : []), failed: false });
    }).catch(() => {
      if (!controller.signal.aborted) setState({ ...empty, departmentId, revision, month, records, failed: true });
    });
    return () => controller.abort();
  }, [departmentId, enabled, revision, month, records]);
  return enabled && state?.departmentId === departmentId && state.revision === revision && state.month === month && state.records === records ? state : enabled ? { ...empty, loading: true } : empty;
}
