import { useMemo, useState } from "react";
import type { Contact, ServiceEvent } from "@smart-church/contracts";
import { translate } from "./i18n";

type Preview = {
  emailEligibleCount: number;
  emailConfigured: boolean;
  sampleEmail: { subject: string; text: string };
  previewToken: string;
  agendaLinkCount?: number;
  attachmentLinkCount?: number;
  songListCount?: number;
};

function assignedStaffIds(events: ServiceEvent[]) {
  return new Set(events.flatMap((event) => (event.positions ?? []).flatMap((role) =>
    role.contactId && role.responseStatus !== "declined" ? [role.contactId] : [])));
}

function eventLabel(event: ServiceEvent) {
  return `${event.eventDate} · ${event.title}${event.isAllDay ? " · All day" : ` · ${event.startTime}`}`;
}

export function ServiceStaffEmail({ event, events, contacts, departmentId, csrfToken }: {
  event: ServiceEvent; events: ServiceEvent[]; contacts: Contact[]; departmentId: string; csrfToken: string;
}) {
  const [selectedEventIds, setSelectedEventIds] = useState<string[]>([event.id]);
  const [selected, setSelected] = useState<string[]>([]);
  const [includeAgendaLinks, setIncludeAgendaLinks] = useState(false);
  const [includeAttachmentLinks, setIncludeAttachmentLinks] = useState(false);
  const [includeSongList, setIncludeSongList] = useState(false);
  const [title, setTitle] = useState(() => event.title.slice(0, 120));
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<(Preview & { requestKey: string })>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const activeEvents = useMemo(() => events.filter((candidate) => !candidate.cancelledAt)
    .sort((left, right) => left.eventDate.localeCompare(right.eventDate) || left.startTime.localeCompare(right.startTime)), [events]);
  const availableEvents = activeEvents.some((candidate) => candidate.id === event.id)
    ? activeEvents : [event, ...activeEvents];
  const selectedEvents = selectedEventIds.flatMap((id) => {
    const selectedEvent = availableEvents.find((candidate) => candidate.id === id);
    return selectedEvent ? [selectedEvent] : [];
  });
  const assigned = assignedStaffIds(selectedEvents);
  const recipients = contacts.filter((person) => assigned.has(person.id) && !person.archivedAt);
  const assignedAnywhere = assignedStaffIds(availableEvents);
  const canCompose = contacts.some((person) => assignedAnywhere.has(person.id) && !person.archivedAt);
  const personIds = recipients.filter((person) => selected.includes(person.id)).map((person) => person.id);
  const requestKey = JSON.stringify({
    personIds,
    eventIds: selectedEventIds,
    eventData: selectedEvents.map((selectedEvent) => [selectedEvent.id, selectedEvent.title, selectedEvent.eventDate, selectedEvent.startTime,
      (selectedEvent.positions ?? []).map((role) => [role.contactId, role.responseStatus]),
      includeSongList ? selectedEvent.timePlan?.map(item => [item.songId, item.arrangementId]) : undefined]),
    includeAttachmentLinks,
    includeAgendaLinks,
    includeSongList,
    title: title.trim(),
    body: body.trim(),
  });
  const confirmedPreview = preview?.requestKey === requestKey ? preview : undefined;

  function changeEvents(next: string[]) {
    const bounded = [...new Set([event.id, ...next])].slice(0, 10);
    setSelectedEventIds(bounded);
    const nextEvents = bounded.flatMap((id) => {
      const candidate = availableEvents.find((item) => item.id === id);
      return candidate ? [candidate] : [];
    });
    const nextAssigned = assignedStaffIds(nextEvents);
    const eligible = new Set(contacts.filter((person) => nextAssigned.has(person.id) && !person.archivedAt).map((person) => person.id));
    setSelected((current) => current.filter((id) => eligible.has(id)));
    setPreview(undefined);
  }

  async function submit(send: boolean) {
    if (busy || !personIds.length || !title.trim() || !body.trim() ||
      (send && (!confirmedPreview?.emailConfigured || !confirmedPreview.emailEligibleCount || !confirmedPreview.previewToken))) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/modules/notifications/announcements" + (send ? "" : "/preview"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken, "x-department-id": departmentId },
        body: JSON.stringify({
          title: title.trim(), body: body.trim(), audience: "people", groupIds: [], personIds,
          eventStaff: {
            eventIds: selectedEventIds,
            includeAgendaLinks,
            includeAttachmentLinks,
            ...(includeSongList ? { includeSongList: true } : {}),
            ...(send && confirmedPreview ? { previewToken: confirmedPreview.previewToken } : {}),
          },
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not prepare staff email.");
      if (send) {
        setPreview(undefined);
        setSelected([]);
        setBody("");
        setStatus("Emails queued: " + result.emailQueuedCount + ".");
      } else {
        setPreview({ ...(result as Preview), requestKey });
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not prepare staff email.");
    } finally { setBusy(false); }
  }

  if (!canCompose) return null;
  return <details className="event-details-section event-staff-email">
    <summary>Email assigned staff</summary>
    <form onSubmit={(submitEvent) => { submitEvent.preventDefault(); void submit(false); }}>
      <fieldset disabled={busy}>
        <legend>Events and recipients</legend>
        <div className="event-staff-email-events">
          {availableEvents.filter((candidate) => candidate.id === event.id || selectedEventIds.includes(candidate.id)).map((candidate) => <label key={candidate.id}>
            <input type="checkbox" checked={selectedEventIds.includes(candidate.id)} disabled={candidate.id === event.id}
              onChange={(change) => changeEvents(change.target.checked ? [...selectedEventIds, candidate.id] : selectedEventIds.filter((id) => id !== candidate.id))} />
            {eventLabel(candidate)}{candidate.id === event.id ? " · Opened event" : ""}
          </label>)}
          {availableEvents.filter((candidate) => candidate.id !== event.id && !selectedEventIds.includes(candidate.id)).length > 0 && <details>
            <summary>Add another event</summary>
            <div>{availableEvents.filter((candidate) => candidate.id !== event.id && !selectedEventIds.includes(candidate.id)).map((candidate) => <label key={candidate.id}>
              <input type="checkbox" disabled={selectedEventIds.length >= 10} onChange={() => changeEvents([...selectedEventIds, candidate.id])} />{eventLabel(candidate)}
            </label>)}</div>
          </details>}
        </div>
        <small>{selectedEventIds.length} of 10 events selected. Recipients are assigned, non-declined staff on these events.</small>
        <div className="event-staff-email-recipients">{recipients.map((person) => <label key={person.id}>
          <input type="checkbox" checked={selected.includes(person.id)} onChange={(change) => {
            const checked = change.target.checked;
            setSelected((current) => checked ? [...current, person.id] : current.filter((id) => id !== person.id));
            setPreview(undefined);
          }} />{person.firstName} {person.lastName}
        </label>)}{!recipients.length && <p>No eligible staff are assigned to the selected events.</p>}</div>
        <label>Subject<input required maxLength={120} value={title} onChange={(change) => { setTitle(change.target.value); setPreview(undefined); }} /></label>
        <label>Message<textarea required maxLength={2000} value={body} onChange={(change) => { setBody(change.target.value); setPreview(undefined); }} /></label>
        <label><input type="checkbox" checked={includeAgendaLinks} onChange={(change) => { setIncludeAgendaLinks(change.target.checked); setPreview(undefined); }} /> Include signed-in run-sheet links</label>
        <label><input type="checkbox" checked={includeAttachmentLinks} onChange={(change) => { setIncludeAttachmentLinks(change.target.checked); setPreview(undefined); }} /> Include signed-in event attachment links</label>
        <label><input type="checkbox" checked={includeSongList} onChange={change => {
          setIncludeSongList(change.currentTarget.checked); setPreview(undefined);
        }} /> {translate("events.staffMailIncludeSongList")}</label>
      </fieldset>
      <button className="button button-secondary" type="submit" disabled={busy || !personIds.length || !title.trim() || !body.trim()}>Preview email</button>
      {confirmedPreview && <section aria-label="Email preview">
        <p>{confirmedPreview.emailConfigured
          ? confirmedPreview.emailEligibleCount + " of " + personIds.length + " selected staff can receive email."
          : "Email delivery is unavailable for this location."}</p>
        {includeAgendaLinks && <p>{confirmedPreview.agendaLinkCount ?? 0} run-sheet links per recipient at most. Each recipient gets links for their own assignments. Signing in is required.</p>}
        {includeAttachmentLinks && <p>{confirmedPreview.attachmentLinkCount ?? 0} event attachment links per recipient at most, only for files they can view. Signing in is required.</p>}
        {includeSongList && <p>{translate("events.staffMailSongListCount").replace("{count}", String(confirmedPreview.songListCount ?? 0))}</p>}
        <strong>{confirmedPreview.sampleEmail.subject}</strong>
        <p style={{ whiteSpace: "pre-wrap" }}>{confirmedPreview.sampleEmail.text}</p>
        <button className="button button-primary" type="button" disabled={busy || !confirmedPreview.emailConfigured || !confirmedPreview.emailEligibleCount || !confirmedPreview.previewToken}
          onClick={() => void submit(true)}>Queue email</button>
      </section>}
    </form>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}
