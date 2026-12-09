import { useEffect, useRef, useState, type FormEvent } from "react";

export type AudienceKind = "target" | "age";
export type GroupAudience = { id: string; kind: AudienceKind; name: string; sortOrder: number };
export type AudienceValues = { targetGroupId: string | null; ageGroupIds: string[] };
type AudienceRevision = { groupId: string; expectedTargetGroupId: string | null; expectedAgeGroupIds: string[] };
type AudienceAction =
  | { kind: "create"; audienceKind: AudienceKind; name: string }
  | { kind: "rename"; id: string; name: string }
  | { kind: "delete"; id: string }
  | { kind: "order"; audienceKind: AudienceKind; ids: string[]; expectedIds: string[] }
  | ({ kind: "assign" } & AudienceValues & AudienceRevision)
  | ({ kind: "bulk"; groups: AudienceRevision[] } & Partial<AudienceValues>);

type AudienceState = { departmentId: string; audiences: GroupAudience[]; ready: boolean; settled: boolean; busy: boolean; error: string; message: string };
const catalogPath = "/api/groups/audiences";
const noAudiences: GroupAudience[] = [];
const maxAges = 50;
const maxBulkGroups = 100;
export const emptyAudienceValues: AudienceValues = { targetGroupId: null, ageGroupIds: [] };

function orderAudiences(audiences: GroupAudience[]) {
  return audiences.sort((left, right) => left.sortOrder - right.sortOrder);
}

