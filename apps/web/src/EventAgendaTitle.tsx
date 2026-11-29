import { useState, type FormEvent } from "react";
import type { ServiceEvent } from "@smart-church/contracts";
import { translate } from "./i18n";

export function EventAgendaTitle({ event, canRename, departmentId, csrfToken, onChanged, onConflict }: {
  event: Pick<ServiceEvent, "id" | "title" | "agendaTitle">;
  canRename: boolean;
  departmentId: string;
  csrfToken: string;
  onChanged: (title: string | null) => void;
  onConflict: () => void;
}) {
  const [draft, setDraft] = useState<{ title: string; expectedTitle: string | null }>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function save(submit: FormEvent) {
    submit.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/events/${event.id}/agenda-title`, {
        method: "PUT",
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ title: draft.title.trim() || null, expectedTitle: draft.expectedTitle }),
      });
      const result = await response.json() as { title?: string | null; error?: string };
      if (!response.ok || result.title === undefined) {
        if (response.status === 409) onConflict();
        throw new Error(result.error ?? translate("events.agendaTitleFailed"));
      }
      onChanged(result.title);
      setDraft(undefined);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : translate("events.agendaTitleFailed"));
    } finally { setSaving(false); }
  }

  return <div className="event-agenda-title">
    <h3>{event.agendaTitle ?? translate("events.timePlan")}</h3>
    {canRename && !draft && <button type="button" className="button button-secondary" onClick={() => {
      setDraft({ title: event.agendaTitle ?? "", expectedTitle: event.agendaTitle ?? null });
      setError("");
    }}>{translate("events.agendaRename")}</button>}
    {canRename && draft && <form onSubmit={submit => void save(submit)}>
      <label>{translate("events.agendaTitle")}<input maxLength={160} placeholder={event.title}
        value={draft.title} onChange={event => setDraft({ ...draft, title: event.target.value })} /></label>
      <p>{translate("events.agendaTitleDefault")}</p>
      <div className="form-actions">
        <button className="button button-secondary" type="button" disabled={saving}
          onClick={() => { setDraft(undefined); setError(""); }}>{translate("events.cancel")}</button>
        <button className="button button-primary" type="submit" disabled={saving}>{translate("events.saveChanges")}</button>
      </div>
      {error && <p role="alert" className="user-access-feedback user-access-feedback-error">{error}</p>}
    </form>}
  </div>;
}
