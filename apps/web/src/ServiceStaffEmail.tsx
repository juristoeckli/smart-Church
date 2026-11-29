import { useState } from "react";
import type { Contact, ServiceEvent } from "@smart-church/contracts";

type Preview = { emailEligibleCount: number; emailConfigured: boolean; sampleEmail: { subject: string; text: string } };

export function ServiceStaffEmail({ event, contacts, departmentId, csrfToken }: {
  event: ServiceEvent; contacts: Contact[]; departmentId: string; csrfToken: string;
}) {
  const assigned = new Set((event.positions ?? []).flatMap(role => role.contactId && role.responseStatus !== "declined" ? [role.contactId] : []));
  const recipients = contacts.filter(person => assigned.has(person.id) && !person.archivedAt);
  const [selected, setSelected] = useState<string[]>([]);
  const [title, setTitle] = useState(() => event.title.slice(0, 120));
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const personIds = recipients.filter(person => selected.includes(person.id)).map(person => person.id);
  const recipientKey = personIds.join(",");
  const [previewRecipientKey, setPreviewRecipientKey] = useState("");
  const confirmedPreview = previewRecipientKey === recipientKey ? preview : undefined;

  async function submit(send: boolean) {
    if (busy || !personIds.length || !title.trim() || !body.trim() ||
      (send && (!confirmedPreview?.emailConfigured || !confirmedPreview.emailEligibleCount))) return;
    setBusy(true);
    setError("");
    setStatus("");
    try {
      const response = await fetch("/api/modules/notifications/announcements" + (send ? "" : "/preview"), {
        method: "POST",
        headers: { "content-type": "application/json", "x-csrf-token": csrfToken, "x-department-id": departmentId },
        body: JSON.stringify({ title: title.trim(), body: body.trim(), audience: "people", groupIds: [], personIds }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "Could not prepare staff email.");
      if (send) {
        setPreview(undefined);
        setSelected([]);
        setBody("");
        setStatus("Emails queued: " + result.emailQueuedCount + ".");
      } else {
        setPreview(result as Preview);
        setPreviewRecipientKey(recipientKey);
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "Could not prepare staff email.");
    } finally { setBusy(false); }
  }

  if (!recipients.length) return null;
  return <details className="event-details-section">
    <summary>Email assigned staff</summary>
    <form onSubmit={event => { event.preventDefault(); void submit(false); }}>
      <fieldset disabled={busy}>
        <legend>Recipients</legend>
        {recipients.map(person => <label key={person.id}>
          <input type="checkbox" checked={selected.includes(person.id)} onChange={event => {
            const checked = event.target.checked;
            setSelected(current => checked ? [...current, person.id] : current.filter(id => id !== person.id));
            setPreview(undefined);
          }} /> {person.firstName} {person.lastName}
        </label>)}
        <label>Subject<input required maxLength={120} value={title} onChange={event => { setTitle(event.target.value); setPreview(undefined); }} /></label>
        <label>Message<textarea required maxLength={2000} value={body} onChange={event => { setBody(event.target.value); setPreview(undefined); }} /></label>
      </fieldset>
      <button className="button button-secondary" type="submit" disabled={busy || !personIds.length || !title.trim() || !body.trim()}>Preview email</button>
      {confirmedPreview && <section aria-label="Email preview">
        <p>{confirmedPreview.emailConfigured
          ? confirmedPreview.emailEligibleCount + " of " + personIds.length + " selected staff can receive email."
          : "Email delivery is unavailable for this location."}</p>
        <strong>{confirmedPreview.sampleEmail.subject}</strong>
        <p style={{ whiteSpace: "pre-wrap" }}>{confirmedPreview.sampleEmail.text}</p>
        <button className="button button-primary" type="button" disabled={busy || !confirmedPreview.emailConfigured || !confirmedPreview.emailEligibleCount}
          onClick={() => void submit(true)}>Queue email</button>
      </section>}
    </form>
    {error && <p role="alert">{error}</p>}
    {status && <p role="status">{status}</p>}
  </details>;
}
