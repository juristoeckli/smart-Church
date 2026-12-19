import { useState } from "react";
import type { ServicePlanItem, WorshipSong } from "@smart-church/contracts";
import { downloadAgendaView, printAgendaView } from "./print-agenda-view";
import { getActiveLanguage, translate } from "./i18n";
import { runSheetSections } from "./live-run-sheet-schedule";
import { servicePlanSongDetails } from "./service-plan-song-details";

const songListLabels = {
  en: ["Print song list", "Export songs (CSV)", "Section", "Item", "Allow pop-ups to print this list."],
  de: ["Liedliste drucken", "Lieder exportieren (CSV)", "Abschnitt", "Punkt", "Zum Drucken bitte Pop-ups erlauben."],
  fr: ["Imprimer les chants", "Exporter les chants (CSV)", "Section", "Élément", "Autorisez les fenêtres contextuelles pour imprimer la liste."],
  it: ["Stampa scaletta", "Esporta canti (CSV)", "Sezione", "Elemento", "Consenti i popup per stampare la scaletta."],
};

export function EventSongSequence({ plan, songs, timeAt, openSong, title, context }: {
  title: string;
  context: string;
  plan: ServicePlanItem[];
  songs: WorshipSong[];
  timeAt: (item: ServicePlanItem, index: number) => string;
  openSong: (id: string, arrangementId?: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [blocked, setBlocked] = useState(false);
  const [print, download, section, itemLabel, warning] = songListLabels[getActiveLanguage()];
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
  function exportTable() {
    const table = document.createElement("table");
    const header = table.createTHead().insertRow();
    for (const text of ["#", translate("events.time"), section, itemLabel, translate("events.songTitle"),
      translate("events.arrangement"), translate("events.songKeyFilter"), translate("events.arrangementTempo"),
      translate("events.arrangementMeter")]) {
      const cell = document.createElement("th");
      cell.textContent = text;
      header.append(cell);
    }
    const body = table.createTBody();
    entries.forEach(({ item, index, song, arrangement }, order) => {
      const row = body.insertRow();
      for (const value of [order + 1, timeAt(item, index), sections.get(item), item.title, song.title,
        arrangement?.name, arrangement?.key || song.defaultKey, arrangement?.bpm ?? song.bpm,
        arrangement?.timeSignature || song.timeSignature]) {
        row.insertCell().textContent = String(value ?? "");
      }
    });
    return table;
  }
  return <details id="event-detail-songs" className="event-details-section" onToggle={e => setExpanded(e.currentTarget.open)}>
    <summary>{translate("events.agendaSongs")} ({entries.length})</summary>
    {expanded && <div className="form-actions">
      <button className="button button-secondary" type="button" onClick={() => setBlocked(!printAgendaView(exportTable(), title, context))}>{print}</button>
      <button className="button button-secondary" type="button" onClick={() => downloadAgendaView(exportTable(), [title, context, translate("events.agendaSongs")].join("-"))}>{download}</button>
      {blocked && <p role="alert">{warning}</p>}
    </div>}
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
