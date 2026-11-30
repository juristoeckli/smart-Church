import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrangementFileReview, arrangementFileBatchLimit, arrangementFileByteLimit, arrangementFileReviewError, arrangementFileReviewPath, selectedArrangementFileBytes, type ArrangementFileReviewResult } from "./ArrangementFileReview";
import { translateArrangementFile } from "./arrangement-file-translations";

type Slot = "chart" | "audio";
type Attachment = {
  sourceId: string; label: string; bytes: number | null; type: "file" | "link"; status: string;
  media: { slot: Slot; url: string } | null;
};
type Review = { reviewHash: string; attachments: Attachment[]; target: { songTitle: string; name: string; chart: string; audio: string } };
const endpoint = "/api/modules/sync/churchtools/arrangement-media";
const statuses: Record<string, string> = {
  restricted: "Restricted in ChurchTools",
  binary_attachment: "Uploaded file",
  unsupported_url: "External address requires separate review",
  eligible: "Available for review",
  occupied: "Local link already present",
  previously_linked: "A previously linked address was removed locally",
  empty: "Available",
};

export function ArrangementMediaReview({ departmentId, csrfToken, t }: {
  departmentId: string; csrfToken: string; t: (message: string) => string;
}) {
  const [songId, setSongId] = useState("");
  const [arrangementId, setArrangementId] = useState("");
  const [review, setReview] = useState<Review | null>(null);
  const [fileReview, setFileReview] = useState<ArrangementFileReviewResult | null>(null);
  const [fileIds, setFileIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<Partial<Record<Slot, string>>>({});
  const [busy, setBusy] = useState<"links" | "files" | null>(null);
  const [error, setError] = useState("");
  const [feedback, setFeedback] = useState("");
  const activeRequest = useRef<AbortController>(null);
  const text = (message: string) => translateArrangementFile(message) ?? t(message);
  useEffect(() => () => activeRequest.current?.abort(), [departmentId]);

  function clearReview() {
    setReview(null);
    setSelection({});
    setFileReview(null);
    setFileIds([]);
  }

  function change(setter: (value: string) => void, value: string) {
    setter(value);
    clearReview();
    setError("");
    setFeedback("");
  }

  async function submit(event: FormEvent<HTMLFormElement>, kind: "links" | "files", apply = false) {
    event.preventDefault();
    if (activeRequest.current) return;
    const reviewHash = kind === "files" ? fileReview?.reviewHash : review?.reviewHash;
    const selectionReady = kind === "files" ? fileReview && fileIds.length > 0 && fileIds.length <= arrangementFileBatchLimit
      && selectedArrangementFileBytes(fileReview.files, fileIds) <= arrangementFileByteLimit : selection.chart || selection.audio;
    if (apply && (!reviewHash || !selectionReady)) return;
    const request = new AbortController();
    activeRequest.current = request;
    if (!apply) clearReview();
    setBusy(kind);
    setError("");
    setFeedback("");
    const failureMessage = kind === "files" ? "Could not review or import ChurchTools arrangement files." : "Could not review arrangement media.";
    const requestSelection = kind === "files" ? { fileIds } : { selection };
    try {
      const response = await fetch(kind === "files" ? arrangementFileReviewPath : endpoint, {
        method: "POST", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ songId, arrangementId, ...(apply ? { reviewHash, ...requestSelection } : {}) }),
        signal: request.signal,
      });
      if (kind === "files") {
        const result = await response.json().catch(() => null) as (ArrangementFileReviewResult & {
          code?: unknown; imported?: number; replayed?: boolean;
        }) | null;
        if (request.signal.aborted) return;
        if (!response.ok) {
          setError(arrangementFileReviewError(response.status, result?.code));
          if (result?.code !== "import_busy") clearReview();
          return;
        }
        if (apply && typeof result?.imported === "number") {
          const message = result.replayed ? "These files were already imported."
            : result.imported === 1 ? "Imported 1 file into Worship Planning." : "Imported {count} files into Worship Planning.";
          setFeedback(text(message).replace("{count}", result.imported.toLocaleString()));
          clearReview();
        } else if (!apply && result?.reviewHash && result.target && Array.isArray(result.files)) {
          setFileReview(result);
        } else throw new Error(failureMessage);
        return;
      }
      const body = await response.json() as Review & { error?: string; linked?: number };
      if (request.signal.aborted) return;
      if (!response.ok) throw new Error(body.error ?? failureMessage);
      if (apply) {
        setFeedback(t(body.linked ? "Reviewed links added to the local arrangement." : "These arrangement links were already applied."));
        clearReview();
      } else setReview(body);
    } catch (failure) {
      if (request.signal.aborted) return;
      clearReview();
      setError(kind === "links" && failure instanceof Error ? failure.message : failureMessage);
    } finally {
      if (activeRequest.current === request) {
        activeRequest.current = null;
        if (!request.signal.aborted) setBusy(null);
      }
    }
  }

  function startReview(event: FormEvent<HTMLFormElement>) {
    const button = (event.nativeEvent as SubmitEvent).submitter;
    void submit(event, button?.getAttribute("value") === "files" ? "files" : "links");
  }

  function toggleFile(id: string, checked: boolean) {
    if (!fileReview?.files.some(file => file.id === id && file.status === "eligible")) return;
    setFileIds(current => {
      if (!checked) return current.filter(fileId => fileId !== id);
      const next = [...current, id];
      return next.length <= arrangementFileBatchLimit && !current.includes(id)
        && selectedArrangementFileBytes(fileReview.files, next) <= arrangementFileByteLimit ? next : current;
    });
  }

  return <section className="directory-card sync-controls-card">
    <div><h2>{t("ChurchTools arrangement media")}</h2>
      <p>{t("Review attachments for an imported arrangement. Approved external links can fill empty chart and audio slots in Worship Planning.")}</p>
      <p>{text("Copy existing uploaded files into Worship Planning for this arrangement.")}</p></div>
    <form onSubmit={startReview}>
      <fieldset disabled={Boolean(busy)}>
        <div className="form-row">
          <label>{t("Source song ID")}<input required pattern="[1-9][0-9]{0,15}" inputMode="numeric" value={songId}
            onChange={(event) => change(setSongId, event.target.value)} /></label>
          <label>{t("Source arrangement ID")}<input required pattern="[1-9][0-9]{0,15}" inputMode="numeric" value={arrangementId}
            onChange={(event) => change(setArrangementId, event.target.value)} /></label>
        </div>
        <div className="community-inline-actions">
          <button type="submit" value="links" className="button button-secondary">{text("Review external links")}</button>
          <button type="submit" value="files" className="button button-secondary">{text("Review uploaded files")}</button>
        </div>
      </fieldset>
    </form>
    {fileReview && <ArrangementFileReview review={fileReview} selected={fileIds} busy={Boolean(busy)} t={text}
      onToggle={toggleFile} onImport={event => void submit(event, "files", true)} />}
    {review && <form onSubmit={(event) => void submit(event, "links", true)}>
      <p><strong>{review.target.songTitle}</strong> · {review.target.name}</p>
      {review.attachments.length ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">{t("Source attachment")}</th><th scope="col">{t("Status")}</th></tr></thead>
        <tbody>{review.attachments.map((entry) => <tr key={entry.sourceId}>
          <td>#{entry.sourceId}{entry.label && " · " + entry.label}{entry.bytes != null && " · " + entry.bytes.toLocaleString() + " B"}</td>
          <td>{t(statuses[entry.status] ?? entry.status)}</td>
        </tr>)}</tbody>
      </table></div> : <p>{t("ChurchTools returned zero visible attachments.")}</p>}
      <fieldset disabled={Boolean(busy)}>
        {(["chart", "audio"] as const).map((slot) => {
          const label = slot === "chart" ? "Chart link" : "Audio link";
          const eligible = review.attachments.filter((entry) => entry.media?.slot === slot);
          return <label key={slot}>{t(label)}
            {review.target[slot] !== "empty" || !eligible.length
              ? <span> · {t(review.target[slot] === "empty" ? "No eligible attachment" : statuses[review.target[slot]])}</span>
              : <select value={selection[slot] ?? ""} onChange={(event) => setSelection((current) => ({
                ...current, [slot]: event.target.value || undefined,
              }))}>
                <option value="">{t("Leave empty")}</option>
                {eligible.map((entry) => <option key={entry.sourceId} value={entry.sourceId}>
                  {entry.label || "#" + entry.sourceId} · {entry.media!.url}
                </option>)}
              </select>}
          </label>;
        })}
        {(selection.chart || selection.audio) && <>
          <p>{t("Applying a link makes it visible to people who can view this arrangement in Smart-Church.")}</p>
          <button className="button button-primary" type="submit">{t("Apply reviewed links")}</button>
        </>}
      </fieldset>
    </form>}
    {busy && <p role="status">{text(busy === "files" ? "Working with ChurchTools arrangement files…" : "Reading ChurchTools arrangement media…")}</p>}
    {feedback && <p role="status">{feedback}</p>}
    {error && <p role="alert">{text(error)}</p>}
  </section>;
}
