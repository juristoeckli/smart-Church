type Row = Record<string, unknown>;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function validLabel(value: unknown, maxLength: number) {
  if (typeof value !== "string") return false;
  const length = [...value.replace(/^ +| +$/g, "")].length;
  return length > 0 && length <= maxLength;
}

function validTimestamp(value: unknown) {
  return (typeof value === "string" || value instanceof Date) && Number.isFinite(new Date(value).getTime());
}

export function validWorshipSongSourceSnapshot(
  departmentId: string, sources: Row[] | undefined, links: Row[] | undefined, songs: Row[], arrangements: Row[],
) {
  if (!uuid.test(departmentId) || !Array.isArray(sources) || !Array.isArray(links)) return false;
  const sourceIds = new Set<string>();
  for (const source of sources) {
    if (!source || Object.keys(source).length !== 7 || source.department_id !== departmentId
      || typeof source.id !== "string" || !uuid.test(source.id) || sourceIds.has(source.id)
      || !validLabel(source.name, 100) || (source.short_code !== null && !validLabel(source.short_code, 20))
      || typeof source.sort_order !== "number" || !Number.isInteger(source.sort_order)
      || source.sort_order < -2147483648 || source.sort_order > 2147483647
      || !validTimestamp(source.created_at) || !validTimestamp(source.updated_at)) return false;
    sourceIds.add(source.id);
  }
  const songIds = new Set(songs.filter(song => song?.department_id === departmentId).map(song => song.id));
  const arrangementSongs = new Map(arrangements.map(arrangement => [arrangement.id, arrangement.song_id]));
  const linkedArrangements = new Set<string>();
  for (const link of links) {
    if (!link || Object.keys(link).length !== 4 || link.department_id !== departmentId
      || typeof link.source_id !== "string" || !sourceIds.has(link.source_id)
      || typeof link.song_id !== "string" || !uuid.test(link.song_id) || !songIds.has(link.song_id)
      || typeof link.arrangement_id !== "string" || !uuid.test(link.arrangement_id)
      || arrangementSongs.get(link.arrangement_id) !== link.song_id || linkedArrangements.has(link.arrangement_id)) return false;
    linkedArrangements.add(link.arrangement_id);
  }
  return true;
}
