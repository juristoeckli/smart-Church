import { staffingPositionCounts, staffingReviewReasons } from "./staffing-review";
import { useState } from "react";

type StaffingRefreshResult = {
  sourcePositions?: number;
  savedPositions?: number;
  imported?: number;
  filled?: number;
  contactsLinked?: number;
  responsesUpdated?: number;
  reopened?: number;
  redacted?: number;
  reviewRequired?: number;
  reviewReasons?: Record<string, number>;
  catalog?: "complete" | "limited";
  status?: "updated" | "current" | "no_visible_staffing" | "review_required";
  error?: string;
  code?: string;
};

export async function refreshEventStaffing(eventId: string, departmentId: string, csrfToken: string, t: (key: string) => string) {
  const response = await fetch("/api/modules/sync/churchtools/events/" + encodeURIComponent(eventId) + "/staffing", {
    method: "POST",
    headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken },
  });
  const result = await response.json().catch(() => null) as StaffingRefreshResult | null;
  if (!response.ok || !result) {
    throw new Error(result?.code === "role_catalog_unavailable"
      ? t("The ChurchTools role catalog is unavailable. Check the integration account’s service permissions.")
      : result?.error ?? t("Could not refresh ChurchTools staffing."));
  }

  const added = result.imported ?? 0;
  const filled = result.filled ?? 0;
  const redacted = result.redacted ?? 0;
  const review = result.reviewRequired ?? 0;
  const updates: string[] = [];
  if (added) updates.push(t("Added {count} ChurchTools staffing positions.").replace("{count}", String(added)));
  if (filled) updates.push(t("Filled {count} existing ChurchTools staffing positions.").replace("{count}", String(filled)));
  if (result.contactsLinked) updates.push(t("Linked {count} ChurchTools assignments to local contacts.").replace("{count}", String(result.contactsLinked)));
  if (result.reopened) updates.push(t("ChurchTools marked {count} previously unresolved positions as vacant.").replace("{count}", String(result.reopened)));
  if (result.responsesUpdated) updates.push(t("Updated {count} ChurchTools staffing responses.").replace("{count}", String(result.responsesUpdated)));
  if (redacted) updates.push(t("Updated {count} positions with concealed assignees.").replace("{count}", String(redacted)));
  if (review) updates.push(t("Some ChurchTools staffing positions need review ({count}).").replace("{count}", String(review)));
  if (review) updates.push(...staffingReviewReasons(result.reviewReasons));
  if (result.catalog === "limited") {
    updates.push(t("ChurchTools returned an incomplete role catalog. Some positions may be missing details."));
  }
  if (result.status === "current" && !updates.length) updates.push(t("All visible ChurchTools staffing positions are already represented."));
  if (result.status === "no_visible_staffing" || !result.status && !added && !filled && !result.contactsLinked && !result.reopened && !result.responsesUpdated) {
    updates.push(t("ChurchTools returned no visible staffing positions for this event."));
  }
  if (typeof result.sourcePositions === "number" && typeof result.savedPositions === "number") {
    updates.push(staffingPositionCounts(result.sourcePositions, result.savedPositions));
  }
  return {
    messages: updates,
    needsReview: review > 0 || result.catalog === "limited" || result.status === "review_required"
      || result.status === "no_visible_staffing" || result.sourcePositions === 0,
  };
}

export type StaffingRefreshReport = Awaited<ReturnType<typeof refreshEventStaffing>>;

export function EventStaffingRefresh({ eventId, departmentId, csrfToken, onRefreshed, t, disabled, eventLabel, onBusy, onMessages }: {
  disabled?: boolean; eventLabel?: string; onBusy?: (busy: boolean) => void; onMessages?: (messages: string[]) => void;
  eventId: string;
  departmentId: string;
  csrfToken: string;
  onRefreshed?: (report: StaffingRefreshReport) => Promise<void>;
  t: (key: string) => string;
}) {
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<string[]>([]);
  const [error, setError] = useState("");

  async function refresh() {
    if (busy || disabled) return;
    onBusy?.(true);
    setBusy(true);
    setMessages([]);
    setError("");
    try {
      const report = await refreshEventStaffing(eventId, departmentId, csrfToken, t);
      // A scheduled sync or another administrator may have updated this event already.
      onMessages?.(report.messages);
      await onRefreshed?.(report);
      if (!onMessages) setMessages(report.messages);
    } catch (cause) {
      setError(cause instanceof Error && cause.message ? cause.message : t("Could not refresh ChurchTools staffing."));
    } finally {
      onBusy?.(false);
      setBusy(false);
    }
  }

  return <div className="stack">
    <button type="button" className="button button-secondary" disabled={busy || disabled} aria-label={eventLabel ? t("Refresh ChurchTools staffing") + " · " + eventLabel : undefined}
      onClick={() => void refresh()}>{t(busy ? "Refreshing staffing…" : "Refresh ChurchTools staffing")}</button>
    {messages.length > 0 && <ul role="status">{messages.map(message => <li key={message}>{message}</li>)}</ul>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
