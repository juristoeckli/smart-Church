import { useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { savedProjectionFiles } from "./worship-projection-files";
import { proPresenter7Playlist } from "./pro-presenter-playlist";

export function ProPresenterExport({ event, songs, departmentId }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{ embeddedCount: number; missingSongs: string[] }>();

  async function download(eventSubmit: FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const source = await savedProjectionFiles(event, songs, departmentId, "propresenter7", true, files);
      const { blob, embeddedCount, missingSongs } = await proPresenter7Playlist(event, songs, source);
      const title = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = [event.eventDate, title, "ProPresenter 7"].filter(Boolean).join(" - ") + ".proplaylist";
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setResult({ embeddedCount, missingSongs });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export the ProPresenter playlist.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="event-projection-export">
    <summary className="button button-secondary"><Download size={15} /> ProPresenter 7</summary>
    <form onSubmit={eventSubmit => void download(eventSubmit)}>
      <p>Saved arrangement files are included when available. To supply a file for this download, use Song Title.pro or Song Title - Arrangement.pro.</p>
      <label>Presentation files<input type="file" accept=".pro" multiple disabled={busy}
        onChange={change => { setFiles(Array.from(change.currentTarget.files ?? [])); setError(""); setResult(undefined); }} /></label>
      <button className="button button-secondary" type="submit" disabled={busy}>
        {busy ? "Preparing playlist…" : "Download playlist bundle"}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && <div role="status">
        <p>Downloaded with {result.embeddedCount} embedded {result.embeddedCount === 1 ? "presentation" : "presentations"}.</p>
        {result.missingSongs.length > 0 && <p>Song placeholders: {result.missingSongs.join(", ")}</p>}
      </div>}
    </form>
  </details>;
}
