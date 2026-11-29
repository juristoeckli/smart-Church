import { useEffect, useState, type FormEvent } from "react";

const reminderSettings = {
  unanswered: {
    path: "/api/modules/notifications/duty-request-reminder-settings",
    field: "delayHours",
    maxHours: 720,
    title: "Unanswered duty request email",
    help: "Send volunteers one email reminder if their duty request is still unanswered after the selected delay.",
    hoursLabel: "Wait time in hours",
  },
  confirmed: {
    path: "/api/modules/notifications/confirmed-duty-reminder-settings",
    field: "leadHours",
    maxHours: 168,
    title: "Confirmed duty reminder email",
    help: "Set how far ahead of the event to email volunteers who confirmed their duty and enabled reminders.",
    hoursLabel: "Hours before the event",
  },
} as const;

async function readReminderHours(response: Response, settings: (typeof reminderSettings)[keyof typeof reminderSettings]) {
  if (!response.ok) throw new Error();
  const value: unknown = (await response.json())[settings.field];
  if (value === null && settings.field === "delayHours") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > settings.maxHours) throw new Error();
  return value;
}

export function DutyRequestReminderSettings({ departmentId, csrfToken, t, kind = "unanswered" }: {
  departmentId: string;
  csrfToken: string;
  t: (key: string) => string;
  kind?: keyof typeof reminderSettings;
}) {
  const settings = reminderSettings[kind];
  const canDisable = kind === "unanswered";
  const [open, setOpen] = useState(false);
  const [savedHours, setSavedHours] = useState<number | null>();
  const [enabled, setEnabled] = useState(false);
  const [hours, setHours] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open || savedHours !== undefined) return;
    const controller = new AbortController();
    setError("");
    void fetch(settings.path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const value = await readReminderHours(response, settings);
        if (controller.signal.aborted) return;
        setSavedHours(value);
        setEnabled(value !== null);
        setHours(value === null ? "" : String(value));
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load duty request reminder settings.");
      });
    return () => controller.abort();
  }, [departmentId, open, retry, savedHours, settings]);

  const loaded = savedHours !== undefined;
  const selectedHours = canDisable && !enabled ? null : Number(hours);
  const valid = selectedHours === null || Number.isInteger(selectedHours) && selectedHours >= 1 && selectedHours <= settings.maxHours;
  const changed = loaded && selectedHours !== savedHours;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!valid || !changed || busy) return;
    setBusy(true);
    setError("");
    setSaved(false);
    try {
      const response = await fetch(settings.path, {
        method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ [settings.field]: selectedHours }),
      });
      setSavedHours(await readReminderHours(response, settings));
      setSaved(true);
    } catch {
      setError("Could not save duty request reminder settings.");
    } finally {
      setBusy(false);
    }
  }

  return <details className="directory-card" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{t(settings.title)}</summary>
    {open && <div className="stack" aria-busy={busy}>
      <p>{t(settings.help)}</p>
      {!loaded && !error && <p role="status">{t("Loading…")}</p>}
      {!loaded && error && <button type="button" className="button button-secondary" onClick={() => setRetry(value => value + 1)}>{t("Retry")}</button>}
      {loaded && <form className="stack" onSubmit={save}>
        {canDisable && <label className="system-notification-toggle">
          <input type="checkbox" checked={enabled} disabled={busy} onChange={event => { setEnabled(event.target.checked); setSaved(false); }} />
          <span>{t("Send a reminder email")}</span>
        </label>}
        {(!canDisable || enabled) && <label>{t(settings.hoursLabel)}
          <input type="number" min={1} max={settings.maxHours} step={1} required value={hours} disabled={busy}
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
