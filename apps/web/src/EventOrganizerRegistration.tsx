import { useEffect, useRef, useState, type FormEvent } from "react";
import type { EventRegistration, RegistrationQuestion } from "@smart-church/contracts";
import { RegistrationAnswers, readRegistrationAnswers } from "./EventRegistrationAnswers";
import { translate } from "./i18n";

type Questions = { revision: string | null; questions: RegistrationQuestion[] };
type Result = { registrations: EventRegistration[]; registeredCount: number; promotedIds?: string[] };

export function EventOrganizerRegistration({ eventId, departmentId, csrfToken, onRegistered }: {
  eventId: string;
  departmentId: string;
  csrfToken: string;
  onRegistered: (result: Result) => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<Questions>();
  const [guests, setGuests] = useState<number[]>([]);
  const nextGuest = useRef(1);
  const pending = useRef<AbortController | null>(null);
  const [reload, setReload] = useState(0);
  const [loading, setLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [formError, setFormError] = useState("");
  const [error, setError] = useState("");
  const [stale, setStale] = useState(false);
  const [notice, setNotice] = useState("");
  const path = "/api/events/" + encodeURIComponent(eventId);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setLoading(true);
    setFormError("");
    void fetch(path + "/registration-form", {
      headers: { "x-department-id": departmentId }, signal: controller.signal, cache: "no-store",
    }).then(async response => {
      const result = await response.json() as Partial<Questions> & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || !Array.isArray(result.questions) || (result.revision !== null && typeof result.revision !== "string")) {
        setFormError(result.error ?? translate("events.organizerRegistrationLoadFailed"));
        return;
      }
      setForm({ questions: result.questions, revision: result.revision });
      setStale(false);
    }).catch(() => {
      if (!controller.signal.aborted) setFormError(translate("events.organizerRegistrationLoadFailed"));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, open, path, reload]);

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [departmentId, path]);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!form || stale || formError || loading || !csrfToken || pending.current) return;
    const element = event.currentTarget;
    const values = new FormData(element);
    const controller = new AbortController();
    pending.current = controller;
    setSending(true);
    setNotice("");
    setError("");
    const answers = (prefix: string) => form.revision === null ? {} : { answers: readRegistrationAnswers(values, form.questions, prefix) };
    const names = (prefix: string) => ({
      firstName: String(values.get(prefix + "firstName") ?? "").trim(),
      lastName: String(values.get(prefix + "lastName") ?? "").trim(),
    });
    const guestSeats = guests.map(key => ({ ...names("guest-" + key + "-"), ...answers("guest-" + key + "-") }));
    try {
      const response = await fetch(path + "/registrations", {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        signal: controller.signal,
        body: JSON.stringify({
          ...names("primary-"), email: String(values.get("email") ?? "").trim(),
          ...(form.revision === null ? {} : { formRevision: form.revision, ...answers("primary-") }),
          ...(guestSeats.length ? { guests: guestSeats } : {}),
        }),
      });
      const result = await response.json() as Partial<Result> & { error?: string; code?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || !result.registrations?.length || typeof result.registeredCount !== "number") {
        if (response.status === 409 && (result.code === "form-changed" || result.error?.startsWith("The signup questions changed."))) {
          setStale(true);
        }
        setError(result.code === "capacity-full"
          ? translate("events.organizerRegistrationCapacityFull")
          : result.error ?? translate("events.organizerRegistrationFailed"));
        return;
      }
      onRegistered({ registrations: result.registrations, registeredCount: result.registeredCount, promotedIds: result.promotedIds });
      element.reset();
      setGuests([]);
      setNotice(translate(result.registrations[0].status === "waitlisted"
        ? "events.organizerRegistrationWaitlisted" : "events.organizerRegistrationRegistered")
        .replace("{count}", String(result.registrations.length)));
    } catch {
      if (!controller.signal.aborted) setError(translate("events.organizerRegistrationFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setSending(false);
      }
    }
  }

  function personFields(prefix: string) {
    return <div className="form-row">
      <label>{translate("events.organizerRegistrationFirstName")}<input name={prefix + "firstName"} required maxLength={80} /></label>
      <label>{translate("events.organizerRegistrationLastName")}<input name={prefix + "lastName"} required maxLength={80} /></label>
    </div>;
  }

  return <details className="event-organizer-registration" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{translate("events.organizerRegistrationTitle")}</summary>
    <p>{translate("events.organizerRegistrationHelp")}</p>
    {loading && <p role="status">{translate("events.organizerRegistrationLoading")}</p>}
    {formError && <p role="alert">{formError}</p>}
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {(stale || formError) && <button className="button button-secondary" type="button" disabled={loading || sending}
      onClick={() => { setError(""); setReload(value => value + 1); }}>{translate("events.organizerRegistrationReload")}</button>}
    {form && <form onSubmit={event => void register(event)} autoComplete="off">
      <fieldset disabled={sending || loading || !csrfToken || Boolean(formError)}>
        {personFields("primary-")}
        <label>{translate("events.organizerRegistrationEmail")}<input type="email" name="email" maxLength={254} required /></label>
        <RegistrationAnswers questions={form.questions} prefix="primary-" key={form.revision ?? "empty"} />
        {guests.map((key, index) => <fieldset key={key}>
          <legend>{translate("events.organizerRegistrationGuest").replace("{count}", String(index + 1))}</legend>
          {personFields("guest-" + key + "-")}
          <RegistrationAnswers questions={form.questions} prefix={"guest-" + key + "-"} key={form.revision ?? "empty"} />
          <button className="button button-secondary" type="button" onClick={() => setGuests(current => current.filter(value => value !== key))}>
            {translate("events.organizerRegistrationRemoveAttendee")}
          </button>
        </fieldset>)}
        <div className="form-actions">
          {guests.length < 9 && <button className="button button-secondary" type="button" onClick={() => {
            const key = nextGuest.current++;
            setGuests(current => current.length < 9 ? [...current, key] : current);
          }}>{translate("events.organizerRegistrationAddAttendee")}</button>}
          <button className="button button-primary" type="submit" disabled={stale}>
            {translate(sending ? "events.organizerRegistrationSubmitting" : "events.organizerRegistrationSubmit")}
          </button>
        </div>
      </fieldset>
    </form>}
  </details>;
}
