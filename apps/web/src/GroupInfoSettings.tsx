import { useEffect, useRef, useState, type FormEvent } from "react";
import type { GroupInfoAudience, GroupInfoField, GroupInfoFieldKind } from "./GroupInfoPanel";
import "./group-info.css";

const endpoint = "/api/groups/info-fields";
const typeLabels: Record<GroupInfoFieldKind, string> = {
  text: "Short text", multiline: "Long text", number: "Number", boolean: "Yes or no", date: "Date", datetime: "Date and time",
  select: "Single choice", multiselect: "Multiple choices", either_or: "Either-or choice",
};
const audienceLabels: Record<GroupInfoAudience, string> = {
  location: "Signed-in location members", members: "Active group members, leaders and managers", leaders: "Group leaders and managers", managers: "Group managers only",
};
const maxFields = 100;
const maxOptions = 100;
type OptionDraft = { key: string; id?: string; label: string };
type FieldDraft = { field?: GroupInfoField; label: string; kind: GroupInfoFieldKind; audience: GroupInfoAudience; position: string; options: OptionDraft[] };
type SettingsProps = { departmentId: string; accountId?: string; csrfToken: string; onChange: () => void };

function fieldDraft(field?: GroupInfoField): FieldDraft {
  return field ? {
    field, label: field.label, kind: field.kind, audience: field.audience, position: String(field.position),
    options: field.options.map(option => ({ ...option, key: option.id })),
  } : { label: "", kind: "text", audience: "managers", position: "", options: [] };
}

export function GroupInfoSettings(props: SettingsProps) {
  return <ScopedGroupInfoSettings key={`${props.departmentId}:${props.accountId ?? ""}`} {...props} />;
}

