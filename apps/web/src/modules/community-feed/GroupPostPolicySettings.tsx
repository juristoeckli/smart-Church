import { useEffect, useRef, useState, type FormEvent } from "react";

import type { PostAudienceLimit, PostVisibility } from "./GroupSubscriptions";
import type { PostAlertDefault } from "./GroupPostAlertPreferences";
import { ExternalFeedSourceSettings } from "./ExternalFeedSourceSettings";
type Authoring = "members" | "leaders" | "roles";
type Policy = {
  revision: number;
  enabled: boolean | null;
  defaultEnabled?: boolean;
  authoring: Authoring | null;
  roleIds: string[] | null;
  defaultVisibility: PostVisibility | null;
  maxVisibility: PostAudienceLimit | null;
  defaultCommentsEnabled: boolean | null;
  postingInvitation?: string | null;
  postAlertDefault?: PostAlertDefault | null;
};

type PolicyData = {
  policy: Policy;
  effective: Pick<Required<Policy>, "enabled" | "authoring" | "defaultVisibility" | "maxVisibility" | "defaultCommentsEnabled">;
  roles: { id: string; name: string; kind: "leadership" | "participation" }[];
  canEdit: boolean;
  typePolicy?: { enabled: boolean; defaultEnabled: boolean; maxVisibility: PostAudienceLimit } | null;
};

function booleanValue(value: string) {
  return value === "" ? null : value === "true";
}

function booleanOption(value: boolean | null) {
  return value === null ? "" : String(value);
}

function PolicyFields({ draft, data, canInherit, onChange }: {
  draft: Policy;
  data: PolicyData;
  canInherit: boolean;
  onChange: (draft: Policy) => void;
}) {
  const availableRoleIds = new Set(data.roles.map(role => role.id));
  const unavailableRoles = (draft.roleIds ?? []).filter(id => !availableRoleIds.has(id));
  const typeAudienceLimited = data.typePolicy?.maxVisibility === "members";
  return <>
    <label>{canInherit ? "Posting" : "Allow groups of this type to post"}
      <select value={booleanOption(draft.enabled)} onChange={event => onChange({ ...draft, enabled: booleanValue(event.target.value) })}>
        {canInherit && <option value="">Use group type default</option>}
        <option value="true">Enabled</option>
        <option value="false">Disabled</option>
      </select>
    </label>
    {!canInherit && <label>Default posting for groups
      <select value={String(draft.defaultEnabled ?? true)} onChange={event => onChange({ ...draft, defaultEnabled: event.target.value === "true" })}>
        <option value="true">Enabled</option>
        <option value="false">Disabled until a group enables it</option>
      </select>
    </label>}
    <label>Who can create posts?
      <select value={draft.authoring ?? ""} onChange={event => {
        const authoring = event.target.value as Authoring | "";
        onChange({ ...draft, authoring: authoring || null, roleIds: authoring === "roles" ? draft.roleIds ?? [] : null });
      }}>
        {canInherit && <option value="">Use group type default</option>}
        <option value="members">Active group members</option>
        <option value="leaders">Active group leaders</option>
        <option value="roles">Selected group roles</option>
      </select>
    </label>
    {draft.authoring === "roles" && <fieldset className="group-type-behavior-settings">
      <legend>Roles that can post</legend>
      {!data.roles.length && !unavailableRoles.length && <p>Add an active role to this group type before restricting posting to selected roles.</p>}
      {data.roles.map(role => <label key={role.id} className="group-type-role-check">
        <input type="checkbox" checked={draft.roleIds?.includes(role.id) ?? false} onChange={event => onChange({
          ...draft,
          roleIds: event.target.checked ? [...(draft.roleIds ?? []), role.id] : (draft.roleIds ?? []).filter(id => id !== role.id),
        })} />
        <span data-no-translate>{role.name}</span>
      </label>)}
      {unavailableRoles.length > 0 && <>
        <p>The saved policy includes roles that are unavailable in this editor.</p>
        <button type="button" className="button button-secondary"
          onClick={() => onChange({ ...draft, roleIds: (draft.roleIds ?? []).filter(id => availableRoleIds.has(id)) })}>
          Remove unavailable roles
        </button>
      </>}
    </fieldset>}
    <label>Largest allowed audience
      <select value={draft.maxVisibility ?? ""} onChange={event => {
        const maxVisibility = event.target.value as PostAudienceLimit | "";
        onChange({ ...draft, maxVisibility: maxVisibility || null,
          defaultVisibility: maxVisibility === "members" && draft.defaultVisibility !== null ? "members" : draft.defaultVisibility });
      }}>
        {canInherit && <option value="">Use group type limit</option>}
        <option value="location" disabled={typeAudienceLimited}>Allow broader audiences</option>
        <option value="members">Group members only</option>
      </select>
    </label>
    <label>Default audience
      <select value={draft.defaultVisibility ?? ""} onChange={event => onChange({
        ...draft, defaultVisibility: (event.target.value as PostVisibility | "") || null,
      })}>
        {canInherit && <option value="">Use group type default</option>}
        <option value="location" disabled={draft.maxVisibility === "members" || typeAudienceLimited}>Everyone in this location</option>
        <option value="group" disabled={draft.maxVisibility === "members" || typeAudienceLimited}>Follow group visibility</option>
        <option value="members">Group members only</option>
      </select>
    </label>
    <label>Allow comments by default
      <select value={booleanOption(draft.defaultCommentsEnabled)} onChange={event => onChange({
        ...draft, defaultCommentsEnabled: booleanValue(event.target.value),
      })}>
        {canInherit && <option value="">Use group type default</option>}
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    </label>
  </>;
}

