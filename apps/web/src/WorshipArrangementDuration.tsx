import { useState } from "react";
import { DraftTimingImpact } from "./RunSheetTimingReview";
import { liveSegments, type ServicePlanItem, type WorshipSong } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { songTimingWarnings } from "./live-run-sheet-schedule";
import { activeDefaultArrangementId } from "./worship-song-filters";

export function formatArrangementDuration(seconds: number | null | undefined) {
  return seconds != null ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "";
}

export function rehearsalTiming(durations: readonly (number | undefined)[]) {
  const [cueCount, playingTime, unknownTime] = {
    en: ["Song cues", "Known playing time", "Duration unknown"],
    de: ["Liedeinsätze", "Bekannte Spielzeit", "Dauer unbekannt"],
    fr: ["Passages musicaux", "Durée musicale connue", "Durée inconnue"],
    it: ["Brani in scaletta", "Durata musicale nota", "Durata sconosciuta"],
  }[getActiveLanguage()];
  let seconds = 0;
  let unknown = 0;
  for (const duration of durations) {
    if (duration) seconds += duration;
    else unknown++;
  }
  return [
    cueCount + " (" + durations.length + ")",
    seconds > 0 && playingTime + " " + formatArrangementDuration(seconds),
    unknown > 0 && unknownTime + " (" + unknown + ")",
  ].filter(Boolean).join(" · ");
}

export function parseArrangementDuration(value: string) {
  const input = value.trim();
  if (!input) return null;
  const parts = /^(\d{1,4}):([0-5]\d)$/.exec(input);
  if (!parts) return undefined;
  const seconds = Number(parts[1]) * 60 + Number(parts[2]);
  return seconds <= 86_400 ? seconds : undefined;
}

function arrangementDuration(song: WorshipSong | undefined, arrangementId: string | undefined) {
  if (!song?.active || !arrangementId) return undefined;
  const seconds = song.arrangements.find(candidate => candidate.id === arrangementId && candidate.active)?.durationSeconds;
  if (seconds == null || !Number.isInteger(seconds) || seconds <= 0 || seconds > 86_400) return undefined;
  return { seconds, minutes: Math.ceil(seconds / 60) };
}

export function servicePlanArrangementPatch(item: ServicePlanItem, song: WorshipSong | undefined, arrangementId: string | undefined, keepMinutes = false): Partial<ServicePlanItem> {
  if (item.songRestricted) return {};
  const duration = arrangementDuration(song, arrangementId ?? activeDefaultArrangementId(song));
  return {
    arrangementId,
    ...(item.arrangementUnavailable ? { arrangementUnavailable: undefined } : {}),
    ...(!keepMinutes && duration && item.durationMinutes !== 0 && duration.minutes !== item.durationMinutes ? { durationMinutes: duration.minutes } : {}),
  };
}

export function servicePlanSongPatch(item: ServicePlanItem, song: WorshipSong | undefined, arrangementId = activeDefaultArrangementId(song),
  previous?: WorshipSong, keepMinutes = false): Partial<ServicePlanItem> {
  if (item.songRestricted) return {};
  return {
    songId: song?.id,
    title: item.songId && item.title?.trim() && item.title !== previous?.title ? item.title : song?.title ?? item.title,
    ...servicePlanArrangementPatch(item, song, arrangementId, keepMinutes),
    ...(!song && item.durationMinutes === 0 ? { durationMinutes: undefined } : {}),
  };
}

const fillLabels = {
  en: "Fill missing song durations",
  de: "Fehlende Lieddauern ergänzen",
  fr: "Compléter les durées manquantes des chants",
  it: "Completa le durate mancanti dei canti",
};

export function fillMissingSongDurations(plan: ServicePlanItem[], songs: readonly WorshipSong[]) {
  const catalog = new Map(songs.map(song => [song.id, song]));
  const next = plan.slice();
  for (const { start, anchor, end } of liveSegments(plan)) {
    const slot = plan[anchor];
    if (!slot.songId || slot.durationMinutes != null) continue;
    // A shared slot is only safe to fill when every song has a usable length.
    let seconds = 0;
    for (let i = start; i < end; i++) {
      const item = plan[i];
      if (item.isSectionHeading) continue;
      const song = item.songId ? catalog.get(item.songId) : undefined;
      const duration = item.songRestricted || item.arrangementUnavailable ? undefined
        : arrangementDuration(song, item.arrangementId ?? activeDefaultArrangementId(song));
      if (!duration) {
        seconds = 0;
        break;
      }
      seconds += duration.seconds;
    }
    if (seconds > 0 && seconds <= 86_400) next[anchor] = { ...slot, durationMinutes: Math.ceil(seconds / 60) };
  }
  return next;
}