function ScopedGroupInfoSettings({ departmentId, csrfToken, onChange }: SettingsProps) {
  const [fields, setFields] = useState<GroupInfoField[] | null>(null);
  const [draft, setDraft] = useState<FieldDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [reloadVersion, setReloadVersion] = useState(0);
  const activeRequest = useRef<AbortController | null>(null);
  const writing = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    activeRequest.current = controller;
    const signal = controller.signal;
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, cache: "no-store", signal }).then(async response => {
      if (!response.ok) {
        if (!signal.aborted && reloadVersion > 0) setError("Could not reload group info fields.");
        return;
      }
      const result = await response.json() as { fields: GroupInfoField[] };
      if (!signal.aborted && Array.isArray(result.fields)) setFields(result.fields);
    }).catch(() => {
      if (!signal.aborted && reloadVersion > 0) setError("Could not reload group info fields.");
    });
    return () => controller.abort();
  }, [departmentId, reloadVersion]);

  async function write(field: GroupInfoField | undefined, changes: Record<string, unknown>, success: string) {
    const signal = activeRequest.current?.signal;
    if (!signal || signal.aborted || writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    setMessage("");

    try {
      const response = await fetch(field ? `${endpoint}/${encodeURIComponent(field.id)}` : endpoint, {
        method: field ? "PATCH" : "POST", signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(field ? { expectedRevision: field.revision, ...changes } : changes),
      });
      if (signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        setFields(null);
        setDraft(null);
        setError("Group info settings are unavailable.");
        return;
      }
      if (!response.ok) {
        const failure = await response.json().catch(() => null) as { error?: string } | null;
        if (!signal.aborted) setError(failure?.error ?? "Could not save the group info field.");
        return;
      }

      const { field: saved } = await response.json() as { field: GroupInfoField };
      if (signal.aborted) return;
      setFields(previous => [...(previous ?? []).filter(item => item.id !== saved.id), saved]
        .sort((a, b) => a.position - b.position || a.label.localeCompare(b.label) || a.id.localeCompare(b.id)));
      setDraft(null);
      setMessage(success);
      onChange();
    } catch {
      if (!signal.aborted) setError("Could not save the group info field.");
    } finally {
      writing.current = false;
      if (!signal.aborted) setBusy(false);
    }
  }

  function edit(field?: GroupInfoField) {
    setDraft(fieldDraft(field));
    setError("");
    setMessage("");
  }

  function reload() {
    setFields(null);
    setDraft(null);
    setError("");
    setMessage("");
    setReloadVersion(current => current + 1);
  }

  function moveChoice(index: number, offset: number) {
    setDraft(current => {
      if (!current) return current;
      const options = current.options.slice();
      const nextIndex = index + offset;
      [options[index], options[nextIndex]] = [options[nextIndex], options[index]];
      return { ...current, options };
    });
  }

  const expectsOptions = draft?.kind === "select" || draft?.kind === "multiselect" || draft?.kind === "either_or";
  const options = draft?.options.map(({ label, id }) => ({ label: label.trim(), ...(id ? { id } : {}) })) ?? [];
  const duplicateOptions = new Set(options.map(option => option.label.toLocaleLowerCase())).size !== options.length;
  const invalidOptions = expectsOptions && (!options.length || options.some(option => !option.label) || duplicateOptions);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.label.trim() || busy || invalidOptions) return;
    const { field, label, audience, kind, position } = draft;
    void write(field, {
      label: label.trim(), audience,
      ...(field ? { position: Number(position) } : { kind }),
      ...(expectsOptions ? { options } : {}),
    }, "Group info field saved.");
  }

  if (!fields && !error) return null;
  return <details className="group-info-settings">
    <summary>Manage group info fields</summary>
    <section className="group-info-section" aria-label="Group info field settings">
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {error && <button type="button" className="button button-secondary" onClick={reload} disabled={busy}>Reload group info fields</button>}
      {fields && (draft ? <form className="group-info-form" onSubmit={submit}>
        <label className="group-info-input">Field label<input required maxLength={100} value={draft.label} disabled={busy}
          onChange={event => setDraft({ ...draft, label: event.target.value })} /></label>
        {draft.field ? <p>Field type <strong>{typeLabels[draft.kind]}</strong></p> : <label className="group-info-input">Field type<select value={draft.kind} disabled={busy}
          onChange={event => setDraft({ ...draft, kind: event.target.value as GroupInfoFieldKind })}>
          {Object.entries(typeLabels).map(([type, label]) => <option key={type} value={type}>{label}</option>)}
        </select></label>}
        <label className="group-info-input">Visible to<select value={draft.audience} disabled={busy}
          onChange={event => setDraft({ ...draft, audience: event.target.value as GroupInfoAudience })}>
          {Object.entries(audienceLabels).map(([scope, label]) => <option key={scope} value={scope}>{label}</option>)}
        </select></label>
        {draft.field && <label className="group-info-input">Display position<input type="number" min={0} max={10000} step={1} required
          value={draft.position} disabled={busy} onChange={event => setDraft({ ...draft, position: event.target.value })} /></label>}
        {expectsOptions && <fieldset className="group-info-options" disabled={busy}>
          <legend>Choices</legend>
          {draft.options.map((option, index) => <div className="community-inline-actions" key={option.key}>
            <label>Choice {index + 1}<input value={option.label} maxLength={100} required onChange={event => {
              setDraft({ ...draft, options: draft.options.map(item => item.key === option.key ? { ...item, label: event.target.value } : item) });
            }} /></label>
            <button type="button" className="button button-secondary" aria-label={`Move choice ${index + 1} up`} disabled={index === 0}
              onClick={() => moveChoice(index, -1)}>Move up</button>
            <button type="button" className="button button-secondary" aria-label={`Move choice ${index + 1} down`} disabled={index === draft.options.length - 1}
              onClick={() => moveChoice(index, 1)}>Move down</button>
            <button type="button" className="button button-secondary" aria-label={`Remove choice ${index + 1}`}
              onClick={() => setDraft({ ...draft, options: draft.options.filter(item => item.key !== option.key) })}>Remove</button>
          </div>)}
          <button type="button" className="button button-secondary" disabled={draft.options.length >= maxOptions}
            onClick={() => setDraft({ ...draft, options: [...draft.options, { key: crypto.randomUUID(), label: "" }] })}>Add choice</button>
          {duplicateOptions && <p role="status">Use a different label for each choice.</p>}
        </fieldset>}
        <div className="community-inline-actions">
          <button type="submit" className="button button-primary" disabled={busy || !draft.label.trim() || invalidOptions}>Save info field</button>
          <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setDraft(null); setError(""); }}>Cancel</button>
        </div>
      </form> : <>
        <button type="button" className="button button-secondary" disabled={busy || fields.length >= maxFields} onClick={() => edit()}>Add info field</button>
        {fields.length >= maxFields && <p>This location has reached the limit of {maxFields} group info fields.</p>}
        {fields.length > 0 && <ul className="group-info-settings-list">{fields.map(field => <li key={field.id}>
          <div><strong data-no-translate>{field.label}</strong> <small>{typeLabels[field.kind]} · {audienceLabels[field.audience]}{!field.active && " · Archived"}</small></div>
          <div className="community-inline-actions">
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => edit(field)} aria-label={`Edit info field ${field.label}`}>Edit</button>
            <button type="button" className="button button-secondary" disabled={busy} aria-label={`${field.active ? "Archive" : "Restore"} info field ${field.label}`}
              onClick={() => void write(field, { active: !field.active }, field.active ? "Group info field archived." : "Group info field restored.")}>
              {field.active ? "Archive" : "Restore"}
            </button>
          </div>
        </li>)}</ul>}
      </>)}
    </section>
  </details>;
}
