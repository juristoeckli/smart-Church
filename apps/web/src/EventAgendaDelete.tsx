import { useEffect, useRef, useState } from "react";
import { translate } from "./i18n";

export function EventAgendaDelete({ eventId, departmentId, csrfToken, onDeleted, onConflict }: {
  eventId: string;
  departmentId: string;
  csrfToken: string;
  onDeleted: () => void;
  onConflict: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => () => request.current?.abort(), []);

  async function remove() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setError("");
    const headers = { "x-department-id": departmentId };
    try {
      const base = `/api/events/${eventId}/agenda`;
      const response = await fetch(base + "-delete-preview", { headers, cache: "no-store", signal: controller.signal });
      const preview = await response.json() as { revision?: string; itemCount?: number; linkedEventCount?: number; error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok || !preview.revision || preview.itemCount === undefined || preview.linkedEventCount === undefined) {
        if (response.status === 409) onConflict();
        throw new Error(preview.error ?? translate("events.agendaDeleteFailed"));
      }
      const confirm = [
        translate("events.agendaDeleteConfirm"),
        translate("events.agendaDeleteItems").replace("{count}", String(preview.itemCount)),
        preview.linkedEventCount ? translate("events.agendaDeleteLinked").replace("{count}", String(preview.linkedEventCount)) : "",
      ].filter(Boolean).join("\n");
      if (!window.confirm(confirm)) return;
      const deleted = await fetch(base, {
        method: "DELETE",
        headers: { ...headers, "content-type": "application/json", "x-csrf-token": csrfToken },
        body: JSON.stringify({ expectedRevision: preview.revision }),
        signal: controller.signal,
      });
      const result = await deleted.json() as { deleted?: boolean; error?: string };
      if (controller.signal.aborted) return;
      if (!deleted.ok || !result.deleted) {
        if (deleted.status === 409) onConflict();
        throw new Error(result.error ?? translate("events.agendaDeleteFailed"));
      }
      onDeleted();
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : translate("events.agendaDeleteFailed"));
    } finally {
      if (!controller.signal.aborted) setBusy(false);
      request.current = null;
    }
  }

  return <>
    <button className="button button-secondary" type="button" disabled={busy} onClick={() => void remove()}>
      {translate("events.agendaDelete")}
    </button>
    {error && <p role="alert" className="user-access-feedback user-access-feedback-error">{error}</p>}
  </>;
}
