import { useEffect, useState } from "react";
import { EventChatInvitations } from "./EventChatInvitations";

type EventChat = { id: string | null; active: boolean; canManage: boolean };

export function ServiceEventChat({ departmentId, eventId, csrfToken, canInvite, onOpen }: {
  departmentId: string;
  eventId: string;
  csrfToken: string;
  onOpen: (conversationId: string) => void;
  canInvite?: boolean;
}) {
  const [chat, setChat] = useState<EventChat | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);
  const [retry, setRetry] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [saveError, setSaveError] = useState("");
  const endpoint = "/api/modules/chat/events/" + encodeURIComponent(eventId) + "/conversation";

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setLoadError("");
    void fetch(endpoint, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      if ([401, 403, 404].includes(response.status)) return null;
      if (!response.ok) throw new Error();
      return await response.json() as EventChat;
    }).then((result) => {
      if (!controller.signal.aborted) setChat(result);
    }).catch(() => {
      if (!controller.signal.aborted) setLoadError("Could not load event chat.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [departmentId, endpoint, retry]);

  async function setActive(active: boolean) {
    setBusy(true);
    setSaveError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ active }),
      });
      if (!response.ok) throw new Error();
      setChat(await response.json() as EventChat);
      setConfirmDeactivate(false);
    } catch {
      setSaveError(active ? "Could not activate event chat." : "Could not deactivate event chat.");
    } finally {
      setBusy(false);
    }
  }

  if (!loading && !loadError && !chat?.canManage && !(chat?.active && chat.id)) return null;
  return <section className="event-details-section" aria-label="Event chat">
    <h3>Event chat</h3>
    {loading ? <p role="status">Loading event chat…</p> : loadError ? <>
      <p role="alert">{loadError}</p>
      <button className="button button-secondary" type="button" onClick={() => setRetry((attempt) => attempt + 1)}>Retry</button>
    </> : chat && <>
      {chat.canManage && <p>{chat.active ? "Chat is active for eligible event staff." : "Activate chat to give eligible event staff a room for this event."}</p>}
      {confirmDeactivate && <p>Deactivate this room? Its conversation history will be kept.</p>}
      <div className="form-actions">
        {chat.active && chat.id && !confirmDeactivate && <button className="button button-secondary" type="button" disabled={busy}
          onClick={() => { if (chat.id) onOpen(chat.id); }}>Open in Chat</button>}
        {chat.canManage && (confirmDeactivate ? <>
          <button className="button button-secondary" type="button" disabled={busy} onClick={() => void setActive(false)}>Confirm deactivation</button>
          <button className="button button-quiet" type="button" disabled={busy} onClick={() => { setConfirmDeactivate(false); setSaveError(""); }}>Cancel</button>
        </> : <button className="button button-secondary" type="button" disabled={busy}
          onClick={() => { if (chat.active) setConfirmDeactivate(true); else void setActive(true); }}>
          {chat.active ? "Deactivate event chat" : "Activate event chat"}
        </button>)}
      </div>
      {saveError && <p role="alert">{saveError}</p>}
      {chat.active && canInvite && <EventChatInvitations departmentId={departmentId} eventId={eventId} csrfToken={csrfToken} />}
    </>}
  </section>;
}