export function SongTimingReview({ plan, songs, disabled, onExtend }: {
  plan: ServicePlanItem[];
  songs: readonly WorshipSong[];
  disabled?: boolean;
  onExtend: (index: number, minutes: number) => void;
}) {
  const catalog = new Map(songs.map(song => [song.id, song]));
  const durations = new Map<number, number>();
  plan.forEach((item, index) => {
    if (!item.songId || item.songRestricted || item.arrangementUnavailable || item.isSectionHeading) return;
    const song = catalog.get(item.songId);
    const duration = arrangementDuration(song, item.arrangementId ?? activeDefaultArrangementId(song));
    if (duration) durations.set(index, duration.seconds);
  });
  const warnings = songTimingWarnings(plan, durations);
  if (!warnings.length) return null;
  const [label, action] = {
    en: ["Songs exceed the slot by", "Extend slot to"],
    de: ["Lieder überschreiten die geplante Zeit um", "Zeitfenster verlängern auf"],
    fr: ["Les chants dépassent le créneau de", "Prolonger le créneau à"],
    it: ["I canti superano il tempo previsto di", "Estendi il tempo a"],
  }[getActiveLanguage()];
  return <ul className="stack">{warnings.map(({ anchor, excess, minutesNeeded }) =>
    <li key={anchor}>
      <strong data-no-translate>#{anchor + 1} · {plan[anchor].title}</strong> · {label} {formatArrangementDuration(excess)}{" "}
      {minutesNeeded <= 1440 && <button type="button" className="button button-secondary" disabled={disabled}
        onClick={() => onExtend(anchor, minutesNeeded)}>{action} {minutesNeeded} min</button>}
    </li>)}</ul>;
}

export function FillSongDurations({ plan, songs, clock, onFill }: {
  clock?: { startTime: string; endTime?: string; isAllDay?: boolean };
  plan: ServicePlanItem[];
  songs: readonly WorshipSong[];
  onFill: (updated: ServicePlanItem[]) => void;
}) {
  const [selection, setSelection] = useState<Map<number, { original: ServicePlanItem; minutes?: number }>>();
  const next = fillMissingSongDurations(plan, songs);
  const changes = next.flatMap((item, index) => item !== plan[index] ? [{ item, index }] : []);
  // After manual selection, never silently add new, moved or recalculated suggestions.
  const chosen = new Map(changes.flatMap(({ item, index }) => {
    const prior = selection?.get(index);
    if (selection && (!prior || prior.original !== plan[index] || prior.minutes !== item.durationMinutes)) return [];
    return [[index, { original: plan[index], minutes: item.durationMinutes }] as const];
  }));
  const [all, none] = {
    en: ["Select all", "Clear selection"], de: ["Alle auswählen", "Auswahl löschen"],
    fr: ["Tout sélectionner", "Effacer la sélection"], it: ["Seleziona tutto", "Annulla selezione"],
  }[getActiveLanguage()];
  const proposed = plan.map((original, index) => chosen.has(index) ? next[index] : original);
  return changes.length ? <div className="song-duration-fill">
    {clock && chosen.size > 0 && <DraftTimingImpact event={{ ...clock, timePlan: plan }} proposed={proposed} />}
    <button type="button" className="button button-secondary" disabled={!chosen.size}
      onClick={() => onFill(proposed)}>
      {fillLabels[getActiveLanguage()]} ({chosen.size})
    </button>
    <details>
      <summary>{({ en: "Review proposed durations", de: "Vorgeschlagene Dauern prüfen",
        fr: "Vérifier les durées proposées", it: "Verifica le durate proposte" })[getActiveLanguage()]}</summary>
      <div className="form-actions">
        <button type="button" className="button button-quiet" disabled={chosen.size === changes.length}
          onClick={() => setSelection(new Map(changes.map(({ index, item }) =>
            [index, { original: plan[index], minutes: item.durationMinutes }])))}>{all}</button>
        <button type="button" className="button button-quiet" disabled={!chosen.size}
          onClick={() => setSelection(new Map())}>{none}</button>
      </div>
      <ul>{changes.map(({ item, index }) => <li key={index}><label>
        <input type="checkbox" checked={chosen.has(index)} onChange={event => {
          const updated = new Map(chosen);
          if (event.currentTarget.checked) updated.set(index, { original: plan[index], minutes: item.durationMinutes });
          else updated.delete(index);
          setSelection(updated);
        }} />
        <bdi data-no-translate>#{index + 1} · {item.title}</bdi> · {item.durationMinutes} min
      </label></li>)}</ul>
    </details>
  </div> : null;
}

export function UseArrangementDuration({ item, songs, onUse }: {
  item: ServicePlanItem;
  songs: readonly WorshipSong[];
  onUse: (minutes: number) => void;
}) {
  if (!item.songId || item.songRestricted) return null;
  const song = songs.find(candidate => candidate.id === item.songId);
  const duration = item.arrangementUnavailable ? undefined : arrangementDuration(song, item.arrangementId ?? activeDefaultArrangementId(song));
  if (!duration || item.durationMinutes === duration.minutes) return null;
  return <button className="button button-secondary" type="button" onClick={() => onUse(duration.minutes)}>
    {translate("events.useArrangementDuration").replace("{duration}", formatArrangementDuration(duration.seconds)).replace("{minutes}", String(duration.minutes))}
  </button>;
}
