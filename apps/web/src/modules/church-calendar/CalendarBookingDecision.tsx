import { useEffect, useRef, useState } from "react";

type OpenStatus = "requested" | "approved";
type Decision = "approved" | "declined" | "cancelled";
type Alignment = { previousStart: string; previousEnd: string; startsAt: string; endsAt: string; leadInMinutes: number; cleanupMinutes: number };

export function CalendarBookingDecision({ appointmentId, originalStart, bookingId, departmentId, csrfToken, status, timeMismatch, alignment, onRefresh, onAligned, onChanged }: {
  onRefresh: () => Promise<boolean | undefined>;
  alignment?: Alignment; onAligned?: (reopened: boolean) => void;
  appointmentId: string; originalStart: string; bookingId: string; departmentId: string; csrfToken: string;
  status: OpenStatus; timeMismatch?: boolean; onChanged: (status: Decision) => void;
}) {
  const [selection, setSelection] = useState<{ status: Decision | "align"; expectedStatus: OpenStatus }>();
  const [conflict, setConflict] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function choose(decision: Decision | "align") {
    setError("");
    setSelection({ status: decision, expectedStatus: status });
  }

  async function save() {
    if (!selection || saving || (selection.status === "align" && !alignment)) return;
    const controller = new AbortController();
    request.current = controller;
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/modules/church-calendar/appointments/" + appointmentId + "/occurrences/"
        + encodeURIComponent(originalStart) + "/resource-bookings/" + bookingId + (selection.status === "align" ? "/time" : "/status"), {
        method: "PUT", signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(selection.status === "align" ? { ...alignment, expectedStatus: selection.expectedStatus } : selection),
      });
      const body = await response.json().catch(() => ({})) as { error?: string; status?: OpenStatus };
      if (controller.signal.aborted) return;
      if (response.status === 409 || response.status === 404) {
        setSelection(undefined);
        setConflict(true);
        setError(body.error ?? "Review the latest reservation before continuing.");
        return;
      }
      if (!response.ok) throw new Error(body.error ?? "The reservation status could not be changed.");
      setSelection(undefined);
      if (selection.status === "align") onAligned?.(status === "approved" && body.status === "requested");
      else onChanged(selection.status);
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "The reservation status could not be changed.");
    } finally {
      if (!controller.signal.aborted) setSaving(false);
    }
  }

  return <div className="church-calendar-booking-description">
    {conflict ? <button type="button" className="button button-secondary" disabled={saving} onClick={async () => {
      setSaving(true);
      if (await onRefresh()) {
        setConflict(false);
        setError("");
      }
      setSaving(false);
    }}>{saving ? "Refreshing…" : "Refresh booking details"}</button> : selection ? <>
      <p>{selection.status === "align" ? "Move the booking to the appointment time shown above? Setup and cleanup stay unchanged. Resources requiring approval will return to pending review." : selection.status === "cancelled" ? "Release this resource reservation?" : selection.status === "approved"
        ? "Approve this resource reservation?" : "Decline this resource request?"}</p>
      <div className="form-actions">
        <button type="button" className="button button-secondary" disabled={saving} onClick={() => { setSelection(undefined); setError(""); }}>Back</button>
        <button type="button" className="button button-primary" disabled={saving} onClick={() => void save()}>
          {saving ? "Saving…" : selection.status === "align" ? "Confirm time change" : selection.status === "cancelled" ? "Confirm cancellation" : selection.status === "approved" ? "Confirm approval" : "Confirm decline"}
        </button>
      </div>
    </> : <div className="form-actions">
      {alignment && onAligned && <button type="button" className="button button-secondary" onClick={() => choose("align")}>Match appointment time</button>}
      {status === "requested" && <>
        <button type="button" className="button button-secondary" disabled={timeMismatch} onClick={() => choose("approved")}>Approve reservation</button>
        <button type="button" className="button button-secondary" onClick={() => choose("declined")}>Decline request</button>
      </>}
      <button type="button" className="button button-secondary" onClick={() => choose("cancelled")}>Cancel reservation</button>
    </div>}
    {error && <p role="alert">{error}</p>}
  </div>;
}
