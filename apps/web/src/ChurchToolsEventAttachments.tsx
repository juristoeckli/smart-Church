import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Paperclip, Trash2 } from "lucide-react";

type Attachment = { id: string; name: string; bytes: number | null; link?: string };
type AttachmentList = { attachments: Attachment[]; unavailableCount: number };
type SavedAttachment = { id: string; name: string; bytes: number | null; shareWithStaff: boolean };
type SavedAttachmentList = { attachments: SavedAttachment[] };

const unavailable = "ChurchTools attachments are unavailable at this location.";
const loadFailed = "Could not load ChurchTools attachments.";
const loadSavedFailed = "Could not load saved ChurchTools attachments.";
const syncAgain = "The linked event changed in ChurchTools. Sync it again before opening attachments.";
const fileUnavailable = "This ChurchTools attachment is no longer available.";
const downloadFailed = "Could not download this ChurchTools attachment.";
const saveFailed = "Could not save this ChurchTools attachment.";
const sharingFailed = "Could not update attachment sharing.";
const removeFailed = "Could not remove this saved attachment.";

function httpsLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

function downloadName(response: Response, fallback: string) {
  const encoded = response.headers.get("Content-Disposition")?.match(/(?:^|;\s*)filename\*=UTF-8''([^;]+)/i)?.[1];
  if (!encoded) return fallback;
  try { return decodeURIComponent(encoded); } catch { return fallback; }
}

function fileSize(bytes: number) {
  const [unit, divisor] = bytes >= 1_000_000 ? ["megabyte", 1_000_000] as const
    : bytes >= 1_000 ? ["kilobyte", 1_000] as const : ["byte", 1] as const;
  return new Intl.NumberFormat(document.documentElement.lang || undefined, {
    style: "unit", unit, maximumFractionDigits: 1,
  }).format(bytes / divisor);
}

function useAttachmentList<T>(path: string, departmentId: string, enabled: boolean, failure: string) {
  const [state, setState] = useState<{ data?: T; error?: string }>({});
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    setState({});
    if (!enabled) return;
    const controller = new AbortController();
    void fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 403 || response.status === 404) throw new Error(unavailable);
        if (response.status === 409) throw new Error(syncAgain);
        if (!response.ok) throw new Error(failure);
        const result = await response.json() as T;
        if (!controller.signal.aborted) setState({ data: result });
      }).catch((cause) => {
        if (!controller.signal.aborted) {
          const reason = cause instanceof Error ? cause.message : "";
          setState({ error: reason === unavailable || reason === syncAgain ? reason : failure });
        }
      });
    return () => controller.abort();
  }, [departmentId, enabled, failure, path, revision]);

  return { ...state, reload: () => setRevision((value) => value + 1) };
}

