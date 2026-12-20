import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { songTimingWarnings } from "./live-run-sheet-schedule";
import { activeDefaultArrangementId } from "./worship-song-filters";

export function formatArrangementDuration(seconds: number | null | undefined) {
  return seconds != null ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "";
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
  if (seconds == null || !Number.isInteger(seconds) || seconds < 0 || seconds > 86_400) return undefined;
  return { seconds, minutes: Math.ceil(seconds / 60) };
}

export function servicePlanArrangementPatch(item: ServicePlanItem, song: WorshipSong | undefined, arrangementId: string | undefined): Partial<ServicePlanItem> {
  if (item.songRestricted) return {};
  const duration = arrangementDuration(song, arrangementId ?? activeDefaultArrangementId(song));
  return {
    arrangementId,
    ...(item.arrangementUnavailable ? { arrangementUnavailable: undefined } : {}),
    ...(duration && item.durationMinutes !== 0 && duration.minutes !== item.durationMinutes ? { durationMinutes: duration.minutes } : {}),
  };
}

export function servicePlanSongPatch(item: ServicePlanItem, song: WorshipSong | undefined): Partial<ServicePlanItem> {
  if (item.songRestricted) return {};
  return {
    songId: song?.id,
    title: song?.title ?? item.title,
    ...servicePlanArrangementPatch(item, song, activeDefaultArrangementId(song)),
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
  return plan.map(item => {
    if (item.isSectionHeading || item.songRestricted || !item.songId || item.durationMinutes != null) return item;
    const song = catalog.get(item.songId);
    const duration = item.arrangementUnavailable ? undefined : arrangementDuration(song, item.arrangementId ?? activeDefaultArrangementId(song));
    return duration?.minutes ? { ...item, durationMinutes: duration.minutes } : item;
  });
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

export function FillSongDurations({ plan, songs, onFill }: {
  plan: ServicePlanItem[];
  songs: readonly WorshipSong[];
  onFill: () => void;
}) {
  const next = fillMissingSongDurations(plan, songs);
  const count = next.filter((item, index) => item !== plan[index]).length;
  return count ? <button type="button" className="button button-secondary" onClick={onFill}>
    {fillLabels[getActiveLanguage()]} ({count})
  </button> : null;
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
