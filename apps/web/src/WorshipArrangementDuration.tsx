import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { translate } from "./i18n";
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
  const duration = arrangementDuration(song, arrangementId);
  return {
    arrangementId,
    ...(duration && duration.minutes !== item.durationMinutes ? { durationMinutes: duration.minutes } : {}),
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

export function UseArrangementDuration({ item, songs, onUse }: {
  item: ServicePlanItem;
  songs: readonly WorshipSong[];
  onUse: (minutes: number) => void;
}) {
  if (!item.songId || item.songRestricted) return null;
  const song = songs.find(candidate => candidate.id === item.songId);
  const duration = arrangementDuration(song, item.arrangementId ?? activeDefaultArrangementId(song));
  if (!duration || item.durationMinutes === duration.minutes) return null;
  return <button className="button button-secondary" type="button" onClick={() => onUse(duration.minutes)}>
    {translate("events.useArrangementDuration").replace("{duration}", formatArrangementDuration(duration.seconds)).replace("{minutes}", String(duration.minutes))}
  </button>;
}
