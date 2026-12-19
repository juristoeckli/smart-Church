import { useEffect, useRef, useState } from "react";
import { Download, Headphones, Paperclip, Upload, X } from "lucide-react";
import { translate } from "./i18n";
import "./WorshipAudioTranspose.css";

type WorshipFile = { fileId: string; fileName: string; fileSize: number };
type FileList = { attached: WorshipFile[]; available?: WorshipFile[] };
const canPreviewAudio = (file: WorshipFile) => file.fileName.toLowerCase().endsWith(".mp3");
const maxUploadBytes = 25 * 1024 * 1024;
const transposeShifts = [-6, -5, -4, -3, -2, -1, 1, 2, 3, 4, 5, 6];
const canTransposeAudio = (file: WorshipFile) => canPreviewAudio(file) && Number.isInteger(file.fileSize)
  && file.fileSize >= 1 && file.fileSize <= maxUploadBytes;

function transposeError(status: number, code?: string) {
  if (code === "source_file_restricted") return translate("events.worshipTransposeRestricted");
  if (code === "source_busy" || code === "audio_processing_busy") return translate("events.worshipTransposeBusy");
  if (code === "audio_duration_limit") return translate("events.worshipTransposeTooLong");
  if (code === "audio_transpose_timeout") return translate("events.worshipTransposeTimeout");
  if (code === "audio_file_size") return translate("events.worshipTransposeTooLarge");
  if (status === 401 || status === 403) return translate("events.worshipTransposeDenied");
  if (status === 404 || status === 409) return translate("events.worshipTransposeSourceUnavailable");
  if (status === 413) return translate("events.worshipTransposeTooLarge");
  if (status === 415 || status === 422) return translate("events.worshipTransposeInvalidFile");
  if (status === 423 || status === 429 || status === 503) return translate("events.worshipTransposeUnavailable");
  return translate("events.worshipTransposeFailed");
}