export function ChurchToolsEventAttachments({
  departmentId, eventId, csrfToken, canView, canViewSaved, initiallyOpen = false, t,
}: {
  departmentId: string;
  eventId: string;
  csrfToken: string;
  canView: boolean;
  canViewSaved: boolean;
  initiallyOpen?: boolean;
  t: (message: string) => string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const activeRequest = useRef<AbortController | null>(null);
  const path = "/api/modules/sync/churchtools/events/" + encodeURIComponent(eventId) + "/attachments";
  const savedPath = path + "/saved";
  const live = useAttachmentList<AttachmentList>(path, departmentId, open && canView, loadFailed);
  const saved = useAttachmentList<SavedAttachmentList>(savedPath, departmentId, open && (canView || canViewSaved), loadSavedFailed);

  useEffect(() => () => activeRequest.current?.abort(), [canView, canViewSaved, departmentId, path]);

  async function runAction(id: string, failure: string, action: (signal: AbortSignal) => Promise<void>) {
    if (activeRequest.current) return;
    const controller = new AbortController();
    activeRequest.current = controller;
    setBusyId(id);
    setError("");
    setNotice("");
    try {
      await action(controller.signal);
    } catch (cause) {
      if (!controller.signal.aborted) {
        const reason = cause instanceof Error ? cause.message : "";
        setError(reason === fileUnavailable || reason === syncAgain ? reason : failure);
      }
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        setBusyId(null);
      }
    }
  }

  function download(file: Attachment | SavedAttachment, source: "live" | "saved") {
    const liveSource = source === "live";
    return runAction(source + ":" + file.id, downloadFailed, async (signal) => {
      const response = await fetch((liveSource ? path : savedPath) + "/" + encodeURIComponent(file.id) + "/download", {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal,
      });
      if (signal.aborted) return;
      if (response.status === 403) {
        if (liveSource) live.reload(); else saved.reload();
        throw new Error(fileUnavailable);
      }
      if (response.status === 404) throw new Error(fileUnavailable);
      if (response.status === 409) throw new Error(syncAgain);
      if (!response.ok) throw new Error(downloadFailed);
      const content = await response.blob();
      if (signal.aborted) return;
      const objectUrl = URL.createObjectURL(content);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = downloadName(response, file.name);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    });
  }

  function savePrivateCopy(file: Attachment) {
    return writeCopy("save:" + file.id, path + "/" + encodeURIComponent(file.id) + "/save", "POST", saveFailed, "Event copy saved.", { shareWithStaff: false });
  }

  function changeSharing(file: SavedAttachment, shareWithStaff: boolean) {
    if (shareWithStaff && !window.confirm(t("Share this file with volunteers currently assigned to this event?"))) return;
    return writeCopy("share:" + file.id, savedPath + "/" + encodeURIComponent(file.id), "PATCH", sharingFailed,
      shareWithStaff ? "File shared with assigned volunteers." : "File is now private.", { shareWithStaff });
  }

  function removeCopy(file: SavedAttachment) {
    if (!canView || !window.confirm(t("Remove the Smart-Church copy of {name}? Volunteers will lose access to this copy.")
      .replace("{name}", file.name))) return;
    return writeCopy("remove:" + file.id, savedPath + "/" + encodeURIComponent(file.id), "DELETE", removeFailed, "Saved event copy removed.");
  }

  function writeCopy(id: string, url: string, method: "POST" | "PATCH" | "DELETE", failure: string, success: string, body?: { shareWithStaff: boolean }) {
    if (!canView) return;
    return runAction(id, failure, async (signal) => {
      const response = await fetch(url, {
        method, signal, cache: "no-store",
        headers: {
          "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(body ? { "content-type": "application/json" } : {}),
        },
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      if (signal.aborted) return;
      if (!response.ok) throw new Error(failure);
      setNotice(success);
      saved.reload();
    });
  }

  function fileLabel(file: Attachment | SavedAttachment) {
    return <span>{file.name}{file.bytes !== null ? " · " + fileSize(file.bytes) : ""}</span>;
  }

  function downloadButton(file: Attachment | SavedAttachment, source: "live" | "saved") {
    return <button className="button button-quiet" type="button" disabled={busyId !== null}
      aria-label={t("Download {name}").replace("{name}", file.name)}
      onClick={() => void download(file, source)}>
      <Download size={14} /> {t(busyId === source + ":" + file.id ? "Downloading…" : "Download")}
    </button>;
  }

  function listError(message: string, reload: () => void) {
    return <div><p role="alert">{t(message)}</p>
      {(message === loadFailed || message === loadSavedFailed) && <button className="button button-secondary" type="button"
        onClick={reload}>{t("Try again")}</button>}</div>;
  }

  const visibleSavedFiles = (saved.data?.attachments ?? []).filter((attachment) => canView || attachment.shareWithStaff);

  return <section className="event-details-summary">
    <button className="button button-secondary" type="button" aria-expanded={open} disabled={busyId !== null}
      onClick={() => { setError(""); setNotice(""); setOpen(!open); }}>
      <Paperclip size={15} /> {t("ChurchTools attachments")}
    </button>
    {open && <div className="stack">
      {(canView || canViewSaved) && <section>
        <h3>{t("Saved event copies")}</h3>
        {canView && <p>{t("Saved copies are private until you share them with volunteers currently assigned to this event.")}</p>}
        {saved.error ? listError(saved.error, saved.reload) : !saved.data ? <p role="status">{t("Loading saved copies…")}</p>
          : visibleSavedFiles.length ? <ul>{visibleSavedFiles.map((file) => <li key={file.id}>
            {fileLabel(file)}{" "}{downloadButton(file, "saved")}
            {canView && <>
              <label><input type="checkbox" checked={file.shareWithStaff} disabled={busyId !== null}
                aria-label={t("Share {name} with assigned volunteers").replace("{name}", file.name)}
                onChange={(event) => void changeSharing(file, event.target.checked)} /> {t("Share with assigned volunteers")}</label>
              <button className="button button-danger" type="button" disabled={busyId !== null}
                aria-label={t("Remove saved copy of {name}").replace("{name}", file.name)}
                onClick={() => void removeCopy(file)}>
                <Trash2 size={14} /> {t(busyId === "remove:" + file.id ? "Removing…" : "Remove saved copy")}
              </button>
            </>}
          </li>)}</ul> : <p>{t("No saved ChurchTools attachments.")}</p>}
      </section>}
      {canView && <section>
        <h3>{t("Source files and links")}</h3>
        {live.error ? listError(live.error, live.reload) : !live.data ? <p role="status">{t("Loading ChurchTools attachments…")}</p>
          : <>
            {live.data.attachments.length > 0
              ? <ul>{live.data.attachments.map((file) => {
                const link = file.link === undefined ? undefined : httpsLink(file.link);
                return <li key={file.id}>
                  {fileLabel(file)}{" "}
                  {file.link !== undefined ? link ? <a className="button button-quiet" href={link} target="_blank" rel="noreferrer noopener"
                    aria-label={t("Open {name} in a new tab").replace("{name}", file.name)}>
                    <ExternalLink size={14} /> {t("Open link")}
                  </a> : <small>{t("Link unavailable")}</small> : <>
                    {downloadButton(file, "live")}
                    <button className="button button-quiet" type="button" disabled={busyId !== null}
                      aria-label={t("Save a copy of {name}").replace("{name}", file.name)}
                      onClick={() => void savePrivateCopy(file)}>
                      {t(busyId === "save:" + file.id ? "Saving…" : "Save event copy")}
                    </button>
                  </>}
                </li>;
              })}</ul>
              : <p>{t("No accessible ChurchTools attachments.")}</p>}
            {live.data.unavailableCount > 0 && <p role="status">{t(live.data.unavailableCount === 1
              ? "One attachment could not be shown."
              : "{count} attachments could not be shown.").replace("{count}", String(live.data.unavailableCount))}</p>}
          </>}
      </section>}
      {notice && <p role="status">{t(notice)}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </section>;
}
