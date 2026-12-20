import type { WorshipSong, WorshipSongArrangement } from "@smart-church/contracts";

function rehearsalUrl(value?: string) {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch { return undefined; }
}

export function planArrangement(song?: WorshipSong, selectedId?: string | null) {
  // A missing explicit selection must never silently switch musicians to another arrangement.
  if (selectedId === null) return undefined;
  const id = selectedId ?? song?.defaultArrangementId;
  return id ? song?.arrangements.find(candidate => candidate.id === id && (Boolean(selectedId) || candidate.active)) : undefined;
}

export function rehearsalLinks(song?: WorshipSong, arrangement?: WorshipSongArrangement) {
  if (!song?.active || !arrangement?.active) return {};
  return { chart: rehearsalUrl(arrangement.chartUrl), audio: rehearsalUrl(arrangement.audioUrl) };
}

const unavailable = {
  en: "Selected arrangement unavailable", de: "Ausgewähltes Arrangement nicht verfügbar",
  fr: "Arrangement sélectionné indisponible", it: "Arrangiamento selezionato non disponibile",
};

export function planSongFields(song: WorshipSong, arrangement?: WorshipSongArrangement, selectedId?: string | null,
  language: keyof typeof unavailable = "en") {
  if (selectedId === null || (selectedId && arrangement?.id !== selectedId)) {
    return { name: unavailable[language], key: undefined, bpm: undefined, meter: undefined };
  }
  return { name: arrangement?.name, key: arrangement?.key || song.defaultKey,
    bpm: arrangement?.bpm ?? song.bpm, meter: arrangement?.timeSignature || song.timeSignature };
}

export function servicePlanSongDetails(song: WorshipSong, arrangement?: WorshipSongArrangement, selectedId?: string | null,
  language: keyof typeof unavailable = "en"): string {
  const { name, key, bpm, meter } = planSongFields(song, arrangement, selectedId, language);
  return [song.title, name, key && `Key: ${key}`, bpm && `${bpm} BPM`, meter].filter(Boolean).join(" · ");
}