export function AudioPreview({ downloadPath, departmentId, label }: { downloadPath: string; departmentId: string; label: string }) {
  const [source, setSource] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    let objectUrl: string | undefined;
    void (async () => {
      try {
        const response = await fetch(downloadPath, {
          headers: { "x-department-id": departmentId }, cache: "no-store", signal: request.signal,
        });
        if (!response.ok) throw new Error();
        const bytes = await response.blob();
        if (!request.signal.aborted) {
          objectUrl = URL.createObjectURL(bytes.slice(0, bytes.size, "audio/mpeg"));
          setSource(objectUrl);
        }
      } catch {
        if (!request.signal.aborted) setFailed(true);
      }
    })();
    return () => {
      request.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [downloadPath, departmentId]);

  if (failed) return <p role="alert">{translate("events.worshipAudioPreviewFailed")}</p>;
  return source
    ? <audio controls preload="metadata" src={source} aria-label={label} onError={() => setFailed(true)} />
    : <p role="status">{translate("events.worshipAudioPreviewLoading")}</p>;
}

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
  const [previewId, setPreviewId] = useState<string>();
  const [localFile, setLocalFile] = useState<File>();
  const [files, setFiles] = useState<FileList>();
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [transposeNotice, setTransposeNotice] = useState("");
  const [transposeId, setTransposeId] = useState("");
  const [shifts, setShifts] = useState<Record<string, number>>({});
  const listGeneration = useRef(0);
  const transposing = useRef(false);
  const path = `/api/worship/${target}/${encodeURIComponent(id)}/files`;
  const downloadPath = (id: string) => `${path}/${encodeURIComponent(id)}/download`;
  const canTranspose = target === "arrangements" && canManage && canUpload;
  const available = files?.available?.filter(file => !files.attached.some(attached => attached.fileId === file.fileId)) ?? [];

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const generation = listGeneration.current;
    const isCurrent = () => !controller.signal.aborted && generation === listGeneration.current;
    setLoading(true);
    setError("");
    const query = canManage ? "?" + new URLSearchParams({ available: "yes", search: search.trim() }) : "";
    const timeout = window.setTimeout(() => {
      void fetch(path + query, {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      }).then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json() as FileList;
        if (isCurrent()) {
          setFiles(result);
          setPreviewId(current => result.attached.some(file => file.fileId === current && canPreviewAudio(file)) ? current : undefined);
        }
      }).catch(() => {
        if (isCurrent()) {
          setFiles(undefined);
          setError(translate("events.worshipFilesLoadFailed"));
        }
      }).finally(() => {
        if (isCurrent()) setLoading(false);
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
      if (!attach) setPreviewId(current => current === id ? undefined : current);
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

  async function transpose(file: WorshipFile) {
    const semitones = shifts[file.fileId] ?? 1;
    if (!canTranspose || !canTransposeAudio(file) || !transposeShifts.includes(semitones) || busy || loading || transposing.current) return;
    transposing.current = true;
    setBusy(true);
    setTransposeId(file.fileId);
    setTransposeNotice("");
    setError("");
    try {
      const response = await fetch(path + "/" + encodeURIComponent(file.fileId) + "/transpose", {
        method: "POST",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ semitones }),
      });
      if (!response.ok) {
        const error = await response.json().catch(() => null) as { code?: string } | null;
        setError(transposeError(response.status, error?.code));
        return;
      }
      const copy = await response.json() as Partial<WorshipFile> | null;
      if (response.status !== 201 || typeof copy?.fileId !== "string" || !copy.fileId || copy.fileId === file.fileId
        || typeof copy.fileName !== "string" || !copy.fileName || typeof copy.fileSize !== "number") throw new Error();
      const attached: WorshipFile = { fileId: copy.fileId, fileName: copy.fileName, fileSize: copy.fileSize };
      // A list request started before this attachment was created must not replace the new copy.
      listGeneration.current += 1;
      setLoading(false);
      setFiles(current => {
        const list = current ?? { attached: [file] };
        return list.attached.some(item => item.fileId === attached.fileId) ? list : { ...list, attached: [...list.attached, attached] };
      });
      setTransposeNotice(translate("events.worshipTransposeCreated").replace("{file}", attached.fileName));
    } catch {
      setError(translate("events.worshipTransposeFailed"));
    } finally {
      transposing.current = false;
      setTransposeId("");
      setBusy(false);
    }
  }

  async function download(file: WorshipFile) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(downloadPath(file.fileId), {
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

  return <details className="worship-files" onToggle={event => {
    const expanded = event.currentTarget.open;
    setOpen(expanded);
    if (!expanded) setPreviewId(undefined);
  }}>
    <summary>{translate(target === "songs" ? "events.worshipSongFiles" : "events.worshipArrangementFiles")}</summary>
    {open && <div className="stack">
      {error && <p role="alert">{error}</p>}
      {transposeNotice && <p role="status">{transposeNotice}</p>}
      {canTranspose && files?.attached.some(canTransposeAudio) && <small>{translate("events.worshipTransposeHelp")}</small>}
      {loading && !files && <p role="status">{translate("events.worshipFilesLoading")}</p>}
      {files?.attached.length ? <ul>{files.attached.map(file => <li key={file.fileId}>
        <span>{file.fileName}</span>
        <button type="button" className="button button-quiet" disabled={busy}
          aria-label={`${translate("events.worshipDownloadFile")} · ${file.fileName}`} onClick={() => void download(file)}>
          <Download size={14} />{translate("events.worshipDownloadFile")}
        </button>
        {canPreviewAudio(file) && <button type="button" className="button button-quiet"
          aria-expanded={previewId === file.fileId}
          aria-label={`${translate(previewId === file.fileId ? "events.worshipCloseAudioPreview" : "events.worshipPreviewAudio")} · ${file.fileName}`}
          onClick={() => setPreviewId(current => current === file.fileId ? undefined : file.fileId)}>
          <Headphones size={14} />{translate(previewId === file.fileId ? "events.worshipCloseAudioPreview" : "events.worshipPreviewAudio")}
        </button>}
        {canManage && <button type="button" className="button button-quiet" disabled={busy || loading}
          aria-label={`${translate("events.worshipDetachFile")} · ${file.fileName}`} onClick={() => void change(file.fileId, false)}>
          <X size={14} />{translate("events.worshipDetachFile")}
        </button>}
        {canTranspose && canTransposeAudio(file) && <div className="worship-audio-transpose">
          <label>{translate("events.worshipTransposeSemitones")}<select
            aria-label={translate("events.worshipTransposeSemitones") + " · " + file.fileName}
            disabled={busy || loading} value={shifts[file.fileId] ?? 1}
            onChange={event => {
              const shift = Number(event.currentTarget.value);
              setShifts(current => ({ ...current, [file.fileId]: shift }));
            }}>
            {transposeShifts.map(shift => <option key={shift} value={shift}>{shift > 0 ? "+" + shift : String(shift)}</option>)}
          </select></label>
          <button className="button button-quiet" type="button" disabled={busy || loading}
            aria-label={translate("events.worshipTranspose") + " · " + file.fileName} onClick={() => void transpose(file)}>
            {translate(transposeId === file.fileId ? "events.worshipTransposing" : "events.worshipTranspose")}
          </button>
        </div>}
        {previewId === file.fileId && <AudioPreview key={file.fileId} downloadPath={downloadPath(file.fileId)}
          departmentId={departmentId} label={`${translate("events.worshipPreviewAudio")} · ${file.fileName}`} />}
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
        <label>{translate("events.worshipFindStoredFile")}<input type="search" value={search} maxLength={120} disabled={busy} onChange={event => {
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
