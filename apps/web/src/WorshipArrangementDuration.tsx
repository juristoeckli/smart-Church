import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { translate } from "./i18n";

export function formatArrangementDuration(seconds: number | null | undefined) {
  return seconds ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : "";
}

export function parseArrangementDuration(value: string) {
  const input = value.trim();
  if (!input) return null;
  const parts = /^(\d{1,4}):([0-5]\d)$/.exec(input);
  if (!parts) return undefined;
  const seconds = Number(parts[1]) * 60 + Number(parts[2]);
  return seconds >= 1 && seconds <= 86_400 ? seconds : undefined;
}

export function UseArrangementDuration({ item, songs, onUse }: {
  item: ServicePlanItem;
  songs: readonly WorshipSong[];
  onUse: (minutes: number) => void;
}) {
  if (!item.songId || !item.arrangementId) return null;
  const song = songs.find(candidate => candidate.id === item.songId);
  const arrangement = song?.arrangements.find(candidate => candidate.id === item.arrangementId && candidate.active);
  const seconds = arrangement?.durationSeconds;
  if (!seconds || !song?.active) return null;
  const minutes = Math.ceil(seconds / 60);
  if (item.durationMinutes === minutes) return null;
  return <button className="button button-secondary" type="button" onClick={() => onUse(minutes)}>
    {translate("events.useArrangementDuration").replace("{duration}", formatArrangementDuration(seconds)).replace("{minutes}", String(minutes))}
  </button>;
}
