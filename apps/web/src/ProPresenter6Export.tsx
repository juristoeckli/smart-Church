import { useState, type FormEvent } from "react";
import { Download } from "lucide-react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { proPresenter6Playlist } from "./pro-presenter6-playlist";
import { savedProjectionFiles } from "./worship-projection-files";

export function ProPresenter6Export({ event, songs, departmentId }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
}) {
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Omit<Awaited<ReturnType<typeof proPresenter6Playlist>>, "blob">>();

  async function download(eventSubmit: FormEvent<HTMLFormElement>) {
    eventSubmit.preventDefault();
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const source = await savedProjectionFiles(event, songs, departmentId, "propresenter6", true, files);
      const { blob, ...summary } = await proPresenter6Playlist(event, songs, source);
      if (blob) {
        const title = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = [event.eventDate, title, "ProPresenter 6"].filter(Boolean).join(" - ") + ".pro6plx";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setResult(summary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export the ProPresenter 6 playlist.");
    } finally { setBusy(false); }
  }

  return <details className="event-projection-export">
    <summary className="button button-secondary"><Download size={15} /> ProPresenter 6</summary>
    <form onSubmit={eventSubmit => void download(eventSubmit)}>
      <p>Use saved arrangement files or add native .pro6 files named Song Title.pro6 or Song Title - Arrangement.pro6.</p>
      <label>Presentation files<input type="file" accept=".pro6" multiple disabled={busy}
        onChange={change => { setFiles(Array.from(change.currentTarget.files ?? [])); setError(""); setResult(undefined); }} /></label>
      <button className="button button-secondary" type="submit" disabled={busy}>
        {busy ? "Preparing playlist…" : "Download ProPresenter 6 bundle"}
      </button>
      {error && <p role="alert">{error}</p>}
      {result && <div role="status">
        <p>{result.embeddedCount ? `Downloaded ${result.playlistItemCount} playlist ${result.playlistItemCount === 1 ? "item" : "items"} using ${result.embeddedCount} presentation ${result.embeddedCount === 1 ? "file" : "files"}.`
          : "No native presentations matched this agenda."}</p>
        {result.missingSongs.length > 0 && <p>Missing presentation files: {result.missingSongs.join(", ")}</p>}
        {result.omittedTextItems.length > 0 && <p>Text items omitted: {result.omittedTextItems.join(", ")}</p>}
        {result.omittedSections.length > 0 && <p>Section headings omitted: {result.omittedSections.join(", ")}</p>}
      </div>}
    </form>
  </details>;
}
