import type { WorshipSong, WorshipSongArrangement } from "@smart-church/contracts";

function rehearsalUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export function planArrangement(song?: WorshipSong, selectedId?: string) {
  // A missing explicit selection must never silently switch musicians to another arrangement.
  const id = selectedId ?? song?.defaultArrangementId;
  return id ? song?.arrangements.find(candidate => candidate.id === id && (Boolean(selectedId) || candidate.active)) : undefined;
}

export function rehearsalLinks(song?: WorshipSong, arrangement?: WorshipSongArrangement) {
  if (!song?.active || !arrangement?.active) return {};
  return { chart: rehearsalUrl(arrangement.chartUrl), audio: rehearsalUrl(arrangement.audioUrl) };
}

export function servicePlanSongDetails(song: WorshipSong, arrangement?: WorshipSongArrangement): string {
  const key = arrangement?.key || song.defaultKey;
  const bpm = arrangement?.bpm ?? song.bpm;
  const meter = arrangement?.timeSignature || song.timeSignature;
  return [song.title, arrangement?.name, key && `Key: ${key}`, bpm && `${bpm} BPM`, meter].filter(Boolean).join(" · ");
}
