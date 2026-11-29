import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";

export function collectAgendaSongs(items: readonly ServicePlanItem[]) {
  const songs = new Map<string, Set<string | undefined>>();
  for (const { songId, arrangementId } of items) {
    if (!songId) continue;
    const arrangements = songs.get(songId) ?? new Set<string | undefined>();
    arrangements.add(arrangementId);
    songs.set(songId, arrangements);
  }
  return songs;
}

export function activeDefaultArrangementId(song?: WorshipSong) {
  const defaultId = song?.defaultArrangementId;
  return song?.arrangements.find(arrangement => arrangement.active && arrangement.id === defaultId)?.id;
}

export const songFilterKey = (value: string) => value.trim().normalize("NFC").toLowerCase();

export function availableSongArrangements(song: WorshipSong, planned?: ReadonlySet<string | undefined>, key = "", source = "") {
  return song.arrangements.filter(arrangement =>
    (!planned || planned.has(arrangement.id) || planned.has(undefined))
    && (arrangement.active || planned?.has(arrangement.id))
    && (!key || songFilterKey(arrangement.key || song.defaultKey || "") === key)
    && (!source || songFilterKey(arrangement.source ?? "") === source));
}

export function songMatchesArrangementFilters(song: WorshipSong, key: string, source: string, planned?: ReadonlySet<string | undefined>) {
  if (!key && !source) return true;
  const choices = availableSongArrangements(song, planned);
  if (!choices.length) return !source && songFilterKey(song.defaultKey ?? "") === key;
  return availableSongArrangements(song, planned, key, source).length > 0;
}
