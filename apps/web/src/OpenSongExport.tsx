import { useState } from "react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { translate } from "./i18n";
import { downloadOpenSongBundle, downloadOpenSongSet } from "./open-song-set";
import { projectionCategoryNames, savedProjectionFiles } from "./worship-projection-files";

export function OpenSongExport({ event, songs, departmentId }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [arrangementNames, setArrangementNames] = useState(false);
  const [useCategories, setUseCategories] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ count?: number; missingSongs: string[] }>();
  const hasSongs = event.timePlan?.some(item => !item.isSectionHeading && item.songId && !item.songRestricted);

  async function download(includeFiles: boolean) {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const categoryNames = useCategories ? await projectionCategoryNames(departmentId) : undefined;
      const options = { arrangementNames, categoryNames };
      if (includeFiles) {
        const available = await savedProjectionFiles(event, songs, departmentId, "opensong", arrangementNames, files);
        setResult(await downloadOpenSongBundle(event, songs, available, options));
      } else {
        setResult(downloadOpenSongSet(event, songs, options));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export the OpenSong set.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="event-projection-format">
    <p>{translate("events.openSongHelp")}</p>
    {hasSongs && <>
      <label><input type="checkbox" checked={arrangementNames} disabled={busy}
        onChange={change => { setArrangementNames(change.currentTarget.checked); setResult(undefined); setError(""); }} /> {translate("events.projectionArrangementFilenames")}</label>
      <label><input type="checkbox" checked={useCategories} disabled={busy}
        onChange={change => { setUseCategories(change.currentTarget.checked); setResult(undefined); setError(""); }} /> {translate("events.projectionCategoryFolders")}</label>
      <label>OpenSong song files<input type="file" multiple disabled={busy}
        onChange={change => { setFiles(Array.from(change.currentTarget.files ?? [])); setResult(undefined); setError(""); }} /></label>
      <p>{arrangementNames ? "Match Song Title - Arrangement." : "Match Song Title."} You can select extensionless song files, .xml, or .ost files.</p>
      <p>Extract ZIP files into your OpenSong document folder.</p>
    </>}
    <div className="form-actions">
      <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => void download(false)}>{translate("events.downloadOpenSong")}</button>
      {hasSongs && <button className="button button-secondary" type="button" disabled={busy}
        onClick={() => void download(true)}>Download set with songs</button>}
    </div>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      {result.count !== undefined && <p>{result.count} {result.count === 1 ? "song" : "songs"} bundled.</p>}
      {result.missingSongs.length > 0 && <p>{result.count === undefined ? "Unresolved song references" : "Songs missing from the ZIP"} · {result.missingSongs.join(", ")}</p>}
    </div>}
  </div>;
}
