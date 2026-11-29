import { useEffect, useState, type FormEvent } from "react";

type Recipient = { id: string; name: string; email: string };

export function EventChatInvitations({ departmentId, eventId, csrfToken }: {
  departmentId: string;
  eventId: string;
  csrfToken: string;
}) {
  const url = "/api/events/" + encodeURIComponent(eventId) + "/chat-invitations";
  const [opened, setOpened] = useState(false);
  const [recipients, setRecipients] = useState<Recipient[]>();
  const [selectedId, setSelectedId] = useState("");
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [setupLink, setSetupLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const selected = recipients?.find(person => person.id === selectedId);

  useEffect(() => {
    if (!opened) return;
    const controller = new AbortController();
    setError("");
    setRecipients(undefined);
    void fetch(url, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const value = await response.json() as { recipients?: Recipient[]; error?: string };
        if (!response.ok || !value.recipients) throw new Error(value.error ?? "Could not load invitation recipients.");
        if (!controller.signal.aborted) setRecipients(value.recipients);
      }).catch(error => {
        if (!controller.signal.aborted) setError(error instanceof Error ? error.message : "Could not load invitation recipients.");
      });
    return () => controller.abort();
  }, [departmentId, opened, revision, url]);

  async function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    setSetupLink("");
    try {
      const response = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ contactId: selected.id, expectedEmail: selected.email, username: username.trim() }),
      });
      const result = await response.json() as { delivered?: boolean; setupLink?: string; error?: string };
      if (!response.ok) throw new Error(result.error ?? "Could not send the invitation.");
      setSetupLink(result.setupLink ?? "");
      setNotice(result.delivered ? "Account created and invitation sent." : "Account created. Email delivery failed. Copy the setup link to share it privately.");
      setSelectedId("");
      setUsername("");
      setRevision(current => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not send the invitation.");
    } finally {
      setBusy(false);
    }
  }

  return <details onToggle={event => { if (event.currentTarget.open) setOpened(true); }}>
    <summary>Invite assigned staff</summary>
    {opened && !recipients && !error && <p role="status">Loading invitation recipients…</p>}
    {error && <p role="alert">{error}</p>}
    {error && <button type="button" className="button button-secondary" disabled={busy}
      onClick={() => setRevision(current => current + 1)}>Refresh recipients</button>}
    {recipients && !recipients.length && <p>No eligible assigned volunteers need an account.</p>}
    {Boolean(recipients?.length) && <form onSubmit={event => void invite(event)}>
      <label>Assigned volunteer<select required value={selectedId} disabled={busy} onChange={event => setSelectedId(event.currentTarget.value)}>
        <option value="">Select a volunteer</option>
        {recipients?.map(person => <option key={person.id} value={person.id}>{person.name} · {person.email}</option>)}
      </select></label>
      <label>Username<input required pattern="[A-Za-z0-9][A-Za-z0-9._\-]{2,31}" minLength={3} maxLength={32}
        value={username} disabled={busy} onChange={event => setUsername(event.currentTarget.value)} /></label>
      <button className="button button-secondary" type="submit" disabled={busy || !selected}>
        {busy ? "Sending…" : "Create account and email invitation"}
      </button>
    </form>}
    {notice && <p role="status">{notice}</p>}
    {setupLink && <label>Setup link<input readOnly value={setupLink} onFocus={event => event.currentTarget.select()} /></label>}
  </details>;
}
