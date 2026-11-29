import { useEffect, useState } from "react";
import { Download, Paperclip, Upload, X } from "lucide-react";
import { translate } from "./i18n";

type WorshipFile = { fileId: string; fileName: string; fileSize: number };
type FileList = { attached: WorshipFile[]; available?: WorshipFile[] };
const maxUploadBytes = 25 * 1024 * 1024;

export function WorshipFiles({ target, id, departmentId, csrfToken, canManage, canUpload }: {
  target: "songs" | "arrangements";
  id: string;
  departmentId: string;
  csrfToken: string;
  canManage: boolean;
  canUpload: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [fileId, setFileId] = useState("");
  const [localFile, setLocalFile] = useState<File>();
  const [files, setFiles] = useState<FileList>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const path = `/api/worship/${target}/${encodeURIComponent(id)}/files`;
  const available = files?.available?.filter(file => !files.attached.some(attached => attached.fileId === file.fileId)) ?? [];

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    const query = canManage ? "?" + new URLSearchParams({ available: "yes", search: search.trim() }) : "";
    const timeout = window.setTimeout(() => {
      void fetch(path + query, {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json() as FileList;
        if (!controller.signal.aborted) setFiles(result);
      }).catch(() => {
        if (!controller.signal.aborted) {
          setFiles(undefined);
          setError(translate("events.worshipFilesLoadFailed"));
        }
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    }, canManage && search ? 180 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timeout);
    };
  }, [canManage, departmentId, open, path, revision, search]);

  async function change(id: string, attach: boolean) {
    if (!canManage || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${path}/${encodeURIComponent(id)}`, {
        method: attach ? "PUT" : "DELETE",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken },
      });
      if (!response.ok) throw new Error();
      refreshFiles();
    } catch {
      setError(translate("events.worshipFilesUpdateFailed"));
    } finally { setBusy(false); }
  }

  function refreshFiles() {
    setFileId("");
    setLoading(true);
    setRevision(current => current + 1);
  }

  function selectLocalFile(file: File) {
    if (!canUpload || busy) return;
    if (!file.size || file.size > maxUploadBytes) {
      setLocalFile(undefined);
      setError(translate(file.size ? "events.worshipUploadTooLarge" : "events.worshipUploadEmpty"));
      return;
    }
    setError("");
    setLocalFile(file);
  }

  async function upload() {
    if (!canUpload || !localFile || busy || loading) return;
    setBusy(true);
    setError("");
    try {
      const filename = Array.from(localFile.name).slice(0, 255).join("");
      const response = await fetch(path + "?" + new URLSearchParams({ filename }), {
        method: "POST",
        headers: {
          "x-department-id": departmentId, "x-csrf-token": csrfToken,
          "content-type": "application/vnd.smart-church.resource",
          "x-resource-content-type": localFile.type || "application/octet-stream",
        },
        body: localFile,
      });
      if (response.status === 413) {
        setError(translate("events.worshipUploadTooLarge"));
        return;
      }
      if (!response.ok) throw new Error();
      setLocalFile(undefined);
      refreshFiles();
    } catch {
      setError(translate("events.worshipUploadFailed"));
    } finally { setBusy(false); }
  }

  async function download(file: WorshipFile) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`${path}/${encodeURIComponent(file.fileId)}/download`, {
        headers: { "x-department-id": departmentId }, cache: "no-store",
      });
      if (!response.ok) throw new Error();
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError(translate("events.worshipFilesDownloadFailed"));
    } finally { setBusy(false); }
  }

  return <details className="worship-files" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{translate(target === "songs" ? "events.worshipSongFiles" : "events.worshipArrangementFiles")}</summary>
    {open && <div className="stack">
      {error && <p role="alert">{error}</p>}
      {loading && !files && <p role="status">{translate("events.worshipFilesLoading")}</p>}
      {files?.attached.length ? <ul>{files.attached.map(file => <li key={file.fileId}>
        <span>{file.fileName}</span>
        <button type="button" className="button button-quiet" disabled={busy}
          aria-label={`${translate("events.worshipDownloadFile")} · ${file.fileName}`} onClick={() => void download(file)}>
          <Download size={14} />{translate("events.worshipDownloadFile")}
        </button>
        {canManage && <button type="button" className="button button-quiet" disabled={busy || loading}
          aria-label={`${translate("events.worshipDetachFile")} · ${file.fileName}`} onClick={() => void change(file.fileId, false)}>
          <X size={14} />{translate("events.worshipDetachFile")}
        </button>}
      </li>)}</ul> : files && <p>{translate("events.worshipNoAttachedFiles")}</p>}
      {canUpload && <div className="worship-file-upload" onDragOver={event => {
        if (event.dataTransfer.types.includes("Files")) {
          event.preventDefault();
          event.dataTransfer.dropEffect = busy ? "none" : "copy";
        }
      }} onDrop={event => {
        if (!event.dataTransfer.files.length) return;
        event.preventDefault();
        if (busy) return;
        if (event.dataTransfer.files.length > 1) {
          setError(translate("events.worshipUploadOneFile"));
          return;
        }
        selectLocalFile(event.dataTransfer.files[0]);
      }}>
        <label>{translate("events.worshipChooseLocalFile")}<input type="file" disabled={busy}
          onChange={event => {
            const file = event.currentTarget.files?.[0];
            if (file) selectLocalFile(file);
            event.currentTarget.value = "";
          }} /></label>
        <small>{translate("events.worshipUploadHelp")}</small>
        {localFile && <span role="status">{localFile.name}</span>}
        <button className="button button-secondary" type="button" disabled={!localFile || loading || busy} onClick={() => void upload()}>
          <Upload size={14} />{translate("events.worshipUploadAttach")}
        </button>
      </div>}
      {canManage && <>
        <label>{translate("events.worshipFindStoredFile")}<input type="search" value={search} maxLength={120} onChange={event => {
          setLoading(true); setSearch(event.currentTarget.value); setFileId("");
        }} /></label>
        <label>{translate("events.worshipChooseStoredFile")}<select value={fileId} onChange={event => setFileId(event.currentTarget.value)} disabled={busy || loading || !files}>
          <option value="">{translate("events.worshipChooseStoredFile")}</option>
          {available.map(file => <option key={file.fileId} value={file.fileId}>{file.fileName}</option>)}
        </select></label>
        <button type="button" className="button button-secondary" disabled={busy || loading || !available.some(file => file.fileId === fileId)}
          onClick={() => void change(fileId, true)}>
          <Paperclip size={14} />{translate("events.worshipAttachStoredFile")}
        </button>
      </>}
    </div>}
  </details>;
}
