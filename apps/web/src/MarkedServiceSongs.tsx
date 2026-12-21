import { personalPlanMatcher } from "./service-plan-responsibility-ui";
import { RehearsalMaterials } from "./EventSongSequence";
import { scheduleServicePlan, type ServiceEvent, type WorshipSong } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import { planArrangement, servicePlanSongDetails } from "./service-plan-song-details";

export function MarkedServiceSongs({ events, catalog, eventLabel, openEvent, openCue, openSong, departmentId, localFiles, importedFiles, personal }: {
  personal?: { matches: (position: NonNullable<ServiceEvent["positions"]>[number]) => boolean; pending: boolean };
  departmentId: string; localFiles: boolean; importedFiles: boolean;
  events: ServiceEvent[];
  catalog: ReadonlyMap<string, WorshipSong>;
  eventLabel: (event: ServiceEvent) => string;
  openEvent: (event: ServiceEvent) => void;
  openCue: (event: ServiceEvent, index: number, songId: string) => void;
  openSong: (eventId: string, songId: string, arrangementId: string | undefined, trigger: HTMLButtonElement) => void;
}) {
  const language = getActiveLanguage();
  const groups = new Map<string, {
    label: string; song: WorshipSong; arrangement?: WorshipSong["arrangements"][number]; unavailable: boolean;
    services: Map<ServiceEvent, { index: number; label: string }[]>;
  }>();
  for (const event of events) {
    const mine = personal && personalPlanMatcher((event.positions ?? []).filter(personal.matches),
      personal.pending ? undefined : event.viewerAgendaContactId);
    const schedule = event.isAllDay ? null : scheduleServicePlan(event.timePlan ?? [], event.startTime);
    event.timePlan?.forEach((item, index) => {
      if (mine && !mine(item)) return;
      if (!item.songId || item.songRestricted || item.isSectionHeading) return;
      const song = catalog.get(item.songId);
      if (!song) return;
      const selected = item.arrangementUnavailable ? null : item.arrangementId;
      const arrangement = planArrangement(song, selected);
      const key = JSON.stringify([song.id, arrangement?.id ?? selected, selected === null]);
      let group = groups.get(key);
      if (!group) {
        group = {
          label: servicePlanSongDetails(song, arrangement, selected, language),
          song, arrangement,
          unavailable: selected === null || (!!selected && !arrangement), services: new Map(),
        };
        groups.set(key, group);
      }
      const cues = group.services.get(event) ?? [];
      const timing = schedule?.[index];
      const offset = timing?.dayOffset ? (timing.dayOffset > 0 ? "+" : "") + timing.dayOffset + "d " : "";
      const time = timing ? offset + timing.startTime : item.startTime;
      cues.push({ index, label: ["#" + (index + 1), time, item.title].filter(Boolean).join(" · ") });
      group.services.set(event, cues);
    });
  }
  if (!groups.size) return null;
  const title = personal ? { en: "My songs", de: "Meine Lieder", fr: "Mes chants", it: "I miei canti" }[language] : {
    en: "Songs by arrangement", de: "Lieder nach Arrangement",
    fr: "Chants par arrangement", it: "Canti per arrangiamento",
  }[language];
  return <details className={personal ? "personal-service-songs" : "marked-service-songs"}>
    <summary>{title} ({groups.size})</summary>
    {[...groups].map(([key, group]) => {
      const services = [...group.services];
      return <div key={key} className="event-duty-quick-filters">
        <button type="button" className="staffing-person-link" disabled={group.unavailable}
          onClick={e => openSong(services[0][0].id, group.song.id, group.arrangement?.id, e.currentTarget)}>
          <bdi data-no-translate>{group.label}</bdi>
        </button>
        {services.map(([event, cues]) => <div key={event.id} className="song-service-cues">
          <button type="button" className="button button-secondary" onClick={() => openEvent(event)}>
            <bdi data-no-translate>{eventLabel(event)}</bdi> × {cues.length}
          </button>
          {cues.map(cue => <button key={cue.index} type="button" className="song-run-sheet-cue"
            aria-label={eventLabel(event) + " · " + cue.label} onClick={() => openCue(event, cue.index, group.song.id)}>
            <bdi data-no-translate>{cue.label}</bdi>
          </button>)}
        </div>)}
        {!group.unavailable && <RehearsalMaterials song={group.song} arrangement={group.arrangement}
          departmentId={departmentId} localFiles={localFiles} importedFiles={importedFiles} />}
      </div>;
    })}
  </details>;
}
