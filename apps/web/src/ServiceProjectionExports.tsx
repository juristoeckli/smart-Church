import { useState } from "react";
import { Download } from "lucide-react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { translate } from "./i18n";
import { OpenSongExport } from "./OpenSongExport";
import { ProPresenter5Export } from "./ProPresenter5Export";
import { ProPresenter6Export } from "./ProPresenter6Export";
import { ProPresenterExport } from "./ProPresenterExport";
import { SongBeamerExport } from "./SongBeamerExport";

export function ServiceProjectionExports({ event, songs, departmentId, useChurchToolsFiles }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
  useChurchToolsFiles: boolean;
}) {
  const [selected, setSelected] = useState("opensong");
  const hasSongs = Boolean(event.timePlan?.some(item => !item.isSectionHeading && item.songId && !item.songRestricted));
  const common = { event, songs, departmentId };
  const withSourceFiles = { ...common, useChurchToolsFiles };
  const formats = [
    { id: "opensong", label: "OpenSong", panel: <OpenSongExport {...common} /> },
    { id: "songbeamer", label: "SongBeamer", panel: <SongBeamerExport {...withSourceFiles} /> },
    ...(hasSongs ? [{ id: "propresenter5", label: "ProPresenter 5", panel: <ProPresenter5Export {...common} /> }] : []),
    { id: "propresenter6", label: "ProPresenter 6", panel: <ProPresenter6Export {...withSourceFiles} /> },
    { id: "propresenter7", label: "ProPresenter 7", panel: <ProPresenterExport {...withSourceFiles} /> },
  ];
  const format = formats.some(item => item.id === selected) ? selected : "opensong";

  return <details className="event-projection-export">
    <summary className="button button-secondary"><Download size={15} aria-hidden="true" />{translate("events.projectionExport")}</summary>
    <div className="event-projection-settings">
      <label>{translate("events.projectionFormat")}
        <select value={format} onChange={change => setSelected(change.currentTarget.value)}>
          {formats.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
        </select>
      </label>
      {formats.map(item => <div key={item.id} hidden={format !== item.id}>{item.panel}</div>)}
    </div>
  </details>;
}
