import { useEffect, useRef, useState, type FormEvent } from "react";
import type { ChurchGroup } from "@smart-church/contracts";
import { groupDirectoryLinkPath } from "./group-directory-link";
import { GroupTypeRoleCatalog, type GroupTypeRole, type GroupTypeRoleEdit } from "./GroupTypeRoles";
import { GroupPostPolicySettings } from "./modules/community-feed/GroupPostPolicySettings";

export type ManagedGroupType = {
  id: string; legacyLabel: string; name: string; pluralName: string; code: string; color: string;
  description: string; position: number; archivedAt: string | null; revision: number;
  requiresLeader: boolean; showInPersonCreation: boolean;
  roles?: GroupTypeRole[];
};

type LegacyGroupType = { label: string; groupCount: number; revision: string };
type Catalog = { types: ManagedGroupType[]; legacyLabels: LegacyGroupType[] };
type CatalogState = { key: string; data: Catalog | null; settled: boolean; busy: boolean; error: string; notice: string };
type Scope = { key: string; controller: AbortController; busy: boolean; read: number };
type TypeFields = Pick<ManagedGroupType, "name" | "pluralName" | "code" | "color" | "description" | "requiresLeader" | "showInPersonCreation">;
type CatalogEdit =
  | { kind: "create"; fields: TypeFields; legacy?: LegacyGroupType }
  | { kind: "edit"; type: ManagedGroupType; fields: Partial<TypeFields & { position: number; archived: boolean }> }
  | GroupTypeRoleEdit;

const path = "/api/groups/types";
const emptyCatalog: Catalog = { types: [], legacyLabels: [] };