async function loadCatalog(departmentId: string, signal: AbortSignal) {
  const response = await fetch(catalogPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
  if (!response.ok) return null;
  const audiences = await response.json() as GroupAudience[];
  return Array.isArray(audiences) ? audiences : null;
}

export function useGroupAudiences(departmentId: string, csrfToken: string,
  onAssignmentsChanged: (signal: AbortSignal) => Promise<void>, onAudienceDeleted: (id: string, signal: AbortSignal) => Promise<void>,
) {
  const emptyState = (): AudienceState => ({ departmentId, audiences: noAudiences, ready: false, settled: false, busy: false, error: "", message: "" });
  const [state, setState] = useState(emptyState);
  const scope = useRef<{ departmentId: string; controller: AbortController; writing: boolean } | null>(null);

  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    scope.current = { departmentId, controller, writing: false };
    setState(emptyState());
    void loadCatalog(departmentId, signal).then(audiences => {
      if (!signal.aborted && audiences) setState(current => ({ ...current, audiences, ready: true }));
    }).catch(() => { /* The Groups directory can load without an audience catalog. */ }).finally(() => {
      if (!signal.aborted) setState(current => ({ ...current, settled: true }));
    });
    return () => controller.abort();
  }, [departmentId]);

  async function change(action: AudienceAction): Promise<boolean> {
    const currentScope = scope.current;
    if (currentScope?.departmentId !== departmentId || currentScope.writing || currentScope.controller.signal.aborted) return false;
    currentScope.writing = true;
    const signal = currentScope.controller.signal;
    const update = (patch: Partial<AudienceState>) => {
      if (!signal.aborted) setState(current => ({ ...current, ...patch }));
    };
    update({ busy: true, error: "", message: "" });
    try {
      const method = action.kind === "create" ? "POST" : action.kind === "delete" ? "DELETE" : "PUT";
      let path = catalogPath;
      let body: unknown;
      switch (action.kind) {
        case "create":
          body = { name: action.name, kind: action.audienceKind };
          break;
        case "rename":
          path += `/${encodeURIComponent(action.id)}`;
          body = { name: action.name };
          break;
        case "delete":
          path += `/${encodeURIComponent(action.id)}`;
          break;
        case "order":
          path += "/order";
          body = { kind: action.audienceKind, ids: action.ids, expectedIds: action.expectedIds };
          break;
        case "assign":
          path = `/api/groups/${encodeURIComponent(action.groupId)}/audiences`;
          body = { targetGroupId: action.targetGroupId, ageGroupIds: action.ageGroupIds,
            expectedTargetGroupId: action.expectedTargetGroupId, expectedAgeGroupIds: action.expectedAgeGroupIds };
          break;
        case "bulk":
          path = "/api/groups/bulk-audiences";
          body = { targetGroupId: action.targetGroupId, ageGroupIds: action.ageGroupIds, groups: action.groups };
          break;
      }
      const response = await fetch(path, {
        method, signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        if (response.status === 409 && (action.kind === "order" || action.kind === "assign" || action.kind === "bulk")) {
          const [, audiences] = await Promise.all([action.kind === "order" ? undefined : onAssignmentsChanged(signal), loadCatalog(departmentId, signal).catch(() => null)]);
          update({ ...(audiences ? { audiences } : {}), error: "Group audiences changed. Review the refreshed values and try again." });
          return false;
        }
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error ?? "Could not update group audiences.");
      }
      if (signal.aborted) return false;

      if (action.kind === "create" || action.kind === "rename") {
        const item = await response.json() as GroupAudience;
        const refreshed = action.kind === "rename" ? await loadCatalog(departmentId, signal).catch(() => null) : null;
        if (signal.aborted) return false;
        setState(current => ({ ...current, audiences: refreshed ?? (action.kind === "create"
          ? orderAudiences([...current.audiences, item])
          : current.audiences.map(audience => audience.id === item.id ? item : audience)) }));
        update({ message: "Group audience saved." });
      } else if (action.kind === "order") {
        const { ids } = await response.json() as { ids: string[] };
        if (signal.aborted) return false;
        setState(current => ({ ...current, audiences: orderAudiences(current.audiences.map(audience => audience.kind === action.audienceKind
          ? { ...audience, sortOrder: ids.indexOf(audience.id) } : audience)) }));
        update({ message: "Group audience order saved." });
      } else if (action.kind === "delete") {
        setState(current => ({ ...current, audiences: current.audiences.filter(audience => audience.id !== action.id) }));
        await Promise.all([onAssignmentsChanged(signal), onAudienceDeleted(action.id, signal)]);
        update({ message: "Group audience deleted." });
      } else {
        const result = action.kind === "bulk" ? await response.json() as { updatedCount: number } : null;
        if (signal.aborted) return false;
        await onAssignmentsChanged(signal);
        update({ message: result ? `${result.updatedCount} ${result.updatedCount === 1 ? "group updated." : "groups updated."}` : "Group audiences updated." });
      }
      return !signal.aborted;
    } catch (reason) {
      update({ error: reason instanceof Error ? reason.message : "Could not update group audiences." });
      return false;
    } finally {
      currentScope.writing = false;
      update({ busy: false });
    }
  }

  return { ...(state.departmentId === departmentId ? state : emptyState()), change };
}

type AudienceControls = Pick<ReturnType<typeof useGroupAudiences>, "audiences" | "change" | "busy">;

