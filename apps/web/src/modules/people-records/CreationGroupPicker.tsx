import { useEffect, useState } from "react";

type GroupChoice = { id: string; name: string; typeId: string; typeName: string; roleName: string };
export type CreationGroupRequest = <T>(path: string, options?: RequestInit) => Promise<T>;

export function CreationGroupPicker({ request, disabled }: { request: CreationGroupRequest; disabled: boolean }) {
  const [groups, setGroups] = useState<GroupChoice[]>([]);
  const [selected, setSelected] = useState<GroupChoice[]>([]);
  const [failed, setFailed] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setFailed(false);
    void request<GroupChoice[]>("/api/people-records/creation-groups", { signal: controller.signal })
      .then(items => { if (!controller.signal.aborted) setGroups(items); })
      .catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [request, reload]);

  if (failed && !selected.length) return <p role="status">
    The initial groups could not be loaded.{" "}
    <button type="button" disabled={disabled} onClick={() => setReload(value => value + 1)}>Retry groups</button>
  </p>;
  if (!groups.length && !selected.length) return null;

  const selectedIds = new Set(selected.map(group => group.id));
  const types = new Map<string, { name: string; groups: GroupChoice[] }>();
  for (const group of groups) {
    if (selectedIds.has(group.id)) continue;
    const existing = types.get(group.typeId);
    if (existing) existing.groups.push(group);
    else types.set(group.typeId, { name: group.typeName, groups: [group] });
  }

  return <fieldset disabled={disabled}>
    <legend>Initial groups</legend>
    <label>Add an initial group<select value="" disabled={selected.length >= 100 || !types.size} onChange={event => {
      const group = groups.find(item => item.id === event.target.value);
      if (group) setSelected(items => [...items, group]);
    }}>
      <option value="">Choose a group</option>
      {[...types.entries()].map(([id, type]) => <optgroup key={id} label={type.name}>
        {type.groups.map(group => <option key={group.id} value={group.id}>{group.name} · {group.roleName}</option>)}
      </optgroup>)}
    </select></label>
    {selected.length > 0 && <ul>
      {selected.map(group => <li key={group.id}>
        <input type="hidden" name="initialGroupId" value={group.id} />
        {group.name} · {group.roleName}{" "}
        <button type="button" aria-label={`Remove ${group.name} from initial groups`}
          onClick={() => setSelected(items => items.filter(item => item.id !== group.id))}>Remove</button>
      </li>)}
    </ul>}
  </fieldset>;
}
