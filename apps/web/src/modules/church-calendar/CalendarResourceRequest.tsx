import { ResourceAvailabilityCheck } from "../resource-scheduler/ResourceAvailabilityCheck";
import { useEffect, useState } from "react";
import type { UserLanguage } from "@smart-church/contracts";
import { calendarBookingPrivacy, privateCalendarBookingPurpose } from "./calendar-resource-booking-copy";

type Resource = {
  id: string; name: string; location: string; active: boolean; intakeOnly?: boolean;
  managerBookingOnly?: boolean; requires_approval?: boolean;
  totalUnits: number; defaultLeadInMinutes: number; defaultCleanupMinutes: number;
};
type Selection = { resourceId: string; quantity: string; leadInMinutes: string; cleanupMinutes: string };
type Props = {
  appointmentId: string; occurrenceStartAt: string; defaultPurpose: string; startsAt: string; endsAt: string;
  privatePurpose: boolean; language: UserLanguage; headers: Record<string, string>; onCreated: (notice: string) => void;
};

export function CalendarResourceRequest({ appointmentId, occurrenceStartAt, defaultPurpose, startsAt, endsAt,
  privatePurpose, language, headers, onCreated }: Props) {
  const [data, setData] = useState<{ resources: Resource[]; canManage: boolean }>();
  const [open, setOpen] = useState(false);
  const [selections, setSelections] = useState<Selection[]>([]);
  const [purpose, setPurpose] = useState(defaultPurpose);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const day = startsAt.slice(0, 10);
    fetch("/api/modules/resource-scheduler/bootstrap?from=" + encodeURIComponent(day) + "&to=" + encodeURIComponent(day), { headers, signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error("Resource Scheduler is unavailable for this location.");
        const result = await response.json() as { resources: Resource[]; canManage: boolean };
        if (!controller.signal.aborted) setData(result);
      })
      .catch((reason: unknown) => {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load resources.");
      });
    return () => controller.abort();
  }, [headers, open, startsAt]);

  const canRequest = Boolean(data && (privatePurpose || data.canManage));
  const bookingPurpose = privatePurpose ? privateCalendarBookingPurpose : purpose.trim();
  const resources = data?.resources.filter((resource) => resource.active && !resource.intakeOnly
    && (!resource.managerBookingOnly || data.canManage)) ?? [];
  const available = resources.filter((resource) => !selections.some((selection) => selection.resourceId === resource.id));
  const pendingApproval = !data?.canManage && selections.some(({ resourceId }) => resources.some(resource =>
    resource.id === resourceId && resource.requires_approval));

  function addResource(id: string) {
    const resource = available.find((item) => item.id === id);
    if (!resource || selections.length >= 20) return;
    setSelections((current) => [...current, {
      resourceId: resource.id, quantity: "1", leadInMinutes: String(resource.defaultLeadInMinutes),
      cleanupMinutes: String(resource.defaultCleanupMinutes),
    }]);
  }

  function updateResource(id: string, field: "quantity" | "leadInMinutes" | "cleanupMinutes", value: string) {
    setSelections((current) => current.map((item) => item.resourceId === id ? { ...item, [field]: value } : item));
  }

  async function book() {
    if (!selections.length || !canRequest || !bookingPurpose || busy) return;
    const payload = [];
    for (const selection of selections) {
      const resource = resources.find((item) => item.id === selection.resourceId);
      if (!resource) {
        setError("One of the selected resources is no longer available. Remove it before booking.");
        return;
      }
      const quantity = Number(selection.quantity);
      const leadInMinutes = Number(selection.leadInMinutes);
      const cleanupMinutes = Number(selection.cleanupMinutes);
      if (!selection.quantity.trim() || !selection.leadInMinutes.trim() || !selection.cleanupMinutes.trim()
          || !Number.isInteger(quantity) || quantity < 1 || quantity > resource.totalUnits
          || ![leadInMinutes, cleanupMinutes].every((minutes) => Number.isInteger(minutes) && minutes >= 0 && minutes <= 10080)) {
        setError(`Enter a valid quantity and setup and cleanup times for ${resource.name}.`);
        return;
      }
      payload.push({ resourceId: resource.id, quantity, leadInMinutes, cleanupMinutes });
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/modules/resource-scheduler/occurrence-bookings", {
        method: "POST",
        headers,
        body: JSON.stringify({
          purpose: bookingPurpose, startsAt, endsAt, resources: payload,
          linkedAppointmentId: appointmentId, linkedOccurrenceStartAt: occurrenceStartAt,
        }),
      });
      const body = await response.json() as { error?: string; bookings?: { bookingId: string; status?: "requested" | "approved" }[] };
      if (!response.ok) throw new Error(body.error ?? "Could not reserve these resources.");
      if (body.bookings?.length !== payload.length) throw new Error("The booking response was incomplete. Reload before trying again.");
      const pending = body.bookings.filter(({ status }) => status === "requested").length;
      const message = pending
        ? `Resource bookings linked to this occurrence. ${pending} pending approval.`
        : "Resource booking linked to this occurrence.";
      setNotice(message);
      onCreated(message);
      setOpen(false);
      setSelections([]);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not reserve these resources.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="church-calendar-extra-date wide">
    {notice && <small role="status">{notice}</small>}
    {!open ? <button type="button" className="button button-secondary" onClick={() => { setOpen(true); setError(""); setNotice(""); }}>Book resources</button> : <>
      <strong>Book resources for this occurrence</strong>
      <small>Uses the saved appointment time. Resources are booked together when all selected resources are available.</small>
      {privatePurpose && <small>{calendarBookingPrivacy[language]}</small>}
      {canRequest && <div>
        <label>Booking purpose<input value={privatePurpose ? bookingPurpose : purpose} onChange={(event) => setPurpose(event.target.value)}
          readOnly={privatePurpose} maxLength={240} disabled={busy} /><small>Shown in Resource Scheduler.</small></label>
        <label>Add a resource<select value="" onChange={(event) => addResource(event.target.value)} disabled={busy || !available.length || selections.length >= 20}>
          <option value="">{selections.length >= 20 ? "20-resource limit reached" : available.length ? "Choose a resource…" : "No more resources available"}</option>
          {available.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}{resource.location ? " · " + resource.location : ""}</option>)}
        </select></label>
        {selections.map((selection) => {
          const resource = resources.find((item) => item.id === selection.resourceId);
          return <fieldset key={selection.resourceId} className="church-calendar-extra-date">
            <legend>{resource?.name ?? "Unavailable resource"}</legend>
            <label>Quantity<input type="number" min={1} max={resource?.totalUnits ?? 1} value={selection.quantity} onChange={(event) => updateResource(selection.resourceId, "quantity", event.target.value)} disabled={busy} /></label>
            <label>Setup minutes<input type="number" min={0} max={10080} value={selection.leadInMinutes} onChange={(event) => updateResource(selection.resourceId, "leadInMinutes", event.target.value)} disabled={busy} /></label>
            <label>Cleanup minutes<input type="number" min={0} max={10080} value={selection.cleanupMinutes} onChange={(event) => updateResource(selection.resourceId, "cleanupMinutes", event.target.value)} disabled={busy} /></label>
            {privatePurpose && resource && <small>{resource.requires_approval && !data?.canManage ? "Requires approval" : "Automatically confirmed if available"}</small>}
            <button type="button" className="button button-secondary" onClick={() => setSelections((current) => current.filter((item) => item.resourceId !== selection.resourceId))} disabled={busy} aria-label={`Remove ${resource?.name ?? "unavailable resource"}`}>Remove</button>
          </fieldset>;
        })}
        {selections.length > 0 && <ResourceAvailabilityCheck
          key={JSON.stringify([appointmentId, startsAt, endsAt, selections])}
          getWindow={() => ({ startsAt, endsAt })}
          headers={headers}
          selections={selections.map((selection) => ({
            resourceId: selection.resourceId, name: resources.find((resource) => resource.id === selection.resourceId)?.name ?? "Resource",
            quantity: Number(selection.quantity), leadInMinutes: Number(selection.leadInMinutes), cleanupMinutes: Number(selection.cleanupMinutes),
          }))}
          disabled={busy}
        />}
        <button type="button" className="button button-secondary" onClick={() => void book()} disabled={!selections.length || !bookingPurpose || busy}>
          {busy ? "Booking…" : pendingApproval ? "Request and link" : "Reserve and link"}
        </button>
      </div>}
      {!data && !error && <small>Loading resources…</small>}
      {data && !canRequest && <small>Resource manager access is required to link a booking.</small>}
      {error && <p role="alert">{error}</p>}
    </>}
  </div>;
}
