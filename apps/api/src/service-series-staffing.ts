export type SeriesPreview = { seriesId: string; dates: { id: string; eventDate: string; startTime: string; rosterRevision?: string }[] };

export function matchesSeriesPreview(preview: SeriesPreview, seriesId: string,
  affected: readonly { id: string; event_date: string; start_time: string; roster_revision: string }[]) {
  return preview.seriesId === seriesId && preview.dates.length === affected.length && affected.every((row, index) => {
    const date = preview.dates[index];
    return date.id === row.id && date.eventDate === row.event_date && date.startTime === row.start_time.slice(0, 5)
      && (date.rosterRevision === undefined || date.rosterRevision === row.roster_revision);
  });
}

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
