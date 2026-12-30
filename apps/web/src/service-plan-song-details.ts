import type { ServicePlanItem, WorshipSong, WorshipSongArrangement } from "@smart-church/contracts";

export function returningSongIndex(plan: readonly ServicePlanItem[], original: ServicePlanItem) {
  if (!original.songId || original.songRestricted || original.isSectionHeading) return -1;
  const matching = plan.flatMap((item, index) => {
    // Without a stable ID, refreshed copies cannot be distinguished from a reprise.
    const sameCue = original.agendaItemId ? item.agendaItemId === original.agendaItemId : item === original;
    return sameCue && !item.songRestricted && !item.isSectionHeading && item.songId === original.songId ? [index] : [];
  });
  return matching.length === 1 ? matching[0] : -1;
}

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

export const songReviewLabels = {
  en: ["Song checks", "Missing key", "Missing tempo", "Missing time signature", "Unavailable arrangement", "Over scheduled time"],
  de: ["Liedprüfung", "Tonart fehlt", "Tempo fehlt", "Taktart fehlt", "Arrangement nicht verfügbar", "Zeitüberschreitung"],
  fr: ["Vérification des chants", "Tonalité manquante", "Tempo manquant", "Mesure manquante", "Arrangement indisponible", "Dépassement de durée"],
  it: ["Controllo brani", "Tonalità mancante", "Tempo mancante", "Metro mancante", "Arrangiamento non disponibile", "Durata superata"],
};

export const missingDurationLabels = {
  en: "Missing arrangement duration", de: "Dauer des Arrangements fehlt",
  fr: "Durée de l’arrangement manquante", it: "Durata dell’arrangiamento mancante",
};

export function rehearsalSeconds(arrangement?: WorshipSongArrangement) {
  const seconds = arrangement?.durationSeconds;
  return seconds && Number.isFinite(seconds) && seconds > 0 ? seconds : undefined;
}

export function rehearsalLinks(song?: WorshipSong, arrangement?: WorshipSongArrangement) {
  if (!song?.active || !arrangement?.active) return {};
  return { chart: rehearsalUrl(arrangement.chartUrl), audio: rehearsalUrl(arrangement.audioUrl) };
}

export const defaultArrangementLabels = {
  en: "Use song default", de: "Liedstandard verwenden", fr: "Utiliser la version par défaut", it: "Usa la versione predefinita",
};

export const unavailableArrangementLabels = {
  en: "Selected arrangement unavailable", de: "Ausgewähltes Arrangement nicht verfügbar",
  fr: "Arrangement sélectionné indisponible", it: "Arrangiamento selezionato non disponibile",
};

export function planSongFields(song: WorshipSong, arrangement?: WorshipSongArrangement, selectedId?: string | null,
  language: keyof typeof unavailableArrangementLabels = "en") {
  if (selectedId === null || (selectedId && arrangement?.id !== selectedId)) {
    return { name: unavailableArrangementLabels[language], key: undefined, bpm: undefined, meter: undefined };
  }
  return { name: arrangement?.name, key: arrangement?.key || song.defaultKey,
    bpm: arrangement?.bpm ?? song.bpm, meter: arrangement?.timeSignature || song.timeSignature };
}

export function servicePlanSongDetails(song: WorshipSong, arrangement?: WorshipSongArrangement, selectedId?: string | null,
  language: keyof typeof unavailableArrangementLabels = "en"): string {
  const { name, key, bpm, meter } = planSongFields(song, arrangement, selectedId, language);
  return [song.title, name, key && `Key: ${key}`, bpm && `${bpm} BPM`, meter].filter(Boolean).join(" · ");
}
