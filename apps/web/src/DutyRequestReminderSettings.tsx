import { useEffect, useState, type FormEvent } from "react";

const settingsPath = "/api/modules/notifications/duty-request-reminder-settings";
type ReminderSettings = { delayHours: number | null };

export function DutyRequestReminderSettings({ departmentId, csrfToken, t }: {
  departmentId: string;
  csrfToken: string;
  t: (key: string) => string;
}) {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState<ReminderSettings>();
  const [enabled, setEnabled] = useState(false);
  const [hours, setHours] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open || settings) return;
    const controller = new AbortController();
    setError("");
    void fetch(settingsPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const data = await response.json() as ReminderSettings;
        if (controller.signal.aborted) return;
        setSettings(data);
        setEnabled(data.delayHours !== null);
        setHours(data.delayHours === null ? "" : String(data.delayHours));
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load duty request reminder settings.");
      });
    return () => controller.abort();
  }, [departmentId, open, retry, settings]);

  const delayHours = enabled ? Number(hours) : null;
  const valid = delayHours === null || Number.isInteger(delayHours) && delayHours >= 1 && delayHours <= 720;
  const changed = Boolean(settings && delayHours !== settings.delayHours);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !changed || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(settingsPath, {
        method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ delayHours }),
      });
      if (!response.ok) throw new Error();
      setSettings(await response.json() as ReminderSettings);
      setSaved(true);
    } catch {
      setError("Could not save duty request reminder settings.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="directory-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t("Unanswered duty request email")}</summary>
    {open && <div className="stack" aria-busy={busy}>
      <p>{t("Send volunteers one email reminder if their duty request is still unanswered after the selected delay.")}</p>
      {!settings && !error && <p role="status">{t("Loading…")}</p>}
      {!settings && error && <button type="button" className="button button-secondary" onClick={() => setRetry(value => value + 1)}>{t("Retry")}</button>}
      {settings && <form className="stack" onSubmit={save}>
        <label className="system-notification-toggle">
          <input type="checkbox" checked={enabled} disabled={busy} onChange={event => { setEnabled(event.target.checked); setSaved(false); }} />
          <span>{t("Send a reminder email")}</span>
        </label>
        {enabled && <label>{t("Wait time in hours")}
          <input type="number" min={1} max={720} step={1} required value={hours} disabled={busy}
            onChange={event => { setHours(event.target.value); setSaved(false); }} />
        </label>}
        <div className="event-heading-actions"><button type="submit" className="button button-primary"
          disabled={busy || !valid || !changed}>{t("Save email settings")}</button></div>
      </form>}
      {saved && <p role="status">{t("Duty request reminder settings saved.")}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
