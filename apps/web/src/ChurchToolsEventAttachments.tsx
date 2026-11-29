import { useEffect, useRef, useState } from "react";
import { Download, ExternalLink, Paperclip } from "lucide-react";

type Attachment = { id: string; name: string; bytes: number | null; link?: string };
type AttachmentList = { attachments: Attachment[]; unavailableCount: number };

const unavailable = "ChurchTools attachments are unavailable at this location.";
const loadFailed = "Could not load ChurchTools attachments.";
const syncAgain = "The linked event changed in ChurchTools. Sync it again before opening attachments.";
const fileUnavailable = "This ChurchTools attachment is no longer available.";
const downloadFailed = "Could not download this ChurchTools attachment.";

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

export function ChurchToolsEventAttachments({ departmentId, eventId, canView, initiallyOpen = false, t }: {
  departmentId: string;
  eventId: string;
  canView: boolean;
  initiallyOpen?: boolean;
  t: (message: string) => string;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [data, setData] = useState<AttachmentList | null>(null);
  const [loadError, setLoadError] = useState("");
  const [downloadError, setDownloadError] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const activeDownload = useRef<AbortController | null>(null);
  const path = "/api/modules/sync/churchtools/events/" + encodeURIComponent(eventId) + "/attachments";

  useEffect(() => {
    if (!open || !canView) return;
    const controller = new AbortController();
    setData(null);
    setLoadError("");
    setDownloadError("");
    void fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (response.status === 403 || response.status === 404) throw new Error(unavailable);
        if (response.status === 409) throw new Error(syncAgain);
        if (!response.ok) throw new Error(loadFailed);
        const result = await response.json() as AttachmentList;
        if (!controller.signal.aborted) setData(result);
      }).catch((cause) => {
        if (!controller.signal.aborted) {
          const reason = cause instanceof Error ? cause.message : "";
          setLoadError(reason === unavailable || reason === syncAgain ? reason : loadFailed);
        }
      });
    return () => controller.abort();
  }, [canView, departmentId, open, path, retry]);

  useEffect(() => () => activeDownload.current?.abort(), [canView, departmentId, path]);

  async function download(file: Attachment) {
    if (!canView || activeDownload.current) return;
    const controller = new AbortController();
    activeDownload.current = controller;
    setBusyId(file.id);
    setDownloadError("");
    try {
      const response = await fetch(path + "/" + encodeURIComponent(file.id) + "/download", {
        headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 403) setLoadError(unavailable);
        else setDownloadError(response.status === 404 ? fileUnavailable : response.status === 409 ? syncAgain : downloadFailed);
        return;
      }
      const content = await response.blob();
      if (controller.signal.aborted) return;
      const objectUrl = URL.createObjectURL(content);
      const anchor = document.createElement("a");
      anchor.href = objectUrl;
      anchor.download = downloadName(response, file.name);
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1_000);
    } catch {
      if (!controller.signal.aborted) setDownloadError(downloadFailed);
    } finally {
      if (activeDownload.current === controller) {
        activeDownload.current = null;
        setBusyId(null);
      }
    }
  }

  return <section className="event-details-summary">
    <button className="button button-secondary" type="button" aria-expanded={open} disabled={busyId !== null}
      onClick={() => { if (open) setData(null); setOpen(!open); }}>
      <Paperclip size={15} /> {t("ChurchTools attachments")}
    </button>
    {open && <div className="stack">
      {!canView ? <p role="status">{t("ChurchTools attachments require a location administrator and an active ChurchTools Sync module.")}</p>
        : loadError ? <div><p role="alert">{t(loadError)}</p>
          {loadError === loadFailed && <button className="button button-secondary" type="button"
            onClick={() => setRetry((value) => value + 1)}>{t("Retry")}</button>}</div>
        : !data ? <p role="status">{t("Loading ChurchTools attachments…")}</p>
        : <>
          {data.attachments.length > 0
            ? <ul>{data.attachments.map((attachment) => {
              const link = attachment.link === undefined ? undefined : httpsLink(attachment.link);
              return <li key={attachment.id}>
                <span>{attachment.name}{attachment.bytes !== null ? " · " + fileSize(attachment.bytes) : ""}</span>{" "}
                {attachment.link !== undefined
                  ? link ? <a className="button button-quiet" href={link} target="_blank" rel="noreferrer noopener"
                    aria-label={t("Open {name} in a new tab").replace("{name}", attachment.name)}>
                    <ExternalLink size={14} /> {t("Open link")}
                  </a> : <small>{t("Link unavailable")}</small>
                  : <button className="button button-quiet" type="button" disabled={busyId !== null}
                    aria-label={t("Download {name}").replace("{name}", attachment.name)}
                    onClick={() => void download(attachment)}>
                    <Download size={14} /> {t(busyId === attachment.id ? "Downloading…" : "Download")}
                  </button>}
              </li>;
            })}</ul>
            : <p>{t("No accessible ChurchTools attachments.")}</p>}
          {data.unavailableCount > 0 && <p role="status">{t(data.unavailableCount === 1
            ? "One attachment could not be shown."
            : "{count} attachments could not be shown.").replace("{count}", String(data.unavailableCount))}</p>}
        </>}
      {canView && downloadError && <p role="alert">{t(downloadError)}</p>}
    </div>}
  </section>;
}
