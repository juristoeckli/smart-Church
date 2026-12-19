import { useRef, useState } from "react";
import type { ServicePosition } from "@smart-church/contracts";
import { ServicePositionResponse, UndoDutyResponseButton } from "../../ServicePositionResponse";

export function CalendarDutyResponse({ position, slot, eventId, headers, csrfToken, onSaved }: {
  position: ServicePosition; slot: number; eventId: string; headers: Record<string,string>;
  csrfToken: string; onSaved: () => void;
}) {
  const pending = useRef(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  async function submit(body: object, undo = false) {
    if (pending.current) return false;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      const url = "/api/events/" + encodeURIComponent(eventId) + "/positions/" + slot + "/response";
      const result = await fetch(url + (undo ? "/undo" : ""), {
        method: undo ? "POST" : "PUT",
        headers: { ...headers, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      if (!result.ok) {
        const problem = await result.json().catch(() => null);
        throw new Error(problem?.error || "Could not save response.");
      }
      onSaved();
      return true;
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save response.");
      return false;
    } finally {
      setBusy(false);
      pending.current = false;
    }
  }
  if (!position.canRespond || position.churchToolsManaged) return null;
  return <fieldset disabled={busy} aria-label={"My response for " + position.name}>
    <ServicePositionResponse position={position} onChange={(status,note) => submit({
      status, expectedPositionName: position.name,
      ...(note ? { [status === "accepted" ? "confirmationComment" : "declineReason"]: note } : {}),
    })} />
    {position.responseUndo && <UndoDutyResponseButton undo={position.responseUndo}
      onUndo={async responseId => { await submit({ responseId },true); }} />}
    {error && <p role="alert">{error}</p>}
  </fieldset>;
}
