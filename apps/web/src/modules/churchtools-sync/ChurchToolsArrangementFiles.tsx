import { useEffect, useRef, useState } from "react";
import { Download, Headphones, X } from "lucide-react";
import { translate } from "../../i18n";
import { AudioPreview } from "../../WorshipFiles";
import { churchToolsArrangementFilesPath, churchToolsSongBeamerPath } from "./arrangement-file-endpoints";
import { translateArrangementFile } from "./arrangement-file-translations";

type LocalFile = { fileId: string; fileName: string; fileSize: number };
type LocalCopies = {
  files: LocalFile[];
  canRemove?: boolean;
  songBeamerFileId?: string | null;
  canSelectSongBeamer?: boolean;
};
const t = (message: string) => translateArrangementFile(message) ?? message;
const isMp3 = (file: LocalFile) => file.fileName.toLowerCase().endsWith(".mp3");
const isSongBeamer = (file: LocalFile) => file.fileName.toLowerCase().endsWith(".sng");

export function ChurchToolsArrangementFiles({ departmentId, csrfToken, arrangementId }: {
  departmentId: string; csrfToken: string; arrangementId: string;
}) {
  const path = churchToolsArrangementFilesPath(arrangementId);
  const songBeamerPath = churchToolsSongBeamerPath(arrangementId);
  const [open, setOpen] = useState(false);
  const [copies, setCopies] = useState<LocalCopies>();
  const [previewId, setPreviewId] = useState<string>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const action = useRef<AbortController>(null);

  const filePath = (fileId: string) => path + "/" + encodeURIComponent(fileId);
  const canChooseSongBeamer = Boolean(csrfToken && copies?.canSelectSongBeamer === true);

  useEffect(() => () => action.current?.abort(), [departmentId, path]);

  useEffect(() => {
    if (!open) return;
    const request = new AbortController();
    void (async () => {
      try {
        const response = await fetch(path, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: request.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json() as LocalCopies;
        if (!Array.isArray(result.files)) throw new Error();
        if (!request.signal.aborted) {
          setCopies(result);
          setLoadFailed(false);
          setPreviewId(current => result.files.some(file => file.fileId === current && isMp3(file)) ? current : undefined);
        }
      } catch {
        if (!request.signal.aborted) {
          setCopies(undefined);
          setPreviewId(undefined);
          setLoadFailed(true);
        }
      }
    })();
    return () => request.abort();
  }, [departmentId, open, path, revision]);

  async function performAction(fallback: string, run: (signal: AbortSignal) => Promise<void>) {
    if (action.current) return;
    const request = new AbortController();
    action.current = request;
    setBusy(true);
    setError("");
    try {
      await run(request.signal);
    } catch {
      if (!request.signal.aborted) setError(fallback);
    } finally {
      if (action.current === request) {
        action.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  }

  async function act(file: LocalFile, remove = false) {
    if (action.current || (remove && (!csrfToken || copies?.canRemove !== true))) return;
    if (remove && !window.confirm(t("Remove the local copy of {name}? The source file stays in ChurchTools.").replace("{name}", () => file.fileName))) return;
    await performAction(remove ? "Could not remove the local copy." : "Could not download the imported file.", async signal => {
      const response = await fetch(filePath(file.fileId) + (remove ? "" : "/download"), {
        method: remove ? "DELETE" : "GET",
        headers: { "x-department-id": departmentId, ...(remove ? { "x-csrf-token": csrfToken } : {}) },
        cache: "no-store", signal,
      });
      if (!response.ok) throw new Error();
      if (remove) {
        if (signal.aborted) return;
        setPreviewId(current => current === file.fileId ? undefined : current);
        setCopies(current => current && {
          ...current,
          files: current.files.filter(item => item.fileId !== file.fileId),
          songBeamerFileId: current.songBeamerFileId === file.fileId ? null : current.songBeamerFileId,
        });
        setRevision(current => current + 1);
        return;
      }
      const bytes = await response.blob();
      if (signal.aborted) return;
      const url = URL.createObjectURL(bytes);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }

  async function chooseSongBeamer(file: LocalFile | null) {
    if (!canChooseSongBeamer || (file && !isSongBeamer(file))) return;
    await performAction("Could not update the SongBeamer selection.", async signal => {
      const response = await fetch(songBeamerPath, {
        method: file ? "PUT" : "DELETE",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(file ? { "content-type": "application/json" } : {}) },
        ...(file ? { body: JSON.stringify({ fileId: file.fileId }) } : {}),
        cache: "no-store", signal,
      });
      if (signal.aborted) return;
      if (!response.ok) {
        if (response.status === 409) { setError("The SongBeamer selection is busy. Try again."); return; }
        if ([401, 403, 404, 422].includes(response.status)) {
          setRevision(current => current + 1);
          setError("This SongBeamer file or selection is no longer available.");
          return;
        }
        throw new Error();
      }
      const result = file ? await response.json().catch(() => null) as { file?: LocalFile } | null : null;
      if (signal.aborted) return;
      setRevision(current => current + 1);
      if (file ? result?.file?.fileId !== file.fileId : response.status !== 204) throw new Error();
      setCopies(current => current && { ...current, songBeamerFileId: file?.fileId ?? null });
    });
  }

  return <details className="worship-files churchtools-arrangement-files" onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (!expanded) { setCopies(undefined); setPreviewId(undefined); setLoadFailed(false); setError(""); }
  }}>
    <summary>{t("Imported ChurchTools files")}</summary>
    {open && <div className="stack">
      {loadFailed ? <div>
        <p role="alert">{t("Could not load imported ChurchTools files.")}</p>
        <button type="button" className="button button-secondary" onClick={() => { setLoadFailed(false); setRevision(current => current + 1); }}>
          {t("Try again")}
        </button>
      </div> : !copies ? <p role="status">{t("Loading imported ChurchTools files…")}</p>
        : copies.files.length ? <>
          {copies.files.some(isSongBeamer) && <small>{t("SongBeamer exports use the selected ChurchTools file when no native SongBeamer file is available.")}</small>}
          <ul>{copies.files.map(file => {
            const selected = copies.songBeamerFileId === file.fileId;
            const audioLabel = translate(previewId === file.fileId ? "events.worshipCloseAudioPreview" : "events.worshipPreviewAudio");
            const chooseLabel = t(selected ? "Clear SongBeamer fallback" : "Use as SongBeamer fallback");
            return <li key={file.fileId}>
              <span>{file.fileName} · {file.fileSize.toLocaleString()} B
                {selected && <> · <strong>{t("Selected as SongBeamer fallback")}</strong></>}</span>
              <button type="button" className="button button-quiet" disabled={busy}
                aria-label={translate("events.worshipDownloadFile") + " · " + file.fileName} onClick={() => void act(file)}>
                <Download size={14} />{translate("events.worshipDownloadFile")}
              </button>
              {isMp3(file) && <button type="button" className="button button-quiet" aria-expanded={previewId === file.fileId}
                aria-label={audioLabel + " · " + file.fileName} onClick={() => setPreviewId(current => current === file.fileId ? undefined : file.fileId)}>
                <Headphones size={14} />{audioLabel}
              </button>}
              {canChooseSongBeamer && isSongBeamer(file) && <button type="button" className="button button-quiet" disabled={busy}
                aria-label={chooseLabel + " · " + file.fileName} onClick={() => void chooseSongBeamer(selected ? null : file)}>
                {chooseLabel}
              </button>}
              {csrfToken && copies.canRemove === true && <button type="button" className="button button-quiet" disabled={busy}
                aria-label={t("Remove local copy") + " · " + file.fileName} onClick={() => void act(file, true)}>
                <X size={14} />{t("Remove local copy")}
              </button>}
              {previewId === file.fileId && <AudioPreview downloadPath={filePath(file.fileId) + "/download"}
                departmentId={departmentId} label={file.fileName} />}
            </li>;
          })}</ul>
        </> : <p>{t("This arrangement has no imported ChurchTools files.")}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
