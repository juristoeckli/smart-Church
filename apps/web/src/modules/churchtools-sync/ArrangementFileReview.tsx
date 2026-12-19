import type { FormEvent } from "react";

export type ArrangementFileReviewResult = {
  reviewHash: string;
  target: { songTitle: string; name: string };
  files: Array<{ id: string; name: string; bytes: number | null; status: "eligible" | "saved" | "previously_saved" }>;
  unavailableCount: number;
};

export const arrangementFileReviewPath = "/api/modules/sync/churchtools/arrangement-files";
export const arrangementFileBatchLimit = 5;
export const arrangementFileByteLimit = 20 * 1024 * 1024;

export function selectedArrangementFileBytes(files: ArrangementFileReviewResult["files"], ids: readonly string[]) {
  return files.reduce((sum, file) => sum + (ids.includes(file.id) ? file.bytes ?? 0 : 0), 0);
}
const fileReviewErrors: Record<string, string> = {
  storage_access_denied: "File Storage management permission is required to import these files.",
  connector_unavailable: "Check the ChurchTools connection in Sync settings and review the files again.",
  source_unavailable: "Could not verify the complete ChurchTools file list. Check the source IDs and file permissions.",
  review_changed: "The arrangement or file list changed. Review the uploaded files again.",
  download_unavailable: "A selected file could not be read from ChurchTools. Review the files again.",
  batch_too_large: "The selected files exceed 20 MiB in total. Review again and choose fewer files.",
  storage_limit: "This site has reached the 64 MiB imported arrangement file limit. Remove local copies to free space.",
  import_busy: "Arrangement file import is busy. Try again shortly.",
  unsupported_file: "A selected file could not be verified. Review the uploaded files again.",
};

const fileStatuses = {
  eligible: "Available to import",
  saved: "Already imported",
  previously_saved: "Previously imported and removed",
} as const;

export function arrangementFileReviewError(status: number, code: unknown) {
  if (status === 404) return "Import the song and arrangement metadata for this site first, then review its files.";
  if (typeof code === "string" && Object.hasOwn(fileReviewErrors, code)) return fileReviewErrors[code];
  if (status === 401 || status === 403) return "You do not have permission to review or import arrangement files.";
  if (status === 409) return fileReviewErrors.review_changed;
  return "Could not review or import ChurchTools arrangement files.";
}

export function ArrangementFileReview({ review, selected, busy, onToggle, onImport, t }: {
  review: ArrangementFileReviewResult;
  selected: string[];
  busy: boolean;
  onToggle: (id: string, checked: boolean) => void;
  onImport: (event: FormEvent<HTMLFormElement>) => void;
  t: (message: string) => string;
}) {
  const selectedBytes = selectedArrangementFileBytes(review.files, selected);
  return <form onSubmit={onImport}>
    <p><strong>{review.target.songTitle}</strong> · {review.target.name}</p>
    {review.unavailableCount > 0 && <p role="status">{t("Some source attachments are unavailable for copying ({count}).")
      .replace("{count}", review.unavailableCount.toLocaleString())}</p>}
    <fieldset disabled={busy}>
      <legend>{t("Uploaded files")}</legend>
      {review.files.length > 0 ? <div className="table-wrap"><table>
        <thead><tr><th scope="col">{t("Source attachment")}</th><th scope="col">{t("Status")}</th></tr></thead>
        <tbody>{review.files.map(file => {
          const checked = selected.includes(file.id);
          const label = file.name && !/[\\/]|https?:|www\./i.test(file.name) ? file.name : `#${file.id}`;
          return <tr key={file.id}>
            <td>{file.status === "eligible" ? <label>
              <input type="checkbox" checked={checked} disabled={!checked && (selected.length >= arrangementFileBatchLimit
                || selectedBytes + (file.bytes ?? 0) > arrangementFileByteLimit)}
                onChange={event => onToggle(file.id, event.currentTarget.checked)} /> {label}
            </label> : label}{file.bytes != null && <small> · {file.bytes.toLocaleString()} B</small>}</td>
            <td>{t(fileStatuses[file.status] ?? "Unavailable")}</td>
          </tr>;
        })}</tbody>
      </table></div> : <p>{t("There are no uploaded files available to review.")}</p>}
      {review.files.some(file => file.status === "eligible") && <>
        <p>{t("Choose up to 5 PDF, MP3, TXT, SNG, ChordPro, ProPresenter 6 (.pro6) or ProPresenter 7 (.pro) files. Each file can be up to 10 MiB, with a 20 MiB total limit.")}</p>
        <button className="button button-primary" type="submit" disabled={!selected.length || selected.length > arrangementFileBatchLimit || selectedBytes > arrangementFileByteLimit}>
          {t("Import selected files")}{selected.length ? ` (${selected.length})` : ""}
        </button>
      </>}
    </fieldset>
  </form>;
}
