import { useEffect, useRef, useState, type FormEvent } from "react";
import type { EventRegistrationWaitlistMode } from "@smart-church/contracts";
import { translate } from "./i18n";

type Window = { opensAt: string | null; closesAt: string | null; timeZone: string; version: string; waitlistMode?: EventRegistrationWaitlistMode; registeredCount?: number };

export function EventRegistrationWindow({ eventId, departmentId, csrfToken, onSaved }: {
  eventId: string; departmentId: string; csrfToken: string;
  onSaved: (value: { waitlistMode: EventRegistrationWaitlistMode; registeredCount?: number }) => void;
}) {
  const [open, setOpen] = useState(false);
  const [saved, setSaved] = useState<Window>();
  const [opensAt, setOpensAt] = useState("");
  const [closesAt, setClosesAt] = useState("");
  const [waitlistMode, setWaitlistMode] = useState<EventRegistrationWaitlistMode>("manual");
  const [reload, setReload] = useState(0);
  const [saving, setSaving] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const pending = useRef<AbortController | null>(null);
  const path = "/api/events/" + encodeURIComponent(eventId) + "/registration-window";

  function apply(value: Window) {
    setSaved(value);
    setOpensAt(value.opensAt ?? "");
    setClosesAt(value.closesAt ?? "");
    setWaitlistMode(value.waitlistMode ?? "manual");
  }

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setSaved(undefined);
    setConflict(false);
    setError("");
    setNotice("");
    void fetch(path, { headers: { "x-department-id": departmentId }, signal: controller.signal }).then(async response => {
      const result = await response.json() as Window & { error?: string };
      if (!response.ok || typeof result.version !== "string") throw new Error(result.error ?? translate("events.registrationWindowLoadFailed"));
      if (!controller.signal.aborted) apply(result);
    }).catch(cause => {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.registrationWindowLoadFailed"));
    });
    return () => controller.abort();
  }, [departmentId, open, path, reload]);

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [departmentId, path]);

  const changed = Boolean(saved && (opensAt !== (saved.opensAt ?? "") || closesAt !== (saved.closesAt ?? "") || waitlistMode !== (saved.waitlistMode ?? "manual")));
  const validOrder = !opensAt || !closesAt || opensAt < closesAt;

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || !validOrder || !saved || conflict || !csrfToken || pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(path, {
        method: "PUT", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ opensAt: opensAt || null, closesAt: closesAt || null, waitlistMode, expectedVersion: saved.version }),
      });
      const result = await response.json() as Window & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || typeof result.version !== "string") {
        if (response.status === 409) setConflict(true);
        throw new Error(result.error ?? translate("events.registrationWindowSaveFailed"));
      }
      apply(result);
      onSaved({ waitlistMode: result.waitlistMode ?? waitlistMode, registeredCount: result.registeredCount });
      setNotice(translate("events.registrationWindowSaved"));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.registrationWindowSaveFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setSaving(false);
      }
    }
  }

  return <details className="event-details-section event-registration-window" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{translate("events.registrationWindowTitle")}</summary>
    {open && <>
      {!saved && !error && <p role="status">{translate("events.registrationWindowLoading")}</p>}
      {saved && <form onSubmit={event => void save(event)}>
        <p>{translate("events.registrationWindowHelp").replace("{timeZone}", saved.timeZone)}</p>
        <fieldset className="form-row" disabled={saving}>
          <label>{translate("events.registrationWindowOpens")}<input type="datetime-local" value={opensAt}
            onChange={event => { setOpensAt(event.currentTarget.value); setNotice(""); }} /></label>
          <label>{translate("events.registrationWindowCloses")}<input type="datetime-local" value={closesAt}
            onChange={event => { setClosesAt(event.currentTarget.value); setNotice(""); }} /></label>
        </fieldset>
        <label>{translate("events.registrationWaitlistMode")}
          <select value={waitlistMode} disabled={saving} aria-describedby="event-waitlist-mode-help"
            onChange={event => { setWaitlistMode(event.currentTarget.value as EventRegistrationWaitlistMode); setNotice(""); }}>
            <option value="manual">{translate("events.registrationWaitlistManual")}</option>
            <option value="automatic">{translate("events.registrationWaitlistAutomatic")}</option>
            <option value="disabled">{translate("events.registrationWaitlistDisabled")}</option>
          </select>
        </label>
        <p id="event-waitlist-mode-help">{translate("events.registrationWaitlistHelp")}</p>
        {!validOrder && <p role="status">{translate("events.registrationWindowOrder")}</p>}
        <button className="button button-secondary" type="submit" disabled={!changed || !validOrder || conflict || saving || !csrfToken}>
          {translate("events.registrationWindowSave")}
        </button>
      </form>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      {(conflict || error && !saved) && <button className="button button-secondary" type="button"
        onClick={() => setReload(value => value + 1)}>{translate("events.registrationWindowReload")}</button>}
    </>}
  </details>;
}
