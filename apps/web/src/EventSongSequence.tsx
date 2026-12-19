import { useState } from "react";
import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { translate } from "./i18n";
import { runSheetSections } from "./live-run-sheet-schedule";
import { servicePlanSongDetails } from "./service-plan-song-details";

export function EventSongSequence({ plan, songs, timeAt, openSong }: {
  plan: ServicePlanItem[];
  songs: WorshipSong[];
  timeAt: (item: ServicePlanItem, index: number) => string;
  openSong: (id: string, arrangementId?: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const sections = runSheetSections(plan);
  const catalog = new Map(songs.map(song => [song.id, song]));
  const entries = plan.flatMap((item, index) => {
    if (!item.songId || item.isSectionHeading || item.songRestricted) return [];
    const song = catalog.get(item.songId);
    if (!song) return [];
    const arrangement = song.arrangements.find(option => option.id === item.arrangementId);
    return [{ item, index, song, arrangement }];
  });
  if (!entries.length) return null;
  return <details id="event-detail-songs" className="event-details-section" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{translate("events.agendaSongs")} ({entries.length})</summary>
    {expanded && <ol>{entries.map(({ item, index, song, arrangement }) => {
      const context = [timeAt(item, index), sections.get(item), item.title !== song.title && item.title].filter(Boolean);
      return <li key={item.agendaItemId ?? index}>
        {context.length > 0 && <div data-no-translate>{context.join(" · ")}</div>}
        <button type="button" className="staffing-person-link" data-no-translate
          onClick={() => openSong(song.id, item.arrangementId)}>{servicePlanSongDetails(song, arrangement)}</button>
      </li>;
    })}</ol>}
  </details>;
}
