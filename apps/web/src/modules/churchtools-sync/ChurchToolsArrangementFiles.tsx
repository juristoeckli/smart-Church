import { useEffect, useRef, useState } from "react";
import { Download, X } from "lucide-react";
import { translate } from "../../i18n";
import { translateArrangementFile } from "./arrangement-file-translations";

type LocalFile = { fileId: string; fileName: string; fileSize: number };
type LocalCopies = { files: LocalFile[]; canRemove?: boolean };
const t = (message: string) => translateArrangementFile(message) ?? message;

export function ChurchToolsArrangementFiles({ departmentId, csrfToken, arrangementId }: {
  departmentId: string; csrfToken: string; arrangementId: string;
}) {
  const path = "/api/modules/sync/churchtools/worship/arrangements/" + encodeURIComponent(arrangementId) + "/files";
  const [open, setOpen] = useState(false);
  const [copies, setCopies] = useState<LocalCopies>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const action = useRef<AbortController>(null);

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
        }
      } catch {
        if (!request.signal.aborted) {
          setCopies(undefined);
          setLoadFailed(true);
        }
      }
    })();
    return () => request.abort();
  }, [departmentId, open, path, revision]);

  async function act(file: LocalFile, remove = false) {
    if (action.current || (remove && (!csrfToken || copies?.canRemove !== true))) return;
    if (remove && !window.confirm(t("Remove the local copy of {name}? The source file stays in ChurchTools.").replace("{name}", () => file.fileName))) return;
    const request = new AbortController();
    action.current = request;
    setBusy(true);
    setError("");
    try {
      const filePath = path + "/" + encodeURIComponent(file.fileId);
      const response = await fetch(filePath + (remove ? "" : "/download"), {
        method: remove ? "DELETE" : "GET",
        headers: { "x-department-id": departmentId, ...(remove ? { "x-csrf-token": csrfToken } : {}) },
        cache: "no-store", signal: request.signal,
      });
      if (!response.ok) throw new Error();
      if (remove) {
        if (!request.signal.aborted) setCopies(current => current && {
          ...current, files: current.files.filter(item => item.fileId !== file.fileId),
        });
        return;
      }
      const bytes = await response.blob();
      if (request.signal.aborted) return;
      const url = URL.createObjectURL(bytes);
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      if (!request.signal.aborted) setError(remove ? "Could not remove the local copy." : "Could not download the imported file.");
    } finally {
      if (action.current === request) {
        action.current = null;
        if (!request.signal.aborted) setBusy(false);
      }
    }
  }

  return <details className="worship-files churchtools-arrangement-files" onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (!expanded) { setCopies(undefined); setLoadFailed(false); setError(""); }
  }}>
    <summary>{t("Imported ChurchTools files")}</summary>
    {open && <div className="stack">
      {loadFailed ? <div>
        <p role="alert">{t("Could not load imported ChurchTools files.")}</p>
        <button type="button" className="button button-secondary" onClick={() => { setLoadFailed(false); setRevision(current => current + 1); }}>
          {t("Try again")}
        </button>
      </div> : !copies ? <p role="status">{t("Loading imported ChurchTools files…")}</p>
        : copies.files.length ? <ul>{copies.files.map(file => <li key={file.fileId}>
          <span>{file.fileName} · {file.fileSize.toLocaleString()} B</span>
          <button type="button" className="button button-quiet" disabled={busy}
            aria-label={translate("events.worshipDownloadFile") + " · " + file.fileName} onClick={() => void act(file)}>
            <Download size={14} />{translate("events.worshipDownloadFile")}
          </button>
          {csrfToken && copies.canRemove === true && <button type="button" className="button button-quiet" disabled={busy}
            aria-label={t("Remove local copy") + " · " + file.fileName} onClick={() => void act(file, true)}>
            <X size={14} />{t("Remove local copy")}
          </button>}
        </li>)}</ul> : <p>{t("This arrangement has no imported ChurchTools files.")}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
