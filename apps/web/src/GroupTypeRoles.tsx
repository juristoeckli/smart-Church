import { useEffect, useState, type FormEvent } from "react";
import type { ChurchGroup, Contact } from "@smart-church/contracts";
import { getActiveLanguage } from "./i18n";
import { mfaText } from "./mfa-copy";

export type GroupTypeRole = {
  id: string;
  groupTypeId: string;
  name: string;
  abbreviation: string;
  kind: "leadership" | "participation";
  hidden: boolean;
  isDefault: boolean;
  position: number;
  archivedAt: string | null;
  revision: number;
  growthStepId?: string | null;
  mfaRequired?: boolean;
};

type RoleFields = Pick<GroupTypeRole, "name" | "abbreviation" | "kind" | "hidden" | "isDefault" | "growthStepId" | "mfaRequired">;
export type GroupTypeRoleEdit =
  | { kind: "create-role"; typeId: string; fields: RoleFields }
  | { kind: "edit-role"; typeId: string; role: GroupTypeRole;
      fields: Partial<RoleFields & { position: number; archived: boolean }> };

type RoleDraft = RoleFields & { position: number; original?: GroupTypeRole };
const newRole: RoleDraft = {
  name: "", abbreviation: "", kind: "participation", hidden: false,
  isDefault: false, position: 0, growthStepId: null, mfaRequired: false,
};

type RoleGrowthStep = { id: string; name: string };

