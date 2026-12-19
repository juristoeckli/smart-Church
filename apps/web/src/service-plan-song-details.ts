import type { WorshipSong, WorshipSongArrangement } from "@smart-church/contracts";

export function servicePlanSongDetails(song: WorshipSong, arrangement?: WorshipSongArrangement): string {
  const key = arrangement?.key || song.defaultKey;
  const bpm = arrangement?.bpm ?? song.bpm;
  const meter = arrangement?.timeSignature || song.timeSignature;
  return [song.title, arrangement?.name, key && `Key: ${key}`, bpm && `${bpm} BPM`, meter].filter(Boolean).join(" · ");
}
