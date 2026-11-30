import { useEffect, useRef, useState } from "react";
import { Download, Headphones, X } from "lucide-react";
import { translate } from "../../i18n";
import { AudioPreview } from "../../WorshipFiles";
import { churchToolsArrangementFilesPath, churchToolsProPresenter6Path, churchToolsProPresenter7Path, churchToolsSongBeamerPath } from "./arrangement-file-endpoints";
import { translateArrangementFile } from "./arrangement-file-translations";

type LocalFile = { fileId: string; fileName: string; fileSize: number };
type LocalCopies = {
  files: LocalFile[];
  canRemove?: boolean;
  songBeamerFileId?: string | null;
  canSelectSongBeamer?: boolean;
  proPresenter6FileId?: string | null;
  canSelectProPresenter6?: boolean;
  proPresenter7FileId?: string | null;
  canSelectProPresenter7?: boolean;
};
const t = (message: string) => translateArrangementFile(message) ?? message;
const isMp3 = (file: LocalFile) => file.fileName.toLowerCase().endsWith(".mp3");
const fallbackFormats = [
  { name: "SongBeamer", suffix: ".sng", path: churchToolsSongBeamerPath,
    selectedId: "songBeamerFileId", capability: "canSelectSongBeamer" },
  { name: "ProPresenter 6", suffix: ".pro6", path: churchToolsProPresenter6Path,
    selectedId: "proPresenter6FileId", capability: "canSelectProPresenter6" },
  { name: "ProPresenter 7", suffix: ".pro", path: churchToolsProPresenter7Path,
    selectedId: "proPresenter7FileId", capability: "canSelectProPresenter7" },
] as const;
type FallbackFormat = typeof fallbackFormats[number];
const formatMatches = (file: LocalFile, format: FallbackFormat) => file.fileName.toLowerCase().endsWith(format.suffix);
const formatText = (message: string, format: FallbackFormat) => t(message).replaceAll("{format}", format.name);

export function ChurchToolsArrangementFiles({ departmentId, csrfToken, arrangementId }: {
  departmentId: string; csrfToken: string; arrangementId: string;
}) {
  const path = churchToolsArrangementFilesPath(arrangementId);
  const [open, setOpen] = useState(false);
  const [copies, setCopies] = useState<LocalCopies>();
  const [previewId, setPreviewId] = useState<string>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const action = useRef<AbortController>(null);

  const filePath = (fileId: string) => path + "/" + encodeURIComponent(fileId);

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
        const format = fallbackFormats.find(item => formatMatches(file, item));
        setCopies(current => current && {
          ...current,
          files: current.files.filter(item => item.fileId !== file.fileId),
          ...(format && current[format.selectedId] === file.fileId ? { [format.selectedId]: null } : {}),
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

  async function chooseFallback(format: FallbackFormat, file: LocalFile | null) {
    if (!csrfToken || copies?.[format.capability] !== true || (file && !formatMatches(file, format))) return;
    await performAction(formatText("Could not update the {format} selection.", format), async signal => {
      const response = await fetch(format.path(arrangementId), {
        method: file ? "PUT" : "DELETE",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(file ? { "content-type": "application/json" } : {}) },
        ...(file ? { body: JSON.stringify({ fileId: file.fileId }) } : {}),
        cache: "no-store", signal,
      });
      if (signal.aborted) return;
      if (!response.ok) {
        if (response.status === 409) { setError(formatText("The {format} selection is busy. Try again.", format)); return; }
        if ([401, 403, 404, 422].includes(response.status)) {
          setRevision(current => current + 1);
          setError(formatText("This {format} file or selection is no longer available.", format));
          return;
        }
        throw new Error();
      }
      const result = file ? await response.json().catch(() => null) as { file?: LocalFile } | null : null;
      if (signal.aborted) return;
      setRevision(current => current + 1);
      if (file ? result?.file?.fileId !== file.fileId : response.status !== 204) throw new Error();
      setCopies(current => current && { ...current, [format.selectedId]: file?.fileId ?? null });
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
          {fallbackFormats.map(format => copies.files.some(file => formatMatches(file, format)) && <small key={format.name}>
            {formatText("{format} exports use the selected ChurchTools file when no native {format} file is available.", format)}
          </small>)}
          <ul>{copies.files.map(file => {
            const format = fallbackFormats.find(item => formatMatches(file, item));
            const selected = format && copies[format.selectedId] === file.fileId;
            const chooseLabel = format ? formatText(selected ? "Clear {format} fallback" : "Use as {format} fallback", format) : "";
            const audioLabel = translate(previewId === file.fileId ? "events.worshipCloseAudioPreview" : "events.worshipPreviewAudio");
            return <li key={file.fileId}>
              <span>{file.fileName} · {file.fileSize.toLocaleString()} B
                {selected && format && <> · <strong>{formatText("Selected as {format} fallback", format)}</strong></>}</span>
              <button type="button" className="button button-quiet" disabled={busy}
                aria-label={translate("events.worshipDownloadFile") + " · " + file.fileName} onClick={() => void act(file)}>
                <Download size={14} />{translate("events.worshipDownloadFile")}
              </button>
              {isMp3(file) && <button type="button" className="button button-quiet" aria-expanded={previewId === file.fileId}
                aria-label={audioLabel + " · " + file.fileName} onClick={() => setPreviewId(current => current === file.fileId ? undefined : file.fileId)}>
                <Headphones size={14} />{audioLabel}
              </button>}
              {csrfToken && format && copies[format.capability] === true && <button type="button" className="button button-quiet" disabled={busy}
                aria-label={chooseLabel + " · " + file.fileName} onClick={() => void chooseFallback(format, selected ? null : file)}>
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
