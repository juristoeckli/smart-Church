import { useEffect, useRef, useState } from "react";
import { storedZip } from "./stored-zip";
import { getActiveLanguage } from "./i18n";
import { Download, Paperclip, Plus, X } from "lucide-react";

type EventFile = { id: string; title: string; fileName: string };
type FileLists = { attached: EventFile[]; hasMore?: boolean; available?: EventFile[] };
type SameDayReview = { reviewHash: string; events: { id: string; title: string; startTime: string; allDay: boolean; alreadyAttached?: boolean }[] };

export function ServiceEventFilesPanel({ departmentId, csrfToken, eventId, canManage, initiallyOpen = false, savedDate }: { savedDate?: string; departmentId: string; csrfToken: string; eventId: string; canManage: boolean; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(initiallyOpen);
  const [page, setPage] = useState(1);
  const [previous, next, pageLabel] = {
    en: ["Previous files", "Next files", "Page"], de: ["Vorherige Dateien", "Weitere Dateien", "Seite"],
    fr: ["Fichiers précédents", "Fichiers suivants", "Page"], it: ["File precedenti", "File successivi", "Pagina"],
  }[getActiveLanguage()];
  const [search, setSearch] = useState("");
  const [attachedSearch, setAttachedSearch] = useState("");
  const [findAttached, noMatch, retry] = {
    en: ["Search attached files", "No attached files match.", "Retry"],
    de: ["Anhänge durchsuchen", "Keine passenden Anhänge.", "Erneut versuchen"],
    fr: ["Rechercher une pièce jointe", "Aucune pièce jointe correspondante.", "Réessayer"],
    it: ["Cerca negli allegati", "Nessun allegato corrispondente.", "Riprova"],
  }[getActiveLanguage()];
  const [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<FileLists | null>(null);
  const [busyId, setBusyId] = useState("");
  const [review, setReview] = useState<{ file: EventFile; batch: SameDayReview } | null>(null);
  const [feedback, setFeedback] = useState("");
  const [alreadyAttached, newlyAdded] = {
    en: ["Already attached", "New attachments"],
    de: ["Bereits angehängt", "Neue Anhänge"],
    fr: ["Déjà joint", "Nouvelles pièces jointes"],
    it: ["Già allegato", "Nuovi allegati"],
  }[getActiveLanguage()];
  const [targets, setTargets] = useState<string[]>([]);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const [error, setError] = useState("");
  const availableFiles = canManage ? data?.available ?? [] : [];
  const terms = attachedSearch.trim().normalize("NFC").toLowerCase().split(/\s+/u).filter(Boolean);
  const attached = data?.attached.filter(file => {
    const text = (file.title + " " + file.fileName).normalize("NFC").toLowerCase();
    return terms.every(term => text.includes(term));
  }) ?? [];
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
          const validList = (list: unknown) => Array.isArray(list) && list.every(file =>
            file && typeof file.id === "string" && file.id && typeof file.title === "string" && typeof file.fileName === "string");
          if (!validList(result?.attached) || (canManage && !validList(result.available)))
            throw new Error("Could not load event attachments.");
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
      const response = await fetch(`${path}/${file.id}${batch ? "/same-day/selected" : ""}`, batch ? {
        method: "POST", headers: { ...headers, "content-type": "application/json" },
        body: JSON.stringify({ reviewHash: batch.reviewHash, eventIds: targets }),
      } : { method: attach ? "PUT" : "DELETE", headers });
      if (!response.ok) {
        const detail = await response.json().catch(() => ({})) as { error?: string };
        if (response.status === 409) setReview(null);
        throw new Error(detail.error ?? "Could not update the event attachment.");
      }
      setReview(null);
      if (batch) {
        const result = await response.json() as { addedCount?: number };
        if (typeof result.addedCount === "number") {
          const skipped = targets.length - result.addedCount;
          setFeedback(`${newlyAdded}: ${result.addedCount}` + (skipped ? ` · ${alreadyAttached}: ${skipped}` : ""));
        } else setFeedback("Attachment review saved.");
      }
      setRefresh((version) => version + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update the event attachment."); }
    finally { setBusyId(""); }
  }

  async function reviewSameDay(file: EventFile) {
    setBusyId(file.id);
    setError("");
    setFeedback("");
    try {
      const response = await fetch(`${path}/same-day-events?fileId=${encodeURIComponent(file.id)}`, { headers: { "x-department-id": departmentId } });
      const batch = await response.json() as SameDayReview & { error?: string };
      if (!response.ok) throw new Error(batch.error ?? "Could not load matching events.");
      if (batch.events.length < 2) setFeedback("There are no other active events of this type on the same day.");
      else if (batch.events.every(event => event.alreadyAttached)) setFeedback(`${alreadyAttached}: ${batch.events.length}`);
      else {
        setTargets(batch.events.filter(event => !event.alreadyAttached).map(event => event.id));
        setReview({ file, batch });
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load matching events."); }
    finally { setBusyId(""); }
  }

  function sameDayControls(file: EventFile) {
    return <>
      <button className="button button-quiet" type="button" disabled={Boolean(busyId) || Boolean(review)}
        onClick={() => void reviewSameDay(file)}>Attach to same-day events</button>
      {review?.file.id === file.id && <section aria-label="Review same-day attachments" className="event-details-summary">
        <h3 ref={reviewHeading} tabIndex={-1}>{review.file.title} · {newlyAdded}: {targets.length} / {review.batch.events.filter(event => !event.alreadyAttached).length}</h3>
        <ul>{review.batch.events.map((event) => <li key={event.id}>
          <label><input type="checkbox" disabled={Boolean(busyId) || event.alreadyAttached} checked={targets.includes(event.id)}
            onChange={e => {
              const checked = e.currentTarget.checked;
              setTargets(ids => checked ? [...ids, event.id] : ids.filter(id => id !== event.id));
            }} />
            {event.allDay ? "All day" : event.startTime} · {event.title}{event.alreadyAttached && " · " + alreadyAttached}
          </label>
        </li>)}</ul>
        <button className="button button-primary" type="button" disabled={Boolean(busyId) || !targets.length}
          onClick={() => void change(review.file, true, review.batch)}>Attach to these events</button>
        <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => setReview(null)}>Cancel</button>
      </section>}
    </>;
  }

  const archive = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState(0);
  const [zipLabel, cancelZip, zipFailed, zipLimit] = {
    en: ["Download matching files", "Cancel", "Could not download every file. No ZIP was created.", "ZIP limit is 64 MiB. Narrow the search or download individually."],
    de: ["Passende Dateien herunterladen", "Abbrechen", "Nicht alle Dateien konnten geladen werden. Keine ZIP erstellt.", "ZIP-Limit 64 MiB. Suche einschränken oder einzeln herunterladen."],
    fr: ["Télécharger les fichiers affichés", "Annuler", "Téléchargement incomplet. Aucune archive créée.", "Limite ZIP de 64 Mio. Affinez la recherche ou téléchargez séparément."],
    it: ["Scarica i file visualizzati", "Annulla", "Download incompleto. Nessun archivio creato.", "Limite ZIP di 64 MiB. Restringi la ricerca o scarica separatamente."],
  }[getActiveLanguage()];
  useEffect(() => () => { archive.current?.abort(); }, [departmentId, path, canManage]);
  async function downloadArchive() {
    if (busyId || !attached.length || archive.current) return;
    const controller = new AbortController();
    archive.current = controller;
    setBusyId("zip");
    setProgress(0);
    setError("");
    const entries = new Map<string, Uint8Array<ArrayBuffer>>();
    let remaining = 64 * 1024 * 1024;
    let tooLarge = false;
    try {
      for (const [index, file] of attached.entries()) {
        controller.signal.throwIfAborted();
        const response = await fetch(`${path}/${encodeURIComponent(file.id)}/download`, {
          headers: { "x-department-id": departmentId }, signal: controller.signal, redirect: "error",
        });
        if (!response.ok || !response.body) throw Error();
        const reader = response.body.getReader();
        const chunks: Uint8Array<ArrayBuffer>[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          remaining -= value.byteLength;
          if (remaining < 0) {
            tooLarge = true;
            await reader.cancel();
            throw Error();
          }
          chunks.push(value);
        }
        const name = file.fileName.replace(/[\\/:*?"<>|\x00-\x1f\u202a-\u202e]/gu, "_").replace(/[. ]+$/u, "") || "file";
        entries.set(String(index + 1).padStart(3, "0") + "-" + name, new Uint8Array(await new Blob(chunks).arrayBuffer()));
        setProgress(index + 1);
      }
      controller.signal.throwIfAborted();
      const link = document.createElement("a");
      link.href = URL.createObjectURL(storedZip(entries));
      link.download = "event-files-" + (savedDate ?? eventId) + ".zip";
      try { link.click(); } finally { window.setTimeout(() => URL.revokeObjectURL(link.href), 1000); }
    } catch {
      if (!controller.signal.aborted) setError(tooLarge ? zipLimit : zipFailed);
    } finally {
      archive.current = null;
      setBusyId("");
    }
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
      {error && <p role="alert">{error} {!data && <button type="button" className="button button-secondary"
        onClick={() => setRefresh(version => version + 1)}>{retry}</button>}</p>}
      {feedback && <p role="status">{feedback}</p>}
      <h3>Attached files</h3>
      {!data && !error && <p role="status">Loading files…</p>}
      {data && (data.attached.length > 1 || attachedSearch) && <label>{findAttached} ({attached.length} / {data.attached.length})
        <input type="search" className="event-attached-search" value={attachedSearch} disabled={Boolean(busyId)}
          onChange={event => { setReview(null); setAttachedSearch(event.currentTarget.value); }} />
      </label>}
      {data && data.attached.length > 1 && attached.length > 0 && <div className="actions">
        <button type="button" className="button button-secondary event-attachments-zip" disabled={Boolean(busyId)}
          onClick={() => void downloadArchive()}><Download size={14} /> {zipLabel} · ZIP ({attached.length})</button>
        {archive.current && <><span role="status">{progress} / {attached.length}</span>
          <button type="button" className="button button-quiet" onClick={() => archive.current?.abort()}>{cancelZip}</button></>}
      </div>}
      {data && (attached.length ? <ul>{attached.map((file) => <li key={file.id}>
        <span>{file.title} · {file.fileName}</span>
        <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => void download(file)}>
          <Download size={14} /> Download
        </button>
        {canManage && <button className="button button-quiet" type="button" disabled={Boolean(busyId)} onClick={() => void change(file, false)}>
          <X size={14} /> Detach
        </button>}
        {canManage && sameDayControls(file)}
      </li>)}</ul> : <p role="status">{data.attached.length ? noMatch : "No accessible files are attached."}</p>)}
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