export function GroupTypeRoleCatalog({ typeId, typeName, departmentId, roles, busy, typeArchived, onChange }: {
  typeId: string; typeName: string; departmentId: string; roles: GroupTypeRole[];
  busy: boolean; typeArchived: boolean;
  onChange: (action: GroupTypeRoleEdit) => Promise<boolean>;
}) {
  const [growthSteps, setGrowthSteps] = useState<RoleGrowthStep[]>();
  const [canManageMfa, setCanManageMfa] = useState(false);
  const language = getActiveLanguage();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setGrowthSteps(undefined);
    setCanManageMfa(false);
    void fetch(`/api/groups/types/${encodeURIComponent(typeId)}/roles`, {
      headers: { "x-department-id": departmentId }, cache: "no-store", signal,
    }).then(async response => {
      if (!response.ok) return;
      const result = await response.json() as { growthSteps?: RoleGrowthStep[]; canManageMfa?: boolean };
      if (!signal.aborted) {
        if (Array.isArray(result.growthSteps)) setGrowthSteps(result.growthSteps);
        setCanManageMfa(result.canManageMfa === true);
      }
    }).catch(() => { /* Role editing is independent of Growth configuration. */ });
    return () => controller.abort();
  }, [departmentId, typeId]);

  const [draft, setDraft] = useState<RoleDraft | null>(null);
  const original = draft?.original;
  const stale = original && roles.find(role => role.id === original.id)?.revision !== original.revision;
  const growthValue = draft?.growthStepId ?? "";
  const selectedGrowthExists = growthSteps?.some(step => step.id === growthValue);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft || stale || busy) return;
    const fields: RoleFields = {
      name: draft.name.trim(),
      abbreviation: draft.abbreviation.trim(),
      kind: draft.kind,
      hidden: draft.hidden,
      isDefault: draft.isDefault,
      ...(growthSteps && (draft.growthStepId ?? null) !== (original?.growthStepId ?? null) ? { growthStepId: draft.growthStepId ?? null } : {}),
      ...(canManageMfa && Boolean(draft.mfaRequired) !== Boolean(original?.mfaRequired) ? { mfaRequired: Boolean(draft.mfaRequired) } : {}),
    };
    if (!fields.name || !fields.abbreviation || typeArchived) return;
    const result = original
      ? await onChange({ kind: "edit-role", typeId, role: original, fields: { ...fields, position: draft.position } })
      : await onChange({ kind: "create-role", typeId, fields });
    if (result) setDraft(null);
  }

  return <section className="group-type-role-settings" aria-label={`Roles for ${typeName}`}>
    <h3>Group type roles</h3>
    {typeArchived && <p>Restore this group type to edit its roles.</p>}
    {draft && !typeArchived ? <form className="community-group-form" onSubmit={save}>
      <label>Role name<input required maxLength={80} value={draft.name} disabled={busy || typeArchived}
        onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <label>Abbreviation<input required maxLength={24} value={draft.abbreviation} disabled={busy || typeArchived}
        onChange={event => setDraft({ ...draft, abbreviation: event.target.value })} /></label>
      <label>Role class<select value={draft.kind} disabled={busy} onChange={event => {
        const kind = event.target.value as GroupTypeRole["kind"];
        setDraft({ ...draft, kind, isDefault: kind === "participation" && draft.isDefault });
      }}><option value="participation">Participation</option><option value="leadership">Leadership</option></select></label>
      {original && <label>Display order<input required type="number" min={0} max={10000}
        value={Number.isFinite(draft.position) ? draft.position : ""} disabled={busy || typeArchived}
        onChange={event => setDraft({ ...draft, position: event.target.valueAsNumber })} /></label>}
      {growthSteps && <label>Growth step<select value={growthValue} disabled={busy || typeArchived}
        onChange={event => setDraft({ ...draft, growthStepId: event.target.value || null })}>
        <option value="">Use group growth settings</option>
        {growthValue && !selectedGrowthExists && <option value={growthValue}>Current growth step</option>}
        {growthSteps.map(step => <option key={step.id} value={step.id}>{step.name}</option>)}
      </select></label>}
      <label className="group-type-role-check"><input type="checkbox" checked={draft.hidden} disabled={busy || typeArchived}
        onChange={event => setDraft({ ...draft, hidden: event.target.checked, isDefault: !event.target.checked && draft.isDefault })} />Hide role</label>
      <label className="group-type-role-check"><input type="checkbox" checked={draft.isDefault}
        disabled={busy || draft.kind !== "participation" || draft.hidden || Boolean(original?.archivedAt)}
        onChange={event => setDraft({ ...draft, isDefault: event.target.checked })} />Default for new members</label>
      <label className="group-type-role-check"><input type="checkbox" checked={Boolean(draft.mfaRequired)} disabled={busy || typeArchived || !canManageMfa}
        onChange={event => setDraft({ ...draft, mfaRequired: event.target.checked })} />{mfaText(language, "groupRoleRequire")}</label>
      <p>{mfaText(language, canManageMfa ? "groupRoleHelp" : "groupRoleRestricted")}</p>
      {stale && <p role="alert">This role changed. Reopen the editor to review the current values.</p>}
      <div className="community-inline-actions">
        <button className="button button-primary" type="submit" disabled={busy || Boolean(stale)}>Save role</button>
        <button className="button button-secondary" type="button" disabled={busy || typeArchived} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form> : <>
      <button className="button button-secondary" type="button" disabled={busy || typeArchived} onClick={() => setDraft(newRole)}>Add role</button>
      {roles.length > 0 ? <ul className="group-tag-catalog">
        {roles.map(role => <li key={role.id}>
          <span><strong data-no-translate>{role.name}</strong>{role.abbreviation && <> · <span data-no-translate>{role.abbreviation}</span></>}
            {" · "}{role.kind === "leadership" ? "Leadership" : "Participation"}
            {role.isDefault && " · Default"}{role.hidden && " · Hidden"}{role.archivedAt && " · Archived"}{role.mfaRequired && <> · {mfaText(language, "groupMfaRequired")}</>}</span>
          <div className="community-inline-actions">
            <button className="button button-secondary" type="button" disabled={busy || typeArchived}
              aria-label={`Edit role ${role.name}`} onClick={() => setDraft({ ...role, original: role })}>Edit</button>
            <button className="button button-secondary" type="button" disabled={busy || typeArchived || Boolean(role.mfaRequired && !canManageMfa)}
              title={role.mfaRequired && !canManageMfa ? mfaText(language, "groupRoleRestricted") : undefined}
              aria-label={`${role.archivedAt ? "Restore" : "Archive"} role ${role.name}`}
              onClick={() => void onChange({ kind: "edit-role", typeId, role, fields: { archived: !role.archivedAt } })}>
              {role.archivedAt ? "Restore" : "Archive"}
            </button>
          </div>
        </li>)}
      </ul> : <p>No roles have been added to this group type.</p>}
    </>}
  </section>;
}

