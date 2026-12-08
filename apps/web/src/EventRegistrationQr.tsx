import { useEffect, useState } from "react";
import { Download, QrCode } from "lucide-react";
import { translate } from "./i18n";

export function EventRegistrationQr({ departmentId, eventId }: { departmentId: string; eventId: string }) {
  const [open, setOpen] = useState(false);
  const [imageUrl, setImageUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    let url: string | undefined;
    setImageUrl("");
    setFailed(false);
    void fetch("/api/events/" + encodeURIComponent(eventId) + "/registration-qr", {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async response => {
      if (!response.ok || !response.headers.get("Content-Type")?.startsWith("image/png")) throw new Error();
      const image = await response.blob();
      if (controller.signal.aborted) return;
      if (!image.size) throw new Error();
      url = URL.createObjectURL(image);
      setImageUrl(url);
    }).catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [attempt, departmentId, eventId, open]);

  return <details className="event-details-section event-registration-qr"
    onToggle={event => setOpen(event.currentTarget.open)}>
    <summary><QrCode size={16} aria-hidden="true" />{translate("events.registrationQrTitle")}</summary>
    {open && (failed ? <>
      <p role="alert">{translate("events.registrationQrError")}</p>
      <button type="button" className="button button-secondary" onClick={() => setAttempt(value => value + 1)}>
        {translate("events.tryAgain")}
      </button>
    </> : imageUrl ? <>
      <img src={imageUrl} width={192} height={192} alt={translate("events.registrationQrAlt")} />
      <a className="button button-secondary" href={imageUrl} download="event-registration-qr.png">
        <Download size={15} aria-hidden="true" />{translate("events.registrationQrDownload")}
      </a>
    </> : <p role="status">{translate("events.registrationQrLoading")}</p>)}
  </details>;
}
