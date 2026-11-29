import { useEffect, useState, type FormEvent } from "react";

type Settings = { calendarIds: string[]; activateDaysBefore: number; deactivateDaysAfter: number };
type CalendarChoice = { id: string; name: string; scope: string; groupName?: string };
const endpoint = "/api/modules/church-calendar/event-chat-settings";

export function CalendarEventChatSettings({ departmentId, csrfToken, calendars }: {
  departmentId: string;
  csrfToken: string;
  calendars: CalendarChoice[];
}) {
  const [opened, setOpened] = useState(false);
  const [settings, setSettings] = useState<Settings>();
  const [activateDays, setActivateDays] = useState("");
  const [deactivateDays, setDeactivateDays] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setError("");
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const value = await response.json() as Settings & { error?: string };
        if (!response.ok) throw new Error(value.error ?? "Could not load event chat scheduling.");
        if (controller.signal.aborted) return;
        setSettings(value);
        setActivateDays(String(value.activateDaysBefore));
        setDeactivateDays(String(value.deactivateDaysAfter));
      }).catch(cause => {
        if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not load event chat scheduling.");
      });
    return () => controller.abort();
  }, [departmentId, opened, revision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!settings || saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint, { method: "PUT",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({
          calendarIds: settings.calendarIds.filter(id => calendars.some(calendar => calendar.id === id)),
          activateDaysBefore: Number(activateDays), deactivateDaysAfter: Number(deactivateDays),
        }),
      });
      const value = await response.json() as Settings & { error?: string };
      if (!response.ok) throw new Error(value.error ?? "Could not save event chat scheduling.");
      setSettings(value);
      setNotice(value.calendarIds.length ? "Event chat scheduling saved." : "Event chat scheduling disabled.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save event chat scheduling.");
    } finally {
      setSaving(false);
    }
  }

  return <details className="church-calendar-event-chat-settings" onToggle={event => {
    if (event.currentTarget.open) setOpened(true);
  }}>
    <summary>Event chat schedule</summary>
    {opened && !settings && !error && <p role="status">Loading event chat scheduling…</p>}
    {error && <p role="alert">{error}</p>}
    {error && !settings && <button type="button" className="church-calendar-feed-button" onClick={() => setRevision(current => current + 1)}>Retry</button>}
    {settings && <form onSubmit={event => void save(event)}>
      <fieldset disabled={saving}>
        <legend>Calendars to schedule</legend>
        {calendars.length ? calendars.map(calendar => <label key={calendar.id} className="church-calendar-check">
          <input type="checkbox" checked={settings.calendarIds.includes(calendar.id)} onChange={event => {
            const add = event.currentTarget.checked;
            setSettings(current => current && ({ ...current, calendarIds: add
              ? [...current.calendarIds, calendar.id] : current.calendarIds.filter(id => id !== calendar.id) }));
          }} />
          {calendar.name}{calendar.groupName ? " · " + calendar.groupName : ""}
        </label>) : <p>No shared calendars are available.</p>}
      </fieldset>
      <label>Open days before the event<input type="number" min={0} max={365} step={1} required value={activateDays}
        disabled={saving} onChange={event => setActivateDays(event.currentTarget.value)} /></label>
      <label>Close days after the event<input type="number" min={0} max={365} step={1} required value={deactivateDays}
        disabled={saving} onChange={event => setDeactivateDays(event.currentTarget.value)} /></label>
      <p>Clear the calendar selections to disable the schedule. A manual room change takes priority over the schedule.</p>
      <button type="submit" className="church-calendar-feed-button" disabled={saving}>{saving ? "Saving…" : "Save event chat schedule"}</button>
      {notice && <p role="status">{notice}</p>}
    </form>}
  </details>;
}
