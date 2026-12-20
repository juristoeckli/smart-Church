// The caller locks and orders the rows before applying the chosen series scope.
export function seriesStaffingTargets<T extends { id: string; event_date: string }>(
  affected: readonly T[], selected: T, mode: "selected" | "replace", shiftMs: number,
) {
  const shifted = (row: T) => new Date(Date.parse(row.event_date + "T00:00:00Z") + shiftMs).toISOString().slice(0, 10);
  const targets = mode === "selected" ? [selected] : affected;
  const retained = mode === "selected" ? affected.filter(row => row.id !== selected.id) : [];
  return {
    targets,
    requiredThrough: shifted(targets[targets.length - 1]),
    recheck: shiftMs > 0 ? retained.map(row => ({ row, date: shifted(row) })) : [],
  };
}
