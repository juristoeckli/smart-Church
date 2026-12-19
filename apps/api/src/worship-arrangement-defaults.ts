const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type SnapshotRow = Record<string, unknown>;
type ActiveArrangement = { id: string; songId: string; createdAt: number };

export function normalizeWorshipArrangementDefaults(songs: ReadonlyArray<SnapshotRow>, arrangements: ReadonlyArray<SnapshotRow>, hasStoredDefaults: boolean) {
  const activeById = new Map<string, ActiveArrangement>();
  const firstBySong = new Map<string, ActiveArrangement>();
  for (const row of arrangements) {
    if (!row || row.active !== true || typeof row.id !== "string" || typeof row.song_id !== "string") continue;
    const createdAt = typeof row.created_at === "string" || row.created_at instanceof Date
      ? new Date(row.created_at).getTime() : Number.NaN;
    const candidate = { id: row.id, songId: row.song_id, createdAt: Number.isFinite(createdAt) ? createdAt : Infinity };
    activeById.set(candidate.id, candidate);
    const first = firstBySong.get(candidate.songId);
    if (!first || candidate.createdAt < first.createdAt || (candidate.createdAt === first.createdAt && candidate.id < first.id)) {
      firstBySong.set(candidate.songId, candidate);
    }
  }
  if (!hasStoredDefaults) return songs.map(song => ({ ...song, default_arrangement_id: firstBySong.get(String(song.id))?.id ?? null }));
  for (const song of songs) {
    const preferred = song.default_arrangement_id;
    if (preferred === null && !firstBySong.has(String(song.id))) continue;
    if (typeof preferred !== "string" || !uuid.test(preferred) || activeById.get(preferred)?.songId !== song.id) return null;
  }
  return [...songs];
}
