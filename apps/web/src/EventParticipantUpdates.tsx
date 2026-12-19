import { useEffect, useRef, useState, type FormEvent } from "react";
import { formatUserDate } from "./date-format";
import { translate } from "./i18n";

type Audience = "registered" | "waitlisted" | "both";
type Preview = { recipientCount: number; emailConfigured: boolean; previewToken: string };
type Update = { id: string; subject: string; audience: Audience; createdAt: string;
  recipientCount: number; sent: number; skipped: number; uncertain: number; pending: number };
const audienceLabel = {
  registered: "events.participantUpdateRegistered", waitlisted: "events.participantUpdateWaitlisted", both: "events.participantUpdateBoth",
} as const;

export function EventParticipantUpdates({ eventId, departmentId, csrfToken }: {
  eventId: string; departmentId: string; csrfToken: string;
}) {
  const [open, setOpen] = useState(false);
  const [audience, setAudience] = useState<Audience>("registered");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<(Preview & { key: string })>();
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [updates, setUpdates] = useState<Update[]>([]);
  const [historyError, setHistoryError] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyRevision, setHistoryRevision] = useState(0);
  const pending = useRef<AbortController | null>(null);
  const path = "/api/events/" + encodeURIComponent(eventId) + "/participant-updates";
  const draft = { audience, subject: subject.trim(), body: body.trim() };
  const key = JSON.stringify(draft);
  const ready = Boolean(csrfToken && draft.subject && draft.body);
  const prepared = preview?.key === key ? preview : undefined;

  useEffect(() => () => { pending.current?.abort(); pending.current = null; }, [departmentId, path]);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    setHistoryLoading(true);
    setHistoryError(false);
    void fetch(path, { headers: { "x-department-id": departmentId }, signal: controller.signal }).then(async response => {
      const result = await response.json() as { updates?: Update[] };
      if (!response.ok || !Array.isArray(result.updates)) throw new Error();
      if (!controller.signal.aborted) setUpdates(result.updates);
    }).catch(() => {
      if (!controller.signal.aborted) setHistoryError(true);
    }).finally(() => {
      if (!controller.signal.aborted) setHistoryLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, historyRevision, open, path]);

  function resetMessages() {
    setPreview(undefined);
    setError("");
    setStatus("");
  }

  async function request(send: boolean) {
    if (!ready || pending.current || (send && (!prepared?.emailConfigured || !prepared.previewToken || !prepared.recipientCount))) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch(path + (send ? "" : "/preview"), {
        method: "POST", signal: controller.signal,
        headers: { "Content-Type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify(send && prepared ? { ...draft, previewToken: prepared.previewToken } : draft),
      });
      const result = await response.json() as (Preview | { id: string; recipientCount: number }) & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (send && response.status === 409) setPreview(undefined);
        throw new Error(result.error ?? translate("events.participantUpdateFailed"));
      }
      if (send && "id" in result) {
        setStatus(translate("events.participantUpdateQueued").replace("{count}", String(result.recipientCount)));
        setPreview(undefined);
        setSubject("");
        setBody("");
        setHistoryRevision(value => value + 1);
      } else if (!send && "previewToken" in result) {
        setPreview({ ...result, key });
      } else throw new Error(translate("events.participantUpdateFailed"));
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error && cause.message ? cause.message : translate("events.participantUpdateFailed"));
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void request(false);
  }

  return <details className="event-details-section event-participant-updates" onToggle={event => setOpen(event.currentTarget.open)}>
    <summary>{translate("events.participantUpdateTitle")}</summary>
    {open && <>
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <label>{translate("events.participantUpdateAudience")}<select value={audience} onChange={event => {
            setAudience(event.currentTarget.value as Audience); resetMessages();
          }}>
            {(Object.keys(audienceLabel) as Audience[]).map(value => <option key={value} value={value}>{translate(audienceLabel[value])}</option>)}
          </select></label>
          <label>{translate("events.participantUpdateSubject")}<input required maxLength={120} value={subject} onChange={event => {
            setSubject(event.currentTarget.value); resetMessages();
          }} /></label>
          <label>{translate("events.participantUpdateMessage")}<textarea required maxLength={2000} rows={4} value={body} onChange={event => {
            setBody(event.currentTarget.value); resetMessages();
          }} /></label>
        </fieldset>
        <button className="button button-secondary" type="submit" disabled={!ready || busy}>{translate("events.participantUpdatePreview")}</button>
        {prepared && <section className="event-participant-preview" aria-label={translate("events.participantUpdatePreview")}>
          <h4>{draft.subject}</h4>
          <p>{draft.body}</p>
          <p role="status">{prepared.emailConfigured ?
            translate("events.participantUpdateRecipients").replace("{count}", String(prepared.recipientCount))
            : translate("events.participantUpdateNoEmail")}</p>
          <button className="button button-primary" type="button"
            disabled={busy || !prepared.emailConfigured || !prepared.recipientCount || !prepared.previewToken}
            onClick={() => void request(true)}>{translate("events.participantUpdateQueue")}</button>
        </section>}
      </form>
      {status && <p role="status">{status}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="event-participant-history-heading">
        <h3>{translate("events.participantUpdateHistory")}</h3>
        <button className="button button-secondary" type="button" disabled={historyLoading}
          onClick={() => setHistoryRevision(value => value + 1)}>{translate("events.participantUpdateRefresh")}</button>
      </div>
      {historyError && <p role="alert">{translate("events.participantUpdateHistoryFailed")}</p>}
      {!historyLoading && !historyError && !updates.length && <p>{translate("events.participantUpdateNoHistory")}</p>}
      {updates.length > 0 && <ul>{updates.map(update => <li key={update.id}>
        <div>
          <strong>{update.subject}</strong>
          <span>{translate(audienceLabel[update.audience])} · <time dateTime={update.createdAt}>{formatUserDate(update.createdAt, true)}</time></span>
          <span>{translate("events.participantUpdateCounts")
            .replace("{sent}", String(update.sent)).replace("{pending}", String(update.pending))
            .replace("{skipped}", String(update.skipped)).replace("{uncertain}", String(update.uncertain))}</span>
        </div>
      </li>)}</ul>}
    </>}
  </details>;
}