export function GroupAudienceCatalog({ audiences, change, busy, audienceKind }: AudienceControls & { audienceKind: AudienceKind }) {
  const [draft, setDraft] = useState<{ id?: string; name: string } | null>(null);
  const options = audiences.filter(audience => audience.kind === audienceKind);
  const label = audienceKind === "target" ? "target group" : "age group";

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.name.trim() || busy) return;
    const name = draft.name.trim();
    if (await change(draft.id ? { kind: "rename", id: draft.id, name } : { kind: "create", name, audienceKind })) setDraft(null);
  }

  function move(index: number, offset: number) {
    const expectedIds = options.map(item => item.id);
    const ids = expectedIds.slice();
    const nextIndex = index + offset;
    [ids[index], ids[nextIndex]] = [ids[nextIndex], ids[index]];
    void change({ kind: "order", audienceKind, ids, expectedIds });
  }

  return <details className="group-tag-controls">
    <summary>Manage {label}s</summary>
    {draft ? <form className="group-tag-form" onSubmit={save}>
      <label>{audienceKind === "target" ? "Target group name" : "Age group name"}<input required maxLength={80} disabled={busy} value={draft.name}
        onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <div className="community-inline-actions">
        <button type="submit" className="button button-primary" disabled={busy || !draft.name.trim()}>Save {label}</button>
        <button type="button" className="button button-secondary" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form> : <>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => setDraft({ name: "" })}>Create {label}</button>
      {options.length > 0 && <ol className="group-tag-catalog">{options.map((audience, index) => <li key={audience.id}>
        <span data-no-translate>{audience.name}</span>
        <div className="community-inline-actions">
          <button type="button" className="button button-secondary" disabled={busy || index === 0} aria-label={`Move ${audience.name} up`} onClick={() => move(index, -1)}>Move up</button>
          <button type="button" className="button button-secondary" disabled={busy || index === options.length - 1} aria-label={`Move ${audience.name} down`} onClick={() => move(index, 1)}>Move down</button>
          <button type="button" className="button button-secondary" disabled={busy} aria-label={`Rename ${label} ${audience.name}`} onClick={() => setDraft(audience)}>Rename</button>
          <button type="button" className="button button-secondary" disabled={busy} aria-label={`Delete ${label} ${audience.name}`} onClick={() => {
            if (window.confirm(`Delete “${audience.name}” from this location? It will be removed from groups and saved views.`)) void change({ kind: "delete", id: audience.id });
          }}>Delete</button>
        </div>
      </li>)}</ol>}
    </>}
  </details>;
}

function AgeGroups({ audiences, ids, onChange, disabled, legend }: {
  audiences: GroupAudience[]; ids: string[]; onChange: (ids: string[]) => void; disabled?: boolean; legend: string;
}) {
  return <fieldset className="group-tag-choices" disabled={disabled}>
    <legend>{legend}</legend>
    {audiences.filter(item => item.kind === "age").map(item => <label key={item.id}>
      <input type="checkbox" checked={ids.includes(item.id)} disabled={ids.length >= maxAges && !ids.includes(item.id)}
        onChange={event => onChange(event.target.checked ? [...ids, item.id] : ids.filter(id => id !== item.id))} />
      <span data-no-translate>{item.name}</span>
    </label>)}
    {ids.length >= maxAges && <p>Choose up to {maxAges} age groups.</p>}
  </fieldset>;
}

