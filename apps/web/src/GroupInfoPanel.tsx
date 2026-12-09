import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { formatUserDate, getUserDateTimeFormat } from "./date-format";
import { subscribeRealtime } from "./realtime";
import "./group-info.css";

export type GroupInfoFieldKind = "text" | "multiline" | "number" | "boolean" | "date" | "datetime" | "select" | "multiselect" | "either_or";
export type GroupInfoAudience = "location" | "members" | "leaders" | "managers";
export type GroupInfoField = {
  id: string;
  label: string;
  kind: GroupInfoFieldKind;
  audience: GroupInfoAudience;
  position: number;
  active: boolean;
  revision: number;
  options: { id: string; label: string }[];
};

type FieldValue = string | number | boolean | string[];
type FieldDraft = string | string[];
type GroupInfo = { fields: GroupInfoField[]; values: Record<string, FieldValue>; canEdit: boolean; revision: string | null };
type PanelProps = { departmentId: string; accountId?: string; csrfToken: string; groupId: string; catalogRevision?: number };

function hasRevisionToken(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

function fieldDraft(field: GroupInfoField, value?: FieldValue): FieldDraft {
  return field.kind === "multiselect" ? (Array.isArray(value) ? value : []) : value === undefined ? "" : String(value);
}

function fieldValue(field: GroupInfoField, draft: FieldDraft): FieldValue | null {
  if (draft.length === 0) return null;
  if (field.kind === "number") return Number(draft);
  if (field.kind === "boolean") return draft === "true";
  if (field.kind === "datetime" && typeof draft === "string" && draft.length === 16) return draft + ":00";
  if (typeof draft === "string" && (field.kind === "text" || field.kind === "multiline")) return draft.trim() || null;
  return draft;
}

function sameValue(left: FieldValue | null, right: FieldValue | null): boolean {
  if (Array.isArray(left) && Array.isArray(right)) return left.length === right.length && left.every(value => right.includes(value));
  return left === right;
}

function displayGroupInfoValue(field: GroupInfoField, value: FieldValue | undefined) {
  if (value == null) return "Not set";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (field.kind === "select" || field.kind === "either_or") return field.options.find(option => option.id === value)?.label ?? "Not set";
  if (field.kind === "multiselect" && Array.isArray(value)) return field.options.filter(option => value.includes(option.id)).map(option => option.label).join(", ") || "Not set";
  if (field.kind === "date" && typeof value === "string") return formatUserDate(value);
  if (field.kind === "datetime" && typeof value === "string") {
    const date = formatUserDate(value.slice(0, 10));
    const [hour, minute, second] = value.slice(11).split(":");
    const seconds = second && second !== "00" ? `:${second}` : "";
    if (!getUserDateTimeFormat().includes("AM/PM")) return `${date} ${hour}:${minute}${seconds}`;
    const hourNumber = Number(hour);
    return `${date} ${String(hourNumber % 12 || 12).padStart(2, "0")}:${minute}${seconds} ${hourNumber < 12 ? "AM" : "PM"}`;
  }
  return String(value);
}

function GroupInfoInput({ field, draft, stored, disabled, onChange }: {
  field: GroupInfoField;
  draft: FieldDraft;
  stored?: FieldValue;
  disabled: boolean;
  onChange: (value: FieldDraft) => void;
}) {
  const descriptionId = useId();
  if (field.kind === "multiselect") {
    const checked = Array.isArray(draft) ? draft : [];
    return <fieldset className="group-info-options" disabled={disabled}>
      <legend data-no-translate>{field.label}</legend>
      {field.options.map(option => <label key={option.id}><input type="checkbox" checked={checked.includes(option.id)}
        onChange={event => onChange(event.target.checked ? [...checked, option.id] : checked.filter(id => id !== option.id))} />
        <span data-no-translate>{option.label}</span>
      </label>)}
    </fieldset>;
  }

  const value = typeof draft === "string" ? draft : "";
  const eitherOr = field.kind === "either_or";
  return <>
    <label className="group-info-input"><span data-no-translate>{field.label}</span>
      {field.kind === "select" || field.kind === "boolean" || eitherOr ? <select disabled={disabled} value={value}
        aria-describedby={eitherOr ? descriptionId : undefined} onChange={event => onChange(event.target.value)}>
        {(!eitherOr || stored == null) && <option value="">Not set</option>}
        {field.kind === "boolean" ? <><option value="true">Yes</option><option value="false">No</option></> : field.options.map(option =>
          <option value={option.id} key={option.id} data-no-translate>{option.label}</option>)}
      </select> : field.kind === "multiline" ? <textarea rows={3} maxLength={4000} disabled={disabled} value={value} onChange={event => onChange(event.target.value)} />
        : <input type={field.kind === "datetime" ? "datetime-local" : field.kind} value={value} disabled={disabled}
          maxLength={field.kind === "text" ? 500 : undefined} step={field.kind === "number" ? "any" : field.kind === "datetime" ? 1 : undefined}
          onChange={event => onChange(event.target.value)} />}
    </label>
    {eitherOr && <small id={descriptionId}>{stored == null ? "You can leave this blank until you save a choice." : "Choose another option to change the saved answer."}</small>}
  </>;
}

export function GroupInfoPanel(props: PanelProps) {
  return <ScopedGroupInfoPanel key={`${props.departmentId}:${props.accountId ?? ""}:${props.groupId}`} {...props} />;
}

function ScopedGroupInfoPanel({ departmentId, csrfToken, groupId, catalogRevision = 0 }: PanelProps) {
  const path = `/api/groups/${encodeURIComponent(groupId)}/info-fields`;
  const [info, setInfo] = useState<GroupInfo | null>(null);
  const [draft, setDraft] = useState<Record<string, FieldDraft>>({});
  const [read, setRead] = useState({ revision: 0, explicit: false });
  const [revalidating, setRevalidating] = useState(false);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const lastCatalog = useRef(catalogRevision);
  const controller = useRef<AbortController | null>(null);
  const writing = useRef(false);
  const needsRefresh = useRef(false);
  const patch: Record<string, FieldValue | null> = {};
  for (const field of info?.fields ?? []) {
    if (!Object.hasOwn(draft, field.id)) continue;
    const value = fieldValue(field, draft[field.id]);
    const saved = info?.values[field.id] ?? null;
    if (field.kind === "either_or" && saved !== null && value === null) continue;
    if (!sameValue(value, saved)) patch[field.id] = value;
  }
  const hasChanges = Object.keys(patch).length > 0;
  const canWrite = Boolean(info?.canEdit && hasRevisionToken(info.revision));
  const current = useRef({ info, hasChanges, stale });
  current.current = { info, hasChanges, stale };

  useEffect(() => {
    const request = new AbortController();
    controller.current = request;
    void fetch(path, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: request.signal }).then(async response => {
      if (request.signal.aborted) return;
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        const wasVisible = Boolean(current.current.info);
        setInfo(null);
        setDraft({});
        setEditing(false);
        setStale(false);
        setError(wasVisible || read.explicit ? "Group info is unavailable." : "");
        setMessage("");
        return;
      }
      if (!response.ok) throw new Error("Could not reload group info.");
      const next = await response.json() as GroupInfo;
      if (request.signal.aborted) return;
      if (!Array.isArray(next.fields) || !next.values || typeof next.values !== "object" || Array.isArray(next.values)) {
        throw new Error("Could not reload group info.");
      }
      const previous = current.current;
      const canEditNext = next.canEdit && hasRevisionToken(next.revision);
      const fieldsChanged = previous.info?.fields.map(field => `${field.id}:${field.revision}`).join(";") !==
        next.fields.map(field => `${field.id}:${field.revision}`).join(";");
      const needsReload = !read.explicit && canEditNext && (previous.stale || (previous.hasChanges &&
        (previous.info?.revision !== next.revision || fieldsChanged)));
      setInfo(next);
      setEditing(wasEditing => wasEditing && canEditNext);
      const readable = new Set(next.fields.map(field => field.id));
      setDraft(values => canEditNext ? Object.fromEntries(Object.entries(values).filter(([id]) => readable.has(id))) : {});
      setStale(needsReload);
      setError(needsReload ? "Group info changed. Reload the latest values before editing again." : "");
    }).catch(() => {
      if (!request.signal.aborted && read.revision > 0) {
        setInfo(null);
        setDraft({});
        setEditing(false);
        setStale(false);
        setError("Could not reload group info.");
      }
    }).finally(() => {
      if (!request.signal.aborted) setRevalidating(false);
    });
    return () => request.abort();
  }, [departmentId, path, read]);

  function revalidate() {
    setRevalidating(true);
    if (writing.current) needsRefresh.current = true;
    else setRead(previous => ({ revision: previous.revision + 1, explicit: false }));
  }

  useEffect(() => {
    const unsubscribeGroups = subscribeRealtime("core:groups:changed", event => {
      const changedGroupId = (event.payload as { groupId?: string } | undefined)?.groupId;
      if (event.departmentId === departmentId && (!changedGroupId || changedGroupId === groupId)) revalidate();
    });
    const unsubscribeContacts = subscribeRealtime("core:contacts:changed", event => {
      if (event.departmentId === departmentId) revalidate();
    });
    window.addEventListener("focus", revalidate);
    return () => {
      unsubscribeGroups();
      unsubscribeContacts();
      window.removeEventListener("focus", revalidate);
    };
  }, [departmentId, groupId]);

  function reload() {
    setInfo(null);
    setDraft({});
    setError("");
    setMessage("");
    setStale(false);
    setRevalidating(true);
    setRead(previous => ({ revision: previous.revision + 1, explicit: true }));
  }

  useEffect(() => {
    if (lastCatalog.current === catalogRevision) return;
    lastCatalog.current = catalogRevision;
    revalidate();
  }, [catalogRevision]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const signal = controller.current?.signal;
    if (!info?.canEdit || !hasRevisionToken(info.revision) || !hasChanges || stale || revalidating || writing.current || !signal || signal.aborted) return;
    if (Object.values(patch).some(value => typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER))) {
      setError("Enter a valid number.");
      return;
    }

    writing.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const response = await fetch(path, {
        method: "PUT", signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify({ expectedRevision: info.revision, values: patch }),
      });
      if (signal.aborted) return;
      if (response.status === 409) {
        setStale(true);
        setError("Group info changed. Reload the latest values before editing again.");
        return;
      }
      if (response.status === 401 || response.status === 403 || response.status === 404) {
        setInfo(null);
        setDraft({});
        setEditing(false);
        setError("Group info is unavailable.");
        return;
      }
      if (!response.ok) {
        const failure = await response.json().catch(() => null) as { error?: string } | null;
        if (!signal.aborted) setError(failure?.error ?? "Could not save group info.");
        return;
      }
      const saved = await response.json() as GroupInfo;
      if (signal.aborted) return;
      setInfo(saved);
      setDraft({});
      setEditing(false);
      setMessage("Group info saved.");
    } catch {
      if (!signal.aborted) setError("Could not save group info.");
    } finally {
      writing.current = false;
      if (!signal.aborted) {
        setBusy(false);
        if (needsRefresh.current) {
          needsRefresh.current = false;
          revalidate();
        }
      }
    }
  }

  if (!info?.fields.length && !error && !message) return null;
  return <section className="group-info-section" aria-label="Group info">
    <h3>Group info</h3>
    {error && <p role="alert">{error}</p>}
    {message && <p role="status">{message}</p>}
    {(stale || (!info && error)) && <button type="button" className="button button-secondary" onClick={reload} disabled={busy}>Reload group info</button>}
    {revalidating ? <p role="status">Loading group info…</p> : info && (editing ? <form className="group-info-form" onSubmit={save}>
      {info.fields.map(field => <GroupInfoInput key={field.id} field={field} disabled={busy || stale}
        draft={draft[field.id] ?? fieldDraft(field, info.values[field.id])} stored={info.values[field.id]}
        onChange={value => setDraft(current => {
          const next = { ...current };
          if (sameValue(fieldValue(field, value), info.values[field.id] ?? null)) delete next[field.id];
          else next[field.id] = value;
          return next;
        })} />)}
      <div className="community-inline-actions">
        <button type="submit" className="button button-primary" disabled={!hasChanges || busy || stale}>Save group info</button>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => { setEditing(false); setDraft({}); }}>Cancel</button>
      </div>
    </form> : <>
      <dl className="group-info-values">{info.fields.map(field => <div key={field.id}>
        <dt data-no-translate>{field.label}</dt>
        <dd data-no-translate={info.values[field.id] == null || field.kind === "boolean" ? undefined : true}>{displayGroupInfoValue(field, info.values[field.id])}</dd>
      </div>)}</dl>
      {canWrite && info.fields.length > 0 && !stale && <button type="button" className="button button-secondary" onClick={() => { setMessage(""); setEditing(true); }}>Edit group info</button>}
    </>)}
  </section>;
}
