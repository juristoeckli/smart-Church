import { Download } from "lucide-react";
import { useState } from "react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { downloadOpenSongBundle } from "./open-song-set";
import { savedProjectionFiles } from "./worship-projection-files";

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
  const [result, setResult] = useState<{ count: number; missingSongs: string[] }>();

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      let categoryNames: ReadonlyMap<string, string> | undefined;
      if (useCategories) {
        const response = await fetch("/api/worship/song-categories", { headers: { "x-department-id": departmentId }, cache: "no-store" });
        if (!response.ok) throw new Error("Could not load song categories for OpenSong.");
        const { categories } = await response.json() as { categories: Array<{ id: string; name: string }> };
        categoryNames = new Map(categories.map(category => [category.id, category.name]));
      }
      const available = await savedProjectionFiles(event, songs, departmentId, "opensong", arrangementNames, files);
      setResult(await downloadOpenSongBundle(event, songs, available, { arrangementNames, categoryNames }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the OpenSong ZIP.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="event-projection-export">
    <summary className="button button-secondary"><Download size={15} /> OpenSong ZIP</summary>
    <p>Extract the Sets and Songs folders into your OpenSong document folder.</p>
    <label><input type="checkbox" checked={arrangementNames} disabled={busy}
      onChange={change => { setArrangementNames(change.currentTarget.checked); setResult(undefined); }} /> Use arrangement filenames</label>
    <label><input type="checkbox" checked={useCategories} disabled={busy}
      onChange={change => { setUseCategories(change.currentTarget.checked); setResult(undefined); }} /> Put songs in category folders</label>
    <label>OpenSong song files<input type="file" multiple disabled={busy}
      onChange={change => { setFiles(Array.from(change.currentTarget.files ?? [])); setResult(undefined); setError(""); }} /></label>
    <p>{arrangementNames ? "Match Song Title - Arrangement." : "Match Song Title."} You can select extensionless song files, .xml, or .ost files.</p>
    <button className="button button-secondary" type="button" disabled={busy}
      onClick={() => void download()}>{busy ? "Preparing ZIP…" : "Download set with songs"}</button>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      <p>{result.count} {result.count === 1 ? "song" : "songs"} bundled.</p>
      {result.missingSongs.length > 0 && <p>Still needed in the OpenSong library: {result.missingSongs.join(", ")}</p>}
    </div>}
  </details>;
}