export function GroupAudienceInputs({ audiences, value, onChange, busy, showTarget = true, showAges = true }: {
  audiences: GroupAudience[]; value: AudienceValues; onChange: (values: AudienceValues) => void;
  busy: boolean; showTarget?: boolean; showAges?: boolean;
}) {
  return <>
    {showTarget && <label>Target group<select disabled={busy} value={value.targetGroupId ?? ""}
      onChange={event => onChange({ ...value, targetGroupId: event.target.value || null })}>
      <option value="">No target group</option>
      {value.targetGroupId && !audiences.some(item => item.kind === "target" && item.id === value.targetGroupId) &&
        <option value={value.targetGroupId}>Target group unavailable</option>}
      {audiences.filter(item => item.kind === "target").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>}
    {showAges && audiences.some(item => item.kind === "age") && <AgeGroups audiences={audiences} ids={value.ageGroupIds} legend="Age groups"
      disabled={busy} onChange={ageGroupIds => onChange({ ...value, ageGroupIds })} />}
  </>;
}

export function GroupAudienceFilters({ audiences, target, ages, onTargetChange, onAgesChange }: {
  audiences: GroupAudience[]; target: string; ages: string[]; onTargetChange: (id: string) => void; onAgesChange: (ids: string[]) => void;
}) {
  return <>
    <label className="community-group-status-filter">Group target<select value={target} onChange={event => onTargetChange(event.target.value)}>
      <option value="">All target groups</option><option value="uncategorized">No target group</option>
      {audiences.filter(item => item.kind === "target").map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label>
    {audiences.some(item => item.kind === "age") && <details className="group-tag-controls">
      <summary>{ages.length ? `Filter by age groups (${ages.length})` : "Filter by age groups"}</summary>
      <AgeGroups audiences={audiences} ids={ages} onChange={onAgesChange} legend="Match any selected age group" />
      {ages.length > 0 && <button type="button" className="button button-secondary" onClick={() => onAgesChange([])}>Clear age group filter</button>}
    </details>}
  </>;
}

export function GroupAudienceLabels({ labels, targetGroupId, ageGroupIds, details = false }: {
  labels: ReadonlyMap<string, string>; targetGroupId?: string | null; ageGroupIds?: string[]; details?: boolean;
}) {
  const target = labels.get(targetGroupId ?? "");
  const ages = [...labels].filter(([id]) => ageGroupIds?.includes(id));
  if (!target && ages.length === 0) return null;
  return <span className="group-tag-chips">
    {target && <span className="group-tag-chip">{details && "Target group "}<span data-no-translate>{target}</span></span>}
    {ages.map(([id, age]) => <span className="group-tag-chip" key={id}>{details && "Age group "}<span data-no-translate>{age}</span></span>)}
  </span>;
}

export function GroupAudienceOverview({ audiences, change, busy, groupId, value }: AudienceControls & {
  groupId: string; value: AudienceValues;
}) {
  const [draft, setDraft] = useState(value);
  const revision = [value.targetGroupId, ...value.ageGroupIds.slice().sort()].join(":");
  useEffect(() => setDraft(value), [revision]);
  const changed = draft.targetGroupId !== value.targetGroupId || draft.ageGroupIds.length !== value.ageGroupIds.length ||
    draft.ageGroupIds.some(id => !value.ageGroupIds.includes(id));
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!changed || busy) return;
    void change({ kind: "assign", ...draft, groupId, expectedTargetGroupId: value.targetGroupId, expectedAgeGroupIds: value.ageGroupIds });
  }
  return <details className="group-tag-controls">
    <summary>Edit target and age groups</summary>
    <form className="group-tag-form" onSubmit={submit}>
      <GroupAudienceInputs audiences={audiences} value={draft} onChange={setDraft} busy={busy} />
      <button type="submit" className="button button-secondary" disabled={busy || !changed}>Save group audiences</button>
    </form>
  </details>;
}

export function GroupBulkAudiences({ audiences, change, busy, groups }: AudienceControls & { groups: AudienceRevision[] }) {
  const [applyTarget, setApplyTarget] = useState(false);
  const [applyAges, setApplyAges] = useState(false);
  const [draft, setDraft] = useState(emptyAudienceValues);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || (!applyTarget && !applyAges) || groups.length === 0 || groups.length > maxBulkGroups) return;
    if (await change({ kind: "bulk", groups,
      ...(applyTarget ? { targetGroupId: draft.targetGroupId } : {}), ...(applyAges ? { ageGroupIds: draft.ageGroupIds } : {}),
    })) {
      setApplyTarget(false);
      setApplyAges(false);
      setDraft(emptyAudienceValues);
    }
  }

  return <details className="group-tag-controls">
    <summary>Edit audiences for selected groups</summary>
    <form className="group-tag-form" onSubmit={submit}>
      <label><input type="checkbox" checked={applyTarget} disabled={busy} onChange={event => setApplyTarget(event.target.checked)} /> Set target group</label>
      <label><input type="checkbox" checked={applyAges} disabled={busy} onChange={event => setApplyAges(event.target.checked)} /> Replace age groups</label>
      <GroupAudienceInputs audiences={audiences} value={draft} onChange={setDraft} busy={busy} showTarget={applyTarget} showAges={applyAges} />
      <button type="submit" className="button button-secondary" disabled={busy || (!applyTarget && !applyAges) || groups.length > maxBulkGroups}>Apply group audiences</button>
      {groups.length > maxBulkGroups && <p>Select up to {maxBulkGroups} groups.</p>}
    </form>
  </details>;
}
