import { useEffect, useState, type ReactNode } from "react";

type Schedule = { leadDays: number; templateGroupId?: string | null; autoPublish?: boolean; deactivateAfterDays?: number | null };

export function CalendarSignupSchedule({ appointmentId, departmentId, csrfToken, templates, canEnable = true, unavailableNote }: {
  appointmentId: string; departmentId: string; csrfToken: string; templates: Array<{ id: string; name: string }>; canEnable?: boolean;
  unavailableNote?: ReactNode;
}) {
  const url = "/api/modules/church-calendar/appointments/" + appointmentId + "/signup-schedule";
  const [schedule, setSchedule] = useState<Schedule | null>();
  const [leadDays, setLeadDays] = useState("14");
  const [templateGroupId, setTemplateGroupId] = useState("");
  const [autoPublish, setAutoPublish] = useState(false);
  const [deactivateAfterDays, setDeactivateAfterDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal }).then(async (response) => {
      const body = await response.json() as { schedule: Schedule | null; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not load registration scheduling.");
      if (controller.signal.aborted) return;
      setSchedule(body.schedule);
      setLeadDays(String(body.schedule?.leadDays ?? 14));
      setTemplateGroupId(body.schedule?.templateGroupId ?? "");
      setAutoPublish(body.schedule?.autoPublish === true);
      setDeactivateAfterDays(body.schedule?.deactivateAfterDays == null ? "" : String(body.schedule.deactivateAfterDays));
    }).catch((reason) => {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load registration scheduling.");
    });
    return () => controller.abort();
  }, [url, departmentId]);

  async function save(next: Schedule | null) {
    if (next && !canEnable) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(url, {
        method: "PUT", headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ schedule: next }),
      });
      const body = await response.json() as { schedule: Schedule | null; error?: string };
      if (!response.ok) throw new Error(body.error ?? "Could not save registration scheduling.");
      setSchedule(body.schedule);
      setMessage(next ? "Signup scheduling saved." : "Signup scheduling disabled.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save registration scheduling.");
    } finally { setBusy(false); }
  }

  const days = Number(leadDays);
  const deactivationDays = Number(deactivateAfterDays);
  const validDeactivation = !autoPublish || !deactivateAfterDays || (Number.isInteger(deactivationDays) && deactivationDays >= 0 && deactivationDays <= 365);
  if (!canEnable && !schedule && !message && !error) return unavailableNote ?? null;
  return <div className="church-calendar-extra-date wide">
    <strong>Scheduled registration groups</strong>
    {unavailableNote}
    <p>Generate groups as dates fall within the lead time. Disabling this schedule keeps existing groups and leaves their current signup settings in place.</p>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {schedule !== undefined && <>
      <small>{schedule ? `Scheduled ${schedule.leadDays} days ahead · ${schedule.autoPublish ? "Public signup" : "Unpublished drafts"}` : "Scheduling is disabled"}</small>
      {canEnable && <>
        <label>Days before each appointment
          <input inputMode="numeric" value={leadDays} onChange={(event) => setLeadDays(event.target.value)} />
        </label>
        {(templates.length > 0 || templateGroupId) && <label>Scheduled signup form template
          <select value={templateGroupId} onChange={(event) => setTemplateGroupId(event.target.value)}>
            <option value="">Blank signup form</option>
            {templateGroupId && !templates.some(({ id }) => id === templateGroupId) && <option value={templateGroupId}>Saved template</option>}
            {templates.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>}
        <label className="church-calendar-check">
          <input type="checkbox" checked={autoPublish} onChange={(event) => setAutoPublish(event.target.checked)} /> Publish signup automatically
        </label>
        {autoPublish && <small>The appointment title and signup form will be public. Requests use manager review. Signup closes when a timed appointment starts, or at the end of an all-day occurrence’s date.</small>}
        {autoPublish && <label>End group this many days after signup closes
          <input inputMode="numeric" placeholder="Leave active" value={deactivateAfterDays} onChange={(event) => setDeactivateAfterDays(event.target.value)} />
          <small>Optional. Use 0–365 days. Ending removes the public signup link and keeps members and history.</small>
        </label>}
        <button type="button" disabled={busy || !leadDays || !Number.isInteger(days) || days < 0 || days > 365 || !validDeactivation}
          onClick={() => void save({ leadDays: days, autoPublish, ...(autoPublish && deactivateAfterDays ? { deactivateAfterDays: deactivationDays } : {}), ...(templateGroupId ? { templateGroupId } : {}) })}>Save signup schedule</button>
      </>}
      {schedule && <button type="button" disabled={busy} onClick={() => void save(null)}>Disable signup schedule</button>}
    </>}
  </div>;
}