type MemberRole = { role: string; groupTypeRoleId?: string | null; groupTypeRoleName?: string };
const builtInRoles = ["Member", "Leader"] as const;

export function groupTypeDefaultRole(roles: GroupTypeRole[]): MemberRole {
  const role = roles.find(item => item.isDefault && !item.archivedAt && item.kind === "participation" && !item.hidden);
  return role ? { role: "Member", groupTypeRoleId: role.id, groupTypeRoleName: role.name } : { role: "Member" };
}

export function GroupMemberRolePicker({ value, roles, label, disabled, onChange }: {
  value: MemberRole; roles: GroupTypeRole[]; label: string; disabled: boolean; onChange: (value: MemberRole) => void;
}) {
  const available = roles.filter(item => !item.archivedAt);
  if (!available.length && !value.groupTypeRoleId) {
    return <input aria-label={label} disabled={disabled} maxLength={80} value={value.role}
      onChange={event => onChange({ role: event.target.value })} />;
  }
  const currentIsBuiltIn = builtInRoles.some(role => role === value.role);
  const currentValue = value.groupTypeRoleId ? `type:${value.groupTypeRoleId}` : `role:${value.role}`;
  const unavailable = value.groupTypeRoleId && !available.some(role => role.id === value.groupTypeRoleId);
  const legacy = !value.groupTypeRoleId && !currentIsBuiltIn;
  return <select aria-label={label} disabled={disabled} value={currentValue} onChange={event => {
    const key = event.target.value;
    const definition = available.find(item => key === `type:${item.id}`);
    if (definition) onChange({
      role: definition.kind === "leadership" ? "Leader" : "Member",
      groupTypeRoleId: definition.id,
      groupTypeRoleName: definition.name,
    });
    else if (key.startsWith("role:")) onChange({ role: key.slice(5), groupTypeRoleId: null });
  }}>
    {unavailable && <option value={currentValue}>{value.groupTypeRoleName ?? value.role} (previous role)</option>}
    {legacy && <option value={currentValue}>{value.role} (existing role)</option>}
    {available.length > 0 && <optgroup label="Group type roles">
      {available.map(role => <option key={role.id} value={`type:${role.id}`}>
        {role.name}{role.hidden ? " (hidden)" : ""}
      </option>)}
    </optgroup>}
    <optgroup label="Standard roles">
      {builtInRoles.map(role => <option key={role} value={`role:${role}`}>{role}</option>)}
    </optgroup>
  </select>;
}

export function GroupMemberRoleOverview({ group, contacts, label, memberLabel, visitorLabel }: {
  group: ChurchGroup; contacts: Contact[]; label: string; memberLabel: string; visitorLabel: string;
}) {
  if (!group.memberIds.length) return null;
  const details = new Map(group.memberDetails?.map(member => [member.contactId, member]));
  const people = new Map(contacts.map(person => [person.id, person]));
  const sections = new Map<string, { name: string; people: Contact[] }>();
  for (const id of group.memberIds) {
    const person = people.get(id);
    if (!person) continue;
    const member = details.get(id);
    const name = member?.groupTypeRoleName ?? member?.role ?? "";
    const key = member?.groupTypeRoleId ?? name;
    const section = sections.get(key) ?? { name, people: [] };
    section.people.push(person);
    sections.set(key, section);
  }
  return <section className="event-details-section">
    <h3>{label}</h3>
    {[...sections].map(([key, section]) => <div key={key}>
      {section.name && <h4 data-no-translate>{section.name} ({section.people.length})</h4>}
      <ul>{section.people.map(person => <li key={person.id}>
        <strong data-no-translate>{person.firstName} {person.lastName}</strong>
        <span>{person.status === "member" ? memberLabel : visitorLabel}</span>
      </li>)}</ul>
    </div>)}
  </section>;
}
