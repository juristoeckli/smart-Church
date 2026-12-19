import { useState } from "react";
import type { ServicePlanTemplate } from "@smart-church/contracts";
import { translate } from "./i18n";
import { useAgendaTemplateCalendars } from "./service-plan-template-metadata";

type Draft = Omit<ServicePlanTemplate, "id" | "revision">;
type Replacement = { target: ServicePlanTemplate; draft: Draft };
const endpoint = "/api/service-plan-templates";
const nameKey = (name: string) => name.trim().toLowerCase();

export function SaveEventDraftTemplate({ departmentId, csrfToken, buildDraft, onSaved }: {
  departmentId: string;
  csrfToken: string;
  buildDraft: (form: HTMLFormElement, name: string, calendarId: string | null) => Draft;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [calendarId, setCalendarId] = useState("");
  const [busy, setBusy] = useState(false);
  const [replacement, setReplacement] = useState<Replacement>();
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const calendars = useAgendaTemplateCalendars(departmentId, open);

  function resetReview() {
    setReplacement(undefined);
    setError("");
    setStatus("");
  }

  async function save(form: HTMLFormElement | null, confirm = false) {
    if (!form || !name.trim() || busy) return;
    const reviewed = replacement;
    setBusy(true);
    resetReview();
    try {
      const draft = buildDraft(form, name.trim(), calendarId || null);
      const headers = { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" };
      if (confirm) {
        if (!reviewed || JSON.stringify(reviewed.draft) !== JSON.stringify(draft)) {
          throw new Error(translate("events.templateDraftChanged"));
        }
      } else {
        const response = await fetch(endpoint, { headers, cache: "no-store" });
        const templates = await response.json() as ServicePlanTemplate[] | { error?: string };
        if (!response.ok || !Array.isArray(templates)) {
          throw new Error(!Array.isArray(templates) && templates.error ? templates.error : translate("events.templateDraftFailed"));
        }
        const matches = templates.filter(template => template.active && nameKey(template.name) === nameKey(draft.name)
          && (template.calendarId ?? null) === (draft.calendarId ?? null));
        if (matches.length > 1) throw new Error(translate("events.templateDraftAmbiguous"));
        const target = matches[0];
        if (target) {
          if (!target.revision) throw new Error(translate("events.templateDraftChanged"));
          setReplacement({ target, draft });
          return;
        }
      }
      const target = confirm ? reviewed?.target : undefined;
      const response = await fetch(target ? endpoint + "/" + encodeURIComponent(target.id) : endpoint, {
        method: target ? "PUT" : "POST", headers,
        body: JSON.stringify(target
          ? { ...draft, description: target.description, expectedRevision: target.revision }
          : { ...draft, createIfNameAvailable: true }),
      });
      const saved = await response.json() as ServicePlanTemplate | { error?: string };
      if (!response.ok || !("id" in saved)) {
        throw new Error("error" in saved && saved.error ? saved.error : translate("events.templateDraftFailed"));
      }
      onSaved();
      setStatus(translate("events.templateDraftSaved"));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : translate("events.templateDraftFailed"));
    } finally {
      setBusy(false);
    }
  }

  return <details className="event-template-draft" open={open} onToggle={event => {
    if (!busy) setOpen(event.currentTarget.open);
  }}>
    <summary>{translate("events.templateDraftTitle")}</summary>
    {open && <div className="event-template-draft-body">
      <label>{translate("events.templateName")}<input value={name} maxLength={160} disabled={busy}
        onChange={event => { setName(event.currentTarget.value); resetReview(); }}
        onKeyDown={event => { if (event.key === "Enter") event.preventDefault(); }} /></label>
      {!!calendars.calendars.length && <label>{translate("events.templateCalendar")}<select value={calendarId} disabled={busy}
        onChange={event => { setCalendarId(event.currentTarget.value); resetReview(); }}>
        <option value="">{translate("events.templateDraftNoCalendar")}</option>
        {calendars.calendars.map(calendar => <option key={calendar.id} value={calendar.id}>{calendar.name}</option>)}
      </select></label>}
      {calendars.failed && <p role="status">{translate("events.templateDraftCalendarsFailed")}</p>}
      {replacement && <p role="status">{translate("events.templateDraftConfirm").replace("{name}", replacement.target.name)}</p>}
      <div className="event-template-draft-actions">
        {replacement ? <>
          <button type="button" className="button button-secondary" disabled={busy} onClick={resetReview}>{translate("events.cancel")}</button>
          <button type="button" className="button button-primary" disabled={busy}
            onClick={event => void save(event.currentTarget.form, true)}>{translate("events.templateDraftReplace")}</button>
        </> : <button type="button" className="button button-secondary" disabled={!name.trim() || busy}
          onClick={event => void save(event.currentTarget.form)}>{translate("events.saveTemplate")}</button>}
      </div>
      {error && <p role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
    </div>}
  </details>;
}
