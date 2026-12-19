import { useEffect, useState, type FormEvent } from "react";

const dutyEmailSettings = {
  unanswered: {
    path: "/api/modules/notifications/duty-request-reminder-settings",
    field: "delayHours",
    mode: "optionalHours",
    maxHours: 720,
    title: "Unanswered duty request email",
    help: "Send volunteers one email reminder if their duty request is still unanswered after the selected delay.",
    hoursLabel: "Wait time in hours",
  },
  confirmed: {
    path: "/api/modules/notifications/confirmed-duty-reminder-settings",
    field: "leadHours",
    mode: "requiredHours",
    maxHours: 168,
    title: "Confirmed duty reminder email",
    help: "Set how far ahead of the event to email volunteers who confirmed their duty and enabled reminders.",
    hoursLabel: "Hours before the event",
  },
  decline: {
    path: "/api/modules/notifications/duty-decline-peer-email-settings",
    field: "enabled",
    mode: "toggle",
    title: "Email volunteers when a duty is declined",
    help: "Other volunteers assigned to the same event can receive an email when a duty is declined, according to their notification preferences.",
  },
} as const;

type DutyEmailSetting = (typeof dutyEmailSettings)[keyof typeof dutyEmailSettings];

async function readSetting(response: Response, settings: DutyEmailSetting) {
  if (!response.ok) throw new Error();
  const value: unknown = (await response.json())[settings.field];
  if (settings.mode === "toggle") {
    if (typeof value !== "boolean") throw new Error();
    return value;
  }
  if (value === null && settings.mode === "optionalHours") return null;
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > settings.maxHours) throw new Error();
  return value;
}

export function DutyEmailSettings({ departmentId, csrfToken, t, kind }: {
  departmentId: string;
  csrfToken: string;
  t: (key: string) => string;
  kind: keyof typeof dutyEmailSettings;
}) {
  const settings = dutyEmailSettings[kind];
  const [open, setOpen] = useState(false);
  const [savedValue, setSavedValue] = useState<boolean | number | null>();
  const [enabled, setEnabled] = useState(false);
  const [hours, setHours] = useState("");
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!open || savedValue !== undefined) return;
    const controller = new AbortController();
    setError("");
    void fetch(settings.path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        const value = await readSetting(response, settings);
        if (controller.signal.aborted) return;
        setSavedValue(value);
        setEnabled(value !== null && value !== false);
        setHours(typeof value === "number" ? String(value) : "");
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load duty email settings.");
      });
    return () => controller.abort();
  }, [departmentId, open, retry, savedValue, settings]);

  const loaded = savedValue !== undefined;
  const selectedValue = settings.mode === "toggle" ? enabled
    : settings.mode === "optionalHours" && !enabled ? null : Number(hours);
  const valid = settings.mode === "toggle" || selectedValue === null
    || typeof selectedValue === "number" && Number.isInteger(selectedValue) && selectedValue >= 1 && selectedValue <= settings.maxHours;
  const changed = loaded && selectedValue !== savedValue;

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
        body: JSON.stringify({ [settings.field]: selectedValue }),
      });
      setSavedValue(await readSetting(response, settings));
      setSaved(true);
    } catch {
      setError("Could not save duty email settings.");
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
        {settings.mode !== "requiredHours" && <label className="system-notification-toggle">
          <input type="checkbox" checked={enabled} disabled={busy} onChange={event => { setEnabled(event.target.checked); setSaved(false); }} />
          <span>{t(settings.mode === "toggle" ? "Send duty decline emails" : "Send a reminder email")}</span>
        </label>}
        {settings.mode !== "toggle" && (settings.mode === "requiredHours" || enabled) && <label>{t(settings.hoursLabel)}
          <input type="number" min={1} max={settings.maxHours} step={1} required value={hours} disabled={busy}
            onChange={event => { setHours(event.target.value); setSaved(false); }} />
        </label>}
        <div className="event-heading-actions"><button type="submit" className="button button-primary"
          disabled={busy || !valid || !changed}>{t("Save email settings")}</button></div>
      </form>}
      {saved && <p role="status">{t("Duty email settings saved.")}</p>}
      {error && <p role="alert">{t(error)}</p>}
    </div>}
  </details>;
}
