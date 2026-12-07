import { useState } from "react";
import type { ServiceEvent, WorshipSong } from "@smart-church/contracts";
import { proPresenter5Playlist } from "./pro-presenter5-playlist";
import { projectionCategoryNames } from "./worship-projection-files";
import { translate } from "./i18n";

export function ProPresenter5Export({ event, songs, departmentId }: {
  event: Pick<ServiceEvent, "title" | "eventDate" | "timePlan">;
  songs: WorshipSong[];
  departmentId: string;
}) {
  const [useCategories, setUseCategories] = useState(false);
  const [arrangementNames, setArrangementNames] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Omit<ReturnType<typeof proPresenter5Playlist>, "blob">>();

  async function download() {
    if (busy) return;
    setBusy(true);
    setError("");
    setResult(undefined);
    try {
      const categoryNames = useCategories ? await projectionCategoryNames(departmentId) : undefined;
      const { blob, ...summary } = proPresenter5Playlist(event, songs, { categoryNames, arrangementNames });
      if (blob) {
        const title = event.title.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, "-").trim().slice(0, 100);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = [event.eventDate, title, "ProPresenter 5"].filter(Boolean).join(" - ") + ".pro5plx";
        document.body.append(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      setResult(summary);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not export the ProPresenter 5 playlist.");
    } finally { setBusy(false); }
  }

  return <div className="event-projection-format">
    <p>{translate(arrangementNames ? "events.proPresenter5ArrangementHelp" : "events.proPresenter5TitleHelp")}</p>
    <label><input type="checkbox" checked={arrangementNames} disabled={busy}
      onChange={event => { setArrangementNames(event.currentTarget.checked); setResult(undefined); setError(""); }} /> {translate("events.projectionArrangementFilenames")}</label>
    <label><input type="checkbox" checked={useCategories} disabled={busy}
      onChange={event => { setUseCategories(event.currentTarget.checked); setResult(undefined); setError(""); }} /> {translate("events.projectionCategoryFolders")}</label>
    <button className="button button-secondary" type="button" disabled={busy} onClick={() => void download()}>
      {busy ? "Preparing playlist…" : "Download ProPresenter 5 playlist"}
    </button>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      <p>{result.referenceCount ? `Downloaded ${result.referenceCount} song ${result.referenceCount === 1 ? "reference" : "references"}.`
        : "There are no eligible songs in this agenda."}</p>
      {result.missingSongs.length > 0 && <p>Unresolved songs: {result.missingSongs.join(", ")}</p>}
      {result.omittedTextItems.length > 0 && <p>Text items omitted: {result.omittedTextItems.join(", ")}</p>}
    </div>}
  </div>;
}
