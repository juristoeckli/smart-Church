import { useEffect, useState } from "react";
import { formatUserDate } from "./date-format";
import { translate } from "./i18n";

type HistoryRow = {
  id: string;
  eventTitle: string;
  eventDate: string;
  contactName: string;
  positionName: string;
  status: keyof typeof historyStatuses;
  origin: "existing" | "roster" | "volunteer" | "swap" | "import";
  recordedAt: string;
  declineReason?: string;
  confirmationComment?: string;
};
type HistoryPage = { history: HistoryRow[]; nextCursor?: string; declinedThisEvent: boolean };
const historyStatuses = {
  pending: "Requested",
  accepted: "Confirmed",
  declined: "Declined",
  cleared: "Assignment cleared",
  reassigned: "Assigned to someone else",
};

export function EventDutyRequestHistory({ departmentId, eventId, contactId, revision, t }: {
  departmentId: string;
  eventId: string;
  contactId?: string;
  revision?: object;
  t: (message: string) => string;
}) {
  const [open, setOpen] = useState(Boolean(contactId));
  const [page, setPage] = useState<HistoryPage>();
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [error, setError] = useState(false);
  const [retry, setRetry] = useState(0);
  const path = "/api/events/" + encodeURIComponent(eventId) + "/staffing-request-history";

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setPage(undefined);
    setError(false);
    const query = contactId ? "?" + new URLSearchParams({ contactId }) : "";
    void fetch(path + query, { headers: { "x-department-id": departmentId }, signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const result = await response.json() as HistoryPage;
      if (!Array.isArray(result?.history)) throw new Error();
      if (!controller.signal.aborted) setPage(result);
    }).catch(() => {
      if (!controller.signal.aborted) setError(true);
    });
    return () => controller.abort();
  }, [contactId, departmentId, open, path, retry, revision]);

  async function loadOlder() {
    if (!page?.nextCursor || loadingOlder) return;
    setLoadingOlder(true);
    setError(false);
    try {
      const query = new URLSearchParams({ before: page.nextCursor, ...(contactId ? { contactId } : {}) });
      const response = await fetch(path + "?" + query, { headers: { "x-department-id": departmentId } });
      if (response.status === 404) { setRetry(value => value + 1); return; }
      if (!response.ok) throw new Error();
      const result = await response.json() as HistoryPage;
      if (!Array.isArray(result?.history)) throw new Error();
      setPage(current => current === page ? {
        ...result, history: current.history.concat(result.history),
      } : current);
    } catch {
      setError(true);
    } finally {
      setLoadingOlder(false);
    }
  }

  return <details className="event-duty-candidate-context" open={open} onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t(contactId ? "Selected volunteer’s request history" : "Staffing request history")}</summary>
    {open && <>
      {!page && !error && <p role="status">{t("Loading request history…")}</p>}
      {page?.declinedThisEvent && <p role="status">{t("This volunteer previously declined a request for this event.")}</p>}
      {page?.history.length === 0 && <p>{t("No request history is available yet.")}</p>}
      {Boolean(page?.history.length) && <ul>{page!.history.map(row => <li key={row.id}>
        <strong>{t(historyStatuses[row.status])}</strong>
        <span>{contactId ? row.eventTitle + " · " + formatUserDate(row.eventDate) : row.contactName} · {row.positionName}</span>
        <time dateTime={row.recordedAt}>{formatUserDate(row.recordedAt, true)}</time>
        {row.origin === "existing" && <small>{t("Existing roster record")}</small>}
        {row.origin === "import" && <small>{t("Imported response")}</small>}
        {row.confirmationComment && <p className="duty-decline-history"><strong>{translate("events.dutyConfirmationHistory")}</strong> {row.confirmationComment}</p>}
        {row.declineReason && <p className="duty-decline-history"><strong>{translate("events.dutyDeclineHistory")}</strong> {row.declineReason}</p>}
      </li>)}</ul>}
      {page?.nextCursor && <button type="button" className="button button-secondary" disabled={loadingOlder} onClick={() => void loadOlder()}>
        {t(loadingOlder ? "Loading request history…" : "Load earlier requests")}
      </button>}
      {error && <p role="alert">{t("Could not load request history.")}{" "}
        <button type="button" className="button button-secondary" onClick={() => setRetry(value => value + 1)}>{t("Try again")}</button>
      </p>}
    </>}
  </details>;
}
