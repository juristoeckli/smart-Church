import { useEffect, useState } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import type { EventCalendarIndex } from "./EventCalendarFilter";
import { formatUserDate } from "./date-format";

type Candidate = { id: string; title: string; time: string; allDay: boolean; place?: string; internalOnly: boolean; version: string };
type Calendar = { id: string; name: string; canManage: boolean; scope: string };

export function EventCalendarCreate({ event, departmentId, csrfToken, index, onRefresh }: {
  event: ServiceEvent; departmentId: string; csrfToken: string; index: EventCalendarIndex; onRefresh: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [calendars, setCalendars] = useState<Calendar[]>();
  const [calendarId, setCalendarId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [choices, setChoices] = useState<Candidate[]>();
  const [choice, setChoice] = useState("");
  const selected = choices?.find(c => c.id === choice);
  const candidatesUrl = "/api/modules/church-calendar/service-events/" + event.id + "/calendars/" + calendarId + "/candidates";
  const [created, setCreated] = useState("");
  const linked = index.calendars.filter(c => index.eventsByCalendar.get(c.id)?.has(event.id));
  const available = calendars?.filter(c => !linked.some(item => item.id === c.id));
  const target = available?.find(c => c.id === calendarId);
  const day = event.eventDate;
  const start = event.isAllDay ? "00:00" : event.startTime?.slice(0, 5);
  const startDate = new Date(day + "T" + start + ":00Z");
  const valid = Number.isFinite(startDate.getTime());
  const fallback = new Date((valid ? startDate.getTime() : 0) + (event.isAllDay ? 1440 : 60) * 60000);
  const end = !event.isAllDay && event.endTime ? event.endTime.slice(0, 5) : fallback.toISOString().slice(11, 16);
  const endDay = valid && end <= start ? new Date(startDate.getTime() + 86400000).toISOString().slice(0, 10) : day;

  useEffect(() => {
    if (!open || calendars) return;
    const controller = new AbortController();
    setError("");
    void fetch("/api/modules/church-calendar/calendars", {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(async response => {
      if (!response.ok) throw Error();
      const rows: Calendar[] = await response.json();
      if (!controller.signal.aborted) setCalendars(rows.filter(c => c.canManage));
    }).catch(() => {
      if (!controller.signal.aborted) setError("Could not load calendars. Close and reopen this section to retry.");
    });
    return () => controller.abort();
  }, [departmentId, open, calendars]);

  async function findExisting() {
    if (!target || busy) return;
    setBusy(true);
    setChoice("");
    setChoices(undefined);
    setError("");
    try {
      const result = await fetch(candidatesUrl, { headers: { "x-department-id": departmentId }, cache: "no-store" });
      if (!result.ok) throw Error();
      setChoices(await result.json());
    } catch { setError("Could not load appointments. Try again."); }
    finally { setBusy(false); }
  }

  async function create(existing?: Candidate) {
    if (!target || busy || created) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(existing ? candidatesUrl : "/api/modules/church-calendar/appointments", {
        method: existing ? "PUT" : "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken, "x-department-id": departmentId },
        body: JSON.stringify(existing ? { appointmentId: existing.id, version: existing.version } : { calendarId: target.id, requireUnlinkedCalendar: true, linkedEventId: event.id, title: event.title,
          startsAt: day + "T" + start + ":00", endsAt: endDay + "T" + end + ":00",
          allDay: Boolean(event.isAllDay), place: event.location, internalOnly: true }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        if (response.status === 409) { setChoices(undefined); setChoice(""); onRefresh(); }
        setError(data?.error || "Could not link the appointment.");
        return;
      }
      setCreated(target.name);
      onRefresh();
    } catch {
      setError("Could not confirm the link. Check the calendar before trying again.");
    } finally { setBusy(false); }
  }

  if (!valid) return null;
  return <details className="event-details-section" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary>Calendar appointments ({linked.length} linked calendars)</summary>
    {linked.length > 0 && <p>Linked to {linked.map(c => c.name).join(", ")}</p>}
    {created ? <p role="status">Appointment linked in {created}.</p> : available?.length ?
      <>
        <label>Calendar<select value={target?.id ?? ""} disabled={busy} onChange={e => { setCalendarId(e.target.value); setChoice(""); setChoices(undefined); setError(""); }}>
          <option value="">Choose a calendar</option>
          {available.map(c => <option key={c.id} value={c.id}>{c.name} ({c.scope})</option>)}
        </select></label>
        {target && <>
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => void findExisting()}>
            Find existing appointments · {formatUserDate(day)}
          </button>
          {choices && (choices.length ? <>
            <label>Unlinked one-off appointment<select disabled={busy} value={choice} onChange={e => setChoice(e.target.value)}>
              <option value="">Choose an appointment</option>
              {choices.map(item => <option key={item.id} value={item.id}>
                {[item.allDay ? "All day" : item.time, item.title, item.place, item.internalOnly ? "Internal" : ""].filter(Boolean).join(" · ")}
              </option>)}
            </select></label>
            {selected && <p role="note">Linking keeps the appointment’s current time, title and visibility. {target.scope === "community" && !selected.internalOnly && "Public registration links may become visible on this calendar."}</p>}
            <button type="button" className="button button-secondary" disabled={!selected || busy} onClick={() => void create(selected)}>
              Link existing appointment
            </button>
          </> : <p role="status">No unlinked one-off appointments on this date.</p>)}
        </>}
        <p data-no-translate>{[event.title, formatUserDate(day), event.isAllDay ? "All day" :
          start + " – " + (endDay !== day ? formatUserDate(endDay) + " " : "") + end, event.location].filter(Boolean).join(" · ")}</p>
        <p role="note">Creates an internal appointment immediately using the saved event. Unsaved changes are excluded. Later edits do not update the appointment automatically.</p>
        <button type="button" className="button button-secondary" disabled={!target || busy || Boolean(selected)} onClick={() => void create()}>
          Create linked appointment
        </button>
      </> : available ? <p>No other calendars you manage are available.</p> : !error && <p>Loading calendars…</p>}
    {error && <p role="alert">{error}</p>}
  </details>;
}
