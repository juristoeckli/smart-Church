import type { ServicePlanItem, WorshipSong, WorshipSongArrangement } from "@smart-church/contracts";

export function collectAgendaSongs(items: readonly ServicePlanItem[]) {
  const songs = new Map<string, Set<string | undefined>>();
  for (const { songId, arrangementId, arrangementUnavailable, songRestricted, isSectionHeading } of items) {
    if (!songId || songRestricted || isSectionHeading) continue;
    const arrangements = songs.get(songId) ?? new Set<string | undefined>();
    if (!arrangementUnavailable) arrangements.add(arrangementId);
    songs.set(songId, arrangements);
  }
  return songs;
}

export function activeDefaultArrangementId(song?: WorshipSong) {
  const defaultId = song?.defaultArrangementId;
  return song?.arrangements.find(arrangement => arrangement.active && arrangement.id === defaultId)?.id;
}

export const songFilterKey = (value: string) => value.trim().normalize("NFC").toLowerCase();
export const worshipArrangementSourceName = (arrangement: WorshipSongArrangement) => arrangement.managedSource?.name ?? arrangement.source ?? "";

export function availableSongArrangements(song: WorshipSong, planned?: ReadonlySet<string | undefined>, key = "", source = "", bpm = "", meter = "") {
  return song.arrangements.filter(arrangement =>
    (!planned || planned.has(arrangement.id) || planned.has(undefined))
    && (arrangement.active || planned?.has(arrangement.id))
    && (!bpm || String(arrangement.bpm ?? song.bpm) === bpm)
    && (!meter || (arrangement.timeSignature || song.timeSignature) === meter)
    && (!key || songFilterKey(arrangement.key || song.defaultKey || "") === key)
    && (!source || songFilterKey(worshipArrangementSourceName(arrangement)) === source));
}

export function requiresPlannedArrangement(planned?: ReadonlySet<string | undefined>) {
  return Boolean(planned && !planned.has(undefined));
}

export function songMatchesArrangementFilters(song: WorshipSong, key: string, source: string, planned?: ReadonlySet<string | undefined>, bpm = "", meter = "") {
  if (!key && !source && !bpm && !meter) return true;
  const choices = availableSongArrangements(song, planned);
  if (!choices.length) return !requiresPlannedArrangement(planned) && !source
    && (!key || songFilterKey(song.defaultKey ?? "") === key)
    && (!bpm || String(song.bpm) === bpm) && (!meter || song.timeSignature === meter);
  return availableSongArrangements(song, planned, key, source, bpm, meter).length > 0;
}