export function useGroupTypes(departmentId: string, accountId: string | undefined, csrfToken: string,
  onChanged: (signal: AbortSignal) => Promise<void>,
) {
  const key = departmentId + ":" + accountId;
  const empty = (): CatalogState => ({ key, data: null, settled: false, busy: false, error: "", notice: "" });
  const [state, setState] = useState(empty);
  const scope = useRef<Scope | null>(null);

  async function load(current: Scope) {
    const signal = current.controller.signal;
    const read = ++current.read;
    const isCurrent = () => !signal.aborted && current.read === read;
    try {
      const response = await fetch(path, { headers: { "x-department-id": departmentId }, signal, cache: "no-store" });
      if (!response.ok) {
        const error = response.status === 404 || response.status === 403 ? "" : "Could not load group types.";
        if (isCurrent()) setState(state => ({ ...state, data: null, error }));
        return;
      }
      const data = await response.json() as Catalog;
      if (!Array.isArray(data.types) || !Array.isArray(data.legacyLabels)) throw new Error("Could not load group types.");
      if (isCurrent()) setState(state => ({ ...state, data, error: "" }));
    } catch (reason) {
      if (isCurrent()) setState(state => ({ ...state, error: reason instanceof Error ? reason.message : "Could not load group types." }));
    } finally {
      if (isCurrent()) setState(state => ({ ...state, settled: true }));
    }
  }

  useEffect(() => {
    if (!departmentId) return;
    const current = { key, controller: new AbortController(), busy: false, read: 0 };
    scope.current = current;
    setState(empty());
    void load(current);
    return () => current.controller.abort();
  }, [key]);

  async function change(edit: CatalogEdit) {
    const current = scope.current;
    if (current?.key !== key || current.controller.signal.aborted || current.busy) return false;
    current.busy = true;
    const signal = current.controller.signal;
    const update = (patch: Partial<CatalogState>) => {
      if (!signal.aborted) setState(state => ({ ...state, ...patch }));
    };
    update({ busy: true, error: "", notice: "" });
    try {
      const isRole = edit.kind === "create-role" || edit.kind === "edit-role";
      const isCreate = edit.kind === "create" || edit.kind === "create-role";
      const scopePath = isRole ? path + "/" + encodeURIComponent(edit.typeId) + "/roles" : path;
      const url = isCreate ? scopePath
        : scopePath + "/" + encodeURIComponent(edit.kind === "edit-role" ? edit.role.id : edit.type.id);
      const body = edit.kind === "create" ? { ...edit.fields, ...(edit.legacy ? {
        legacyLabel: edit.legacy.label, expectedLegacyRevision: edit.legacy.revision,
      } : {}) } : isCreate ? edit.fields
        : { ...edit.fields, expectedRevision: edit.kind === "edit-role" ? edit.role.revision : edit.type.revision };
      const response = await fetch(url, {
        method: isCreate ? "POST" : "PATCH", signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const result = await response.json().catch(() => null) as { type?: ManagedGroupType; role?: GroupTypeRole; error?: string } | null;
      if (!response.ok || !(isRole ? result?.role : result?.type)) {
        if (response.status === 409 || response.status === 403) await load(current);
        update({ error: result?.error ?? (isRole ? "Could not save the role." : "Could not save the group type.") });
        return false;
      }
      await Promise.all([load(current), onChanged(signal)]);
      update({ notice: isRole ? "Group type role saved." : "Group type saved." });
      return !signal.aborted;
    } catch (reason) {
      update({ error: reason instanceof Error ? reason.message : "Could not save the group type." });
      return false;
    } finally {
      current.busy = false;
      update({ busy: false });
    }
  }

  const visible = state.key === key ? state : empty();
  return { ...(visible.data ?? emptyCatalog), ready: visible.data !== null, settled: visible.settled, busy: visible.busy,
    error: visible.error, notice: visible.notice, change };
}

type Controls = Pick<ReturnType<typeof useGroupTypes>, "types" | "legacyLabels" | "busy" | "error" | "notice" | "change">;
type Draft = TypeFields & { position: number; type?: ManagedGroupType; legacy?: LegacyGroupType };
const emptyDraft: Draft = {
  name: "", pluralName: "", code: "", color: "#3560a8", description: "", position: 0,
  requiresLeader: false, showInPersonCreation: false,
};

function TypeColor({ color }: { color: string }) {
  return <span aria-hidden="true" style={{ display: "inline-block", backgroundColor: color, width: ".7em", height: ".7em", borderRadius: "50%", marginInlineEnd: ".4em" }} />;
}

export function GroupTypeCatalog({
  types, legacyLabels, busy, error, notice, change, departmentId, postPolicyCsrfToken,
}: Controls & { departmentId: string; postPolicyCsrfToken?: string }) {
  const [draft, setDraft] = useState<Draft | null>(null);
  const [adopt, setAdopt] = useState("");
  const [rolesTypeId, setRolesTypeId] = useState("");
  const [postPolicyTypeId, setPostPolicyTypeId] = useState("");
  const current = types.find(type => type.id === draft?.type?.id);
  const selectedLegacy = legacyLabels.find(item => item.label === adopt);
  const currentLegacy = legacyLabels.find(item => item.label === draft?.legacy?.label);
  const stale = Boolean(draft && (draft.type && draft.type.revision !== current?.revision
    || draft.legacy && draft.legacy.revision !== currentLegacy?.revision));

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || stale || busy) return;
    const fields: TypeFields = {
      name: draft.name.trim(), pluralName: draft.pluralName.trim(), code: draft.code.trim(),
      color: draft.color, description: draft.description.trim(),
      requiresLeader: draft.requiresLeader, showInPersonCreation: draft.showInPersonCreation,
    };
    if (await change(draft.type
      ? { kind: "edit", type: draft.type, fields: { ...fields, position: draft.position } }
      : { kind: "create", fields, legacy: draft.legacy })) setDraft(null);
  }

  return <details className="group-tag-controls">
    <summary>Manage group types</summary>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {draft ? <form className="community-group-form" onSubmit={save}>
      <label>Type name<input required maxLength={80} value={draft.name} disabled={busy} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label>Plural name<input required maxLength={80} value={draft.pluralName} disabled={busy} onChange={event => setDraft({ ...draft, pluralName: event.target.value })} /></label>
      <label>Code<input required maxLength={24} pattern={"[A-Za-z0-9][A-Za-z0-9_\\-]*"} value={draft.code} disabled={busy} onChange={event => setDraft({ ...draft, code: event.target.value })} /></label>
      <label>Color<input type="color" value={draft.color} disabled={busy} onChange={event => setDraft({ ...draft, color: event.target.value })} /></label>
      <label>Description<textarea rows={3} maxLength={1000} value={draft.description} disabled={busy} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
      {draft.type && <label>Display order<input required type="number" min={0} max={10000} value={Number.isFinite(draft.position) ? draft.position : ""}
        disabled={busy} onChange={event => setDraft({ ...draft, position: event.target.valueAsNumber })} /></label>}
      <fieldset className="group-type-behavior-settings" disabled={busy}>
        <legend>Group behavior</legend>
        <label className="group-type-role-check"><input type="checkbox" checked={draft.requiresLeader}
          onChange={event => setDraft({ ...draft, requiresLeader: event.target.checked })} /> Require an active leader</label>
        <label className="group-type-role-check"><input type="checkbox" checked={draft.showInPersonCreation}
          onChange={event => setDraft({ ...draft, showInPersonCreation: event.target.checked })} /> Show groups when creating a person</label>
      </fieldset>
      {draft.legacy && <p>Link {draft.legacy.groupCount} local groups using <strong data-no-translate>{draft.legacy.label}</strong>.</p>}
      {stale && <p role="alert">This type or its assignments changed. Reopen the editor to review the latest values.</p>}
      <div className="community-inline-actions">
        <button className="button button-primary" type="submit" disabled={busy || stale}>Save group type</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form> : <>
      <div className="community-inline-actions">
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft(emptyDraft)}>Create group type</button>
        {legacyLabels.length > 0 && <>
          <label>Existing group type<select value={selectedLegacy?.label ?? ""} disabled={busy} onChange={event => setAdopt(event.target.value)}>
            <option value="">Select an existing type</option>
            {legacyLabels.map(item => <option key={item.label} value={item.label}>{item.label} ({item.groupCount})</option>)}
          </select></label>
          <button className="button button-secondary" type="button" disabled={busy || !selectedLegacy}
            onClick={() => selectedLegacy && setDraft({ ...emptyDraft, name: selectedLegacy.label, legacy: selectedLegacy })}>Manage existing type</button>
        </>}
      </div>
      {types.length > 0 && <ul className="group-tag-catalog">
        {types.map(type => <li key={type.id}>
          <span><TypeColor color={type.color} /><strong data-no-translate>{type.name}</strong>{type.archivedAt ? " · Archived" : ""}</span>
          <div className="community-inline-actions">
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft({ ...emptyDraft, ...type, type })} aria-label={"Edit group type " + type.name}>Edit</button>
            {Array.isArray(type.roles) && <button className="button button-secondary" type="button" disabled={busy}
              aria-label={"Manage roles for " + type.name} aria-expanded={rolesTypeId === type.id}
              onClick={() => setRolesTypeId(rolesTypeId === type.id ? "" : type.id)}>Roles</button>}
            {postPolicyCsrfToken && <button className="button button-secondary" type="button" disabled={busy}
              aria-label={"Posting settings for " + type.name} aria-expanded={postPolicyTypeId === type.id}
              onClick={() => setPostPolicyTypeId(postPolicyTypeId === type.id ? "" : type.id)}>Posting settings</button>}
            <button className="button button-secondary" type="button" disabled={busy}
              onClick={() => void change({ kind: "edit", type, fields: { archived: !type.archivedAt } })}
              aria-label={(type.archivedAt ? "Restore" : "Archive") + " group type " + type.name}>{type.archivedAt ? "Restore" : "Archive"}</button>
          </div>
          {rolesTypeId === type.id && type.roles && <GroupTypeRoleCatalog typeId={type.id} typeName={type.name}
            departmentId={departmentId} roles={type.roles} busy={busy} typeArchived={Boolean(type.archivedAt)} onChange={change} />}
          {postPolicyCsrfToken && postPolicyTypeId === type.id &&
            <GroupPostPolicySettings departmentId={departmentId} csrfToken={postPolicyCsrfToken} scope="type" targetId={type.id} />}
        </li>)}
      </ul>}
    </>}
  </details>;
}

