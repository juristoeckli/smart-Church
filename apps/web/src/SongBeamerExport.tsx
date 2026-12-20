import { useState } from "react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { savedProjectionFiles } from "./worship-projection-files";
import { downloadChurchToolsSongBeamer } from "./modules/churchtools-sync/arrangement-file-endpoints";
import { downloadSongBeamerSchedule, downloadSongBeamerBundle, songBeamerTextOnlySongs } from "./song-beamer-schedule";
import { translate } from "./i18n";

export function SongBeamerExport({ event, songs, departmentId, useChurchToolsFiles = false }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
  useChurchToolsFiles?: boolean;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [includeArrangements, setIncludeArrangements] = useState(false);
  const [result, setResult] = useState<{ count: number; missingSongs: string[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const textOnly = songBeamerTextOnlySongs(event.timePlan ?? [], songs, includeArrangements);

  async function bundle() {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const source = await savedProjectionFiles(event, songs, departmentId, "songbeamer", includeArrangements, files,
        useChurchToolsFiles ? downloadChurchToolsSongBeamer : undefined);
      setResult(await downloadSongBeamerBundle(event, songs, includeArrangements, source));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the SongBeamer bundle.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="event-projection-format">
    <p>Open the .col schedule in SongBeamer or import the ZIP with matching .sng song files.</p>
    <label><input type="checkbox" checked={includeArrangements} disabled={busy}
      onChange={change => { setIncludeArrangements(change.currentTarget.checked); setResult(undefined); }} /> {translate("events.projectionArrangementFilenames")}</label>
    <label>Song files<input type="file" accept=".sng" multiple disabled={busy}
      onChange={change => { setFiles(Array.from(change.currentTarget.files ?? [])); setResult(undefined); setError(""); }} /></label>
    <p>{includeArrangements ? "Use Song Title - Arrangement.sng for arranged songs." : "Use Song Title.sng for linked songs."}</p>
    {textOnly.length > 0 && <div role="status">
      <p>These song cues will appear as text only. Check for unavailable songs or arrangements and duplicate filenames.</p>
      <ul>{textOnly.map((title, index) => <li key={index} data-no-translate>{title}</li>)}</ul>
    </div>}
    <div className="form-actions">
      <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => downloadSongBeamerSchedule(event, songs, includeArrangements)}>Download schedule</button>
      <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => void bundle()}>{busy ? "Preparing ZIP…" : "Download schedule with songs"}</button>
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      <p>Downloaded with {result.count} bundled {result.count === 1 ? "song" : "songs"}.</p>
      {result.missingSongs.length > 0 && <p>Still needed in the song library: {result.missingSongs.join(", ")}</p>}
    </div>}
  </div>;
}
