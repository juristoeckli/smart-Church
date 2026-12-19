import { useEffect, useRef, useState } from "react";
import { getActiveLanguage } from "./i18n";
import { Download, Paperclip, Plus, X } from "lucide-react";

type EventFile = { id: string; title: string; fileName: string };
type FileLists = { attached: EventFile[]; hasMore?: boolean; available?: EventFile[] };
type SameDayReview = { reviewHash: string; events: { id: string; title: string; startTime: string; allDay: boolean }[] };

export function ServiceEventFilesPanel({ departmentId, csrfToken, eventId, canManage, initiallyOpen = false, savedDate }: { savedDate?: string; departmentId: string; csrfToken: string; eventId: string; canManage: boolean; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [page, setPage] = useState(1);
  const [previous, next, pageLabel] = {
    en: ["Previous files", "Next files", "Page"], de: ["Vorherige Dateien", "Weitere Dateien", "Seite"],
    fr: ["Fichiers précédents", "Fichiers suivants", "Page"], it: ["File precedenti", "File successivi", "Pagina"],
  }[getActiveLanguage()];
  const [search, setSearch] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<FileLists | null>(null);
  const [busyId, setBusyId] = useState("");
  const [review, setReview] = useState<{ file: EventFile; batch: SameDayReview } | null>(null);
  const [feedback, setFeedback] = useState("");
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const availableFiles = canManage ? data?.available ?? [] : [];
  const path = `/api/events/${eventId}/files`;

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setData(null);
    setError("");
    const debounce = window.setTimeout(() => {
      void (async () => {
        try {
          const query = canManage ? "?" + new URLSearchParams({ search: search.trim(), page: String(page) }) : "";
          const response = await fetch(path + query, {
            headers: { "x-department-id": departmentId }, signal: controller.signal,
          });
          const result = await response.json() as FileLists & { error?: string };
          if (!response.ok) throw new Error(result.error ?? "Could not load event attachments.");
          if (controller.signal.aborted) return;
          if (canManage && page > 1 && !result.available?.length) setPage(page - 1);
          else setData(result);
        } catch (cause) {
          if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load event attachments.");
        }
      })();
    }, canManage && search ? 200 : 0);
    return () => { window.clearTimeout(debounce); controller.abort(); };
  }, [canManage, departmentId, open, page, path, refresh, search]);

  useEffect(() => { reviewHeading.current?.focus(); }, [review]);

  async function change(file: EventFile, attach: boolean, batch?: SameDayReview) {
    if (!canManage) return;
    setBusyId(file.id);
    setError("");
    setFeedback("");
    try {
      const headers = { "x-department-id": departmentId, "x-csrf-token": csrfToken };
      const response = await fetch(`${path}/${file.id}${batch ? "/same-day" : ""}`, batch ? {
        method: "POST", headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ reviewHash: batch.reviewHash }),
      } : { method: attach ? "PUT" : "DELETE", headers });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({})) as { error?: string };
        if (response.status === 409) setReview(null);
        throw new Error(detail.error ?? "Could not update the event attachment.");
      }
      setReview(null);
      if (batch) setFeedback(`File attached to ${batch.events.length} events.`);
      setRefresh((version) => version + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update the event attachment."); }
    finally { setBusyId(""); }
  }

  async function reviewSameDay(file: EventFile) {
    setBusyId(file.id);
    setError("");
    setFeedback("");
    try {
      const response = await fetch(`${path}/same-day-events`, { headers: { "x-department-id": departmentId } });
      const batch = await response.json() as SameDayReview & { error?: string };
      if (!response.ok) throw new Error(batch.error ?? "Could not load matching events.");
      if (batch.events.length < 2) setFeedback("There are no other active events of this type on the same day.");
      else setReview({ file, batch });
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load matching events."); }
    finally { setBusyId(""); }
  }

  function sameDayControls(file: EventFile) {
    return <>
      <button className="button button-quiet" type="button" disabled={Boolean(busyId) || Boolean(review)}
        onClick={() => void reviewSameDay(file)}>Attach to same-day events</button>
      {review?.file.id === file.id && <section aria-label="Review same-day attachments" className="event-details-summary">
        <h3 ref={reviewHeading} tabIndex={-1}>Attach {review.file.title} to {review.batch.events.length} events</h3>
        <ul>{review.batch.events.map((event) => <li key={event.id}>
          {event.allDay ? "All day" : event.startTime} · {event.title}
        </li>)}</ul>
        <button className="button button-primary" type="button" disabled={Boolean(busyId)}
          onClick={() => void change(review.file, true, review.batch)}>Attach to these events</button>
        <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => setReview(null)}>Cancel</button>
      </section>}
    </>;
  }

  async function download(file: EventFile) {
    setBusyId(file.id);
    setError("");
    try {
      const response = await fetch(`${path}/${file.id}/download`, { headers: { "x-department-id": departmentId } });
      if (!response.ok) throw new Error("This file is no longer available.");
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.href = url;
      link.download = file.fileName;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1_000);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not download the file."); }
    finally { setBusyId(""); }
  }

  return <section className="event-details-summary">
    <button className="button button-secondary" type="button" aria-expanded={open} disabled={Boolean(busyId)}
      onClick={() => { setReview(null); setFeedback(""); setOpen((value) => !value); }}>
      <Paperclip size={15} /> Event attachments
    </button>
    {open && <div className="stack">
      {savedDate && canManage && <p role="note">{{
        en: "File changes take effect immediately, even if you cancel editing. Same-day actions use the saved date.",
        de: "Dateiänderungen gelten sofort, auch wenn du die Bearbeitung abbrichst. Aktionen für denselben Tag verwenden das gespeicherte Datum.",
        fr: "Les modifications des fichiers sont immédiates, même si vous annulez la saisie. Les actions du même jour utilisent la date enregistrée.",
        it: "Le modifiche ai file sono immediate anche se annulli la modifica. Le azioni per lo stesso giorno usano la data salvata.",
      }[getActiveLanguage()]} <strong data-no-translate>{savedDate}</strong></p>}
      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <h3>Attached files</h3>
      {!data && !error && <p role="status">Loading files…</p>}
      {data && (data.attached.length ? <ul>{data.attached.map((file) => <li key={file.id}>
        <span>{file.title} · {file.fileName}</span>
        <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => void download(file)}>
          <Download size={14} /> Download
        </button>
        {canManage && <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => void change(file, false)}>
          <X size={14} /> Detach
        </button>}
        {canManage && sameDayControls(file)}
      </li>)}</ul> : <p>No accessible files are attached.</p>)}
      {canManage && <><label>Find a stored file<input type="search" maxLength={120} value={search} disabled={Boolean(busyId)} onChange={(event) => { setPage(1); setReview(null); setSearch(event.target.value); }}
        placeholder="Search by title or filename" /></label>
      {availableFiles.length ? <ul>{availableFiles.map((file) => <li key={file.id}>
        <span>{file.title} · {file.fileName}</span>
        <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => void change(file, true)}>
          <Plus size={14} /> Attach
        </button>
        {sameDayControls(file)}
      </li>)}</ul> : data && <p>No available files match.</p>}
      {data && (page > 1 || data.hasMore) && <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={Boolean(busyId) || page === 1}
          onClick={() => { setReview(null); setPage(page - 1); }}>{previous}</button>
        <span role="status">{pageLabel} {page}</span>
        <button type="button" className="button button-secondary" disabled={Boolean(busyId) || !data.hasMore}
          onClick={() => { setReview(null); setPage(page + 1); }}>{next}</button>
      </div>}</>}
    </div>}
  </section>;
}