export function GroupPostPolicySettings({ departmentId, csrfToken, scope, targetId }: {
  departmentId: string;
  csrfToken: string;
  scope: "group" | "type";
  targetId: string;
}) {
  const isGroup = scope === "group";
  const path = `/api/modules/community-feed/${isGroup ? "groups" : "group-types"}/${encodeURIComponent(targetId)}/post-policy`;
  const [data, setData] = useState<PolicyData | null>(null);
  const [draft, setDraft] = useState<Policy | null>(null);
  const [hidden, setHidden] = useState(false);
  const [busy, setBusy] = useState(false);
  const [stale, setStale] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [reload, setReload] = useState(0);
  const currentRequest = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    currentRequest.current = controller;
    setData(null);
    setDraft(null);
    setStale(false);
    setError("");
    setHidden(false);
    setBusy(false);
    void (async () => {
      try {
        const response = await fetch(path, {
          signal: controller.signal, cache: "no-store", headers: { "x-department-id": departmentId },
        });
        if (controller.signal.aborted) return;
        if (response.status === 403 || response.status === 404) {
          setHidden(true);
          return;
        }
        if (!response.ok) throw new Error("Could not load posting settings.");
        const next = await response.json() as PolicyData;
        if (controller.signal.aborted) return;
        setData(next);
        setDraft(next.policy);
      } catch (reason) {
        if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not load posting settings.");
      }
    })();
    return () => controller.abort();
  }, [path, departmentId, reload]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const controller = currentRequest.current;
    if (!controller || !draft || !data?.canEdit || busy || stale) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const payload = { ...draft, roleIds: draft.authoring === "roles" ? draft.roleIds : isGroup ? null : [] };
      const response = await fetch(path, {
        method: "PUT", signal: controller.signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, "content-type": "application/json" },
        body: JSON.stringify(payload),
      });
      const result = await response.json() as PolicyData & { error?: string };
      if (controller.signal.aborted) return;
      if (!response.ok) {
        if (response.status === 409) setStale(true);
        throw new Error(result.error ?? "Could not save posting settings.");
      }
      setData(result);
      setDraft(result.policy);
      setNotice("Posting settings saved.");
    } catch (reason) {
      if (!controller.signal.aborted) setError(reason instanceof Error ? reason.message : "Could not save posting settings.");
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  if (hidden || (!data && !error && isGroup)) return null;
  const invalidRoles = draft?.authoring === "roles" && !draft.roleIds?.length;
  const unchanged = JSON.stringify(data?.policy) === JSON.stringify(draft);
  const content = <>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {(stale || (!data && error)) && <button className="button button-secondary" type="button"
      onClick={() => { setNotice(""); setReload(value => value + 1); }}>Reload posting settings</button>}
    {!data && !error && <p role="status">Loading posting settings…</p>}
    {data && draft && <form className="community-group-form" onSubmit={event => void save(event)}>
      {isGroup && <p>{data.typePolicy?.enabled === false ? "The group type disables posting." : data.effective.enabled ? "Posting is enabled." : "Posting is disabled."}{" "}
        {data.effective.maxVisibility === "members" ? "Post audience is limited to group members." : "Posts can use the location audience or follow group visibility."}</p>}
      {!data.canEdit && <p>Posting settings are read-only for this group or type.</p>}
      <fieldset className="group-type-behavior-settings" disabled={busy || stale || !data.canEdit}>
        <legend>{isGroup ? "Group overrides" : "Group type defaults"}</legend>
        <PolicyFields draft={draft} data={data} canInherit={isGroup} onChange={setDraft} />
        {isGroup && <label>Default new post alerts
          <select value={draft.postAlertDefault ?? ""} onChange={event => setDraft({ ...draft,
            postAlertDefault: (event.target.value || null) as PostAlertDefault | null,
          })}>
            <option value="">Use existing Feed defaults</option>
            <option value="none">No automatic alerts</option>
            <option value="members">Alert active group members</option>
            <option value="audience">Alert everyone who can read the post</option>
          </select>
        </label>}
        {isGroup && <label>Invitation to post
          <textarea rows={3} maxLength={240} value={draft.postingInvitation ?? ""}
            onChange={event => setDraft({ ...draft, postingInvitation: event.target.value || null })} />
        </label>}
      </fieldset>
      {data.canEdit && <button className="button button-primary" type="submit"
        disabled={busy || stale || unchanged || invalidRoles}>{busy ? "Saving…" : "Save posting settings"}</button>}
    </form>}
  </>;
  return isGroup ? <details className="group-tag-controls"><summary>Posting settings</summary>{content}
    <ExternalFeedSourceSettings key={departmentId + ":" + targetId}
      departmentId={departmentId} csrfToken={csrfToken} groupId={targetId} t={text => text} />
  </details> : content;
}
