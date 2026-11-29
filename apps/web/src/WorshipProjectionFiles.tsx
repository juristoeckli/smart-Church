import { useEffect, useState } from "react";
import type { ProjectionFormat } from "./worship-projection-files";

type Stored = { fileId: string; fileName: string; format: ProjectionFormat };
const labels: Record<ProjectionFormat, string> = { songbeamer: "SongBeamer", propresenter7: "ProPresenter 7", propresenter6: "ProPresenter 6", opensong: "OpenSong" };

export function WorshipProjectionFiles({ departmentId, csrfToken, arrangementId }: {
  departmentId: string; csrfToken: string; arrangementId: string;
}) {
  const url = "/api/worship/arrangements/" + encodeURIComponent(arrangementId) + "/projection-files";
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState("");
  const [result, setResult] = useState<{ attached: Stored[]; available: Stored[] }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const selected = result?.available.find(file => file.fileId === selectedId);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setError("");
    const params = new URLSearchParams({ available: "yes", search: search.trim() });
    const timer = window.setTimeout(() => {
      void fetch(url + "?" + params, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
        .then(async response => {
          const value = await response.json();
          if (!response.ok) throw new Error(value.error ?? "Could not load projection files.");
          if (!controller.signal.aborted) setResult(value);
        }).catch(cause => {
          if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load projection files.");
        });
    }, search ? 180 : 0);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [departmentId, open, revision, search, url]);

  async function update(file: Stored, attach: boolean) {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(url + "/" + file.format, {
        method: attach ? "PUT" : "DELETE",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(attach ? { "content-type": "application/json" } : {}) },
        ...(attach ? { body: JSON.stringify({ fileId: file.fileId }) } : {}),
      });
      if (!response.ok) {
        const value = await response.json();
        throw new Error(value.error ?? "Could not update the projection file.");
      }
      setSelectedId("");
      setRevision(current => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update the projection file.");
    } finally {
      setBusy(false);
    }
  }

  return <details onToggle={event => { if (event.currentTarget.open) setOpen(true); }}>
    <summary>Projection files</summary>
    {open && <div>
      {error && <p role="alert">{error}</p>}
      {result?.attached.map(file => <div key={file.format}>
        <span>{labels[file.format]} · {file.fileName}</span>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => void update(file, false)}
          aria-label={"Remove " + labels[file.format] + " file"}>Remove</button>
      </div>)}
      <p>Link a native presentation file from File Storage. Each format keeps one file per arrangement.</p>
      <label>Search File Storage<input type="search" maxLength={120} value={search} onChange={change => {
        setSearch(change.currentTarget.value); setSelectedId("");
      }} /></label>
      <label>File<select value={selectedId} disabled={busy || !result} onChange={change => setSelectedId(change.currentTarget.value)}>
        <option value="">Select a file</option>
        {result?.available.map(file => <option key={file.fileId} value={file.fileId}>{labels[file.format]} · {file.fileName}</option>)}
      </select></label>
      <button className="button button-secondary" type="button" disabled={busy || !selected}
        onClick={() => { if (selected) void update(selected, true); }}>Link file</button>
    </div>}
  </details>;
}