export function GroupTypesDirectory({ departmentId, types, groups, onOpenGroup, onCreateGroup }: {
  departmentId: string; types: ManagedGroupType[]; groups: ChurchGroup[];
  onOpenGroup: (group: ChurchGroup) => void; onCreateGroup?: (typeId: string) => void;
}) {
  if (!types.length) return null;
  const groupsByType = new Map<string, ChurchGroup[]>();
  for (const group of groups) {
    if (!group.groupTypeId) continue;
    const members = groupsByType.get(group.groupTypeId) ?? [];
    members.push(group);
    groupsByType.set(group.groupTypeId, members);
  }

  return <details className="group-tag-controls">
    <summary>Browse group types</summary>
    <ul className="group-tag-catalog">
      {types.map(type => {
        const members = groupsByType.get(type.id) ?? [];
        const link = groupDirectoryLinkPath(departmentId, "type", type.id);
        return <li key={type.id}><div>
          <TypeColor color={type.color} />
          {link ? <a href={link} data-no-translate>{type.pluralName}</a> : <strong data-no-translate>{type.pluralName}</strong>}
          {" · "}{members.length} {members.length === 1 ? "group" : "groups"}{type.archivedAt ? " · Archived" : ""}
          {type.description && <p style={{ whiteSpace: "pre-wrap" }} data-no-translate>{type.description}</p>}
          {members.length > 0 && <ul>{members.slice(0, 3).map(group => <li key={group.id}>
            <button className="button button-secondary" type="button" onClick={() => onOpenGroup(group)} data-no-translate>{group.name}</button>
          </li>)}</ul>}
          {onCreateGroup && !type.archivedAt && <button className="button button-secondary" type="button" onClick={() => onCreateGroup(type.id)}
            aria-label={"Create group of type " + type.name}>Create group</button>}
        </div></li>;
      })}
    </ul>
  </details>;
}

export const retainLegacyGroupType = "legacy";

export function GroupTypePicker({ types, value, onChange, label = "Group type", legacyLabel, disabled }: {
  types: ManagedGroupType[]; value: string; onChange: (value: string) => void;
  label?: string; legacyLabel?: string; disabled?: boolean;
}) {
  return <label>{label}<select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    <option value="">No group type</option>
    {legacyLabel && <option value={retainLegacyGroupType}>{legacyLabel} (existing type)</option>}
    {value && value !== retainLegacyGroupType && !types.some(type => type.id === value) && <option value={value}>Current group type</option>}
    {types.filter(type => !type.archivedAt || type.id === value).map(type =>
      <option key={type.id} value={type.id}>{type.name}{type.archivedAt ? " (archived)" : ""}</option>)}
  </select></label>;
}
