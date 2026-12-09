import { useEffect, useRef, useState, type FormEvent } from "react";
import "./group-tags.css";

export type GroupTag = { id: string; name: string; color: string; description: string };
type TagDraft = Omit<GroupTag, "id">;
type TagAction =
  | { kind: "create"; draft: TagDraft; groupId?: string }
  | { kind: "update"; draft: TagDraft; tagId: string }
  | { kind: "delete"; tagId: string }
  | { kind: "assign"; groupId: string; tagIds: string[]; expectedTagIds: string[] };

type TagState = { departmentId: string; tags: GroupTag[]; ready: boolean; busy: boolean; message: string; error: string };
const noTags: GroupTag[] = [];
const noIds: string[] = [];
const emptyDraft: TagDraft = { name: "", color: "#2563eb", description: "" };
const maxTags = 50;

export function useGroupTags(departmentId: string, csrfToken: string, onAssignmentsChanged: (signal: AbortSignal) => Promise<void>, onTagDeleted: (tagId: string, signal: AbortSignal) => Promise<void>) {
  function emptyState(): TagState {
    return { departmentId, tags: noTags, ready: false, busy: false, message: "", error: "" };
  }
  const [state, setState] = useState<TagState>(emptyState);
  const scope = useRef<{ departmentId: string; controller: AbortController; mutation: boolean } | null>(null);

  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    scope.current = { departmentId, controller, mutation: false };
    setState(emptyState());
    void fetch("/api/groups/tags", { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) return;
        const tags = await response.json() as GroupTag[];
        if (!controller.signal.aborted && Array.isArray(tags)) setState(current => ({ ...current, tags, ready: true }));
      }).catch(() => { /* Older servers do not have a tag catalog endpoint. */ });
    return () => controller.abort();
  }, [departmentId]);

  async function change(action: TagAction): Promise<boolean> {
    const currentScope = scope.current;
    if (currentScope?.departmentId !== departmentId || currentScope.mutation || currentScope.controller.signal.aborted) return false;
    const signal = currentScope.controller.signal;
    currentScope.mutation = true;
    const update = (patch: Partial<TagState>) => {
      if (!signal.aborted) setState(current => ({ ...current, ...patch }));
    };
    update({ busy: true, error: "", message: "" });

    try {
      const endpoint = action.kind === "assign" ? `/api/groups/${encodeURIComponent(action.groupId)}/tags`
        : "/api/groups/tags" + ("tagId" in action ? `/${encodeURIComponent(action.tagId)}` : "");
      const method = action.kind === "create" ? "POST" : action.kind === "delete" ? "DELETE" : "PUT";
      const body = action.kind === "assign" ? { tagIds: action.tagIds, expectedTagIds: action.expectedTagIds }
        : action.kind === "create" ? { ...action.draft, groupId: action.groupId }
        : action.kind === "update" ? action.draft : undefined;
      const response = await fetch(endpoint, {
        method, signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        if (response.status === 409 && action.kind === "assign") {
          await onAssignmentsChanged(signal);
          update({ error: "These group tags changed. Review the refreshed tags and try again." });
          return false;
        }
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error ?? "Could not update group tags.");
      }
      if (signal.aborted) return false;

      if (action.kind === "create" || action.kind === "update") {
        const tag = await response.json() as GroupTag;
        if (signal.aborted) return false;
        setState(current => ({ ...current, tags: [...current.tags.filter(item => item.id !== tag.id), tag].sort((a, b) => a.name.localeCompare(b.name)) }));
      }
      if (action.kind === "delete") {
        setState(current => ({ ...current, tags: current.tags.filter(tag => tag.id !== action.tagId) }));
        await Promise.all([onAssignmentsChanged(signal), onTagDeleted(action.tagId, signal)]);
      } else if (action.kind === "assign" || (action.kind === "create" && action.groupId)) {
        await onAssignmentsChanged(signal);
      }
      update({ message: action.kind === "delete" ? "Group tag deleted." : action.kind === "assign" ? "Group tags updated." : "Group tag saved." });
      return !signal.aborted;
    } catch (reason) {
      update({ error: reason instanceof Error ? reason.message : "Could not update group tags." });
      return false;
    } finally {
      currentScope.mutation = false;
      update({ busy: false });
    }
  }

  return { ...(state.departmentId === departmentId ? state : emptyState()), change };
}

export function GroupTagChips({ tags, tagIds, showDescription = false }: { tags: GroupTag[]; tagIds?: string[]; showDescription?: boolean }) {
  const assigned = tags.filter(tag => tagIds?.includes(tag.id));
  if (!assigned.length) return null;
  return <span className="group-tag-chips">
    {assigned.map(tag => <span className="group-tag-chip" data-no-translate key={tag.id} title={tag.description || undefined}>
      {tag.color && /^#[0-9a-f]{6}$/i.test(tag.color) && <span className="group-tag-dot" style={{ backgroundColor: tag.color }} aria-hidden="true" />}
      {tag.name}{showDescription && tag.description && <span className="group-tag-description">{tag.description}</span>}
    </span>)}
  </span>;
}

export function GroupTagFilter({ tags, selectedIds, onChange }: { tags: GroupTag[]; selectedIds: string[]; onChange: (ids: string[]) => void }) {
  if (!tags.length) return null;
  return <details className="group-tag-controls">
    <summary>{selectedIds.length ? `Filter by tags (${selectedIds.length})` : "Filter by tags"}</summary>
    <fieldset className="group-tag-choices">
      <legend>Match any selected tag</legend>
      {tags.map(tag => <label key={tag.id}><input type="checkbox" checked={selectedIds.includes(tag.id)}
        disabled={selectedIds.length >= maxTags && !selectedIds.includes(tag.id)} onChange={event => {
        onChange(event.target.checked ? [...selectedIds, tag.id] : selectedIds.filter(id => id !== tag.id));
      }} /><span data-no-translate>{tag.name}</span></label>)}
      {selectedIds.length >= maxTags && <p>Choose up to {maxTags} tags.</p>}
      {selectedIds.length > 0 && <button type="button" className="button button-secondary" onClick={() => onChange([])}>Clear tag filter</button>}
    </fieldset>
  </details>;
}

function GroupTagForm({ initial, submitLabel, busy, onSubmit, onCancel }: {
  initial: TagDraft; submitLabel: string; busy: boolean; onSubmit: (draft: TagDraft) => Promise<void>; onCancel: () => void;
}) {
  const [draft, setDraft] = useState(initial);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!busy && draft.name.trim()) void onSubmit({ ...draft, name: draft.name.trim(), description: draft.description.trim() });
  }
  return <form className="group-tag-form" onSubmit={submit}>
    <label>Tag name<input required value={draft.name} maxLength={80} disabled={busy} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
    <label>Description<textarea value={draft.description} maxLength={500} rows={2} disabled={busy} onChange={event => setDraft({ ...draft, description: event.target.value })} /></label>
    <label>Tag color<input type="color" value={draft.color} disabled={busy} onChange={event => setDraft({ ...draft, color: event.target.value })} /></label>
    <div className="group-tag-actions">
      <button type="submit" className="button button-primary" disabled={busy || !draft.name.trim()}>{submitLabel}</button>
      <button type="button" className="button button-secondary" disabled={busy} onClick={onCancel}>Cancel</button>
    </div>
  </form>;
}

type TagControls = Pick<ReturnType<typeof useGroupTags>, "tags" | "change" | "busy">;

export function GroupTagCatalog({ tags, change, busy }: TagControls) {
  const [editing, setEditing] = useState<GroupTag | "new" | null>(null);
  return <details className="group-tag-controls">
    <summary>Manage group tags</summary>
    {editing ? <GroupTagForm key={editing === "new" ? "new" : editing.id} initial={editing === "new" ? emptyDraft : editing} submitLabel="Save group tag" busy={busy}
      onCancel={() => setEditing(null)} onSubmit={async draft => {
        const saved = await change(editing === "new" ? { kind: "create", draft } : { kind: "update", tagId: editing.id, draft });
        if (saved) setEditing(null);
      }} /> : <>
      <button type="button" className="button button-secondary" disabled={busy} onClick={() => setEditing("new")}>Create group tag</button>
      {tags.length > 0 && <ul className="group-tag-catalog">
        {tags.map(tag => <li key={tag.id}>
          <GroupTagChips tags={[tag]} tagIds={[tag.id]} showDescription />
          <div className="group-tag-actions">
            <button type="button" className="button button-secondary" disabled={busy} onClick={() => setEditing(tag)} aria-label={`Edit group tag ${tag.name}`}>Edit</button>
            <button type="button" className="button button-secondary" disabled={busy} aria-label={`Delete group tag ${tag.name}`} onClick={() => {
              if (window.confirm(`Delete “${tag.name}” from this location? It will be removed from groups and saved views.`)) void change({ kind: "delete", tagId: tag.id });
            }}>Delete</button>
          </div>
        </li>)}
      </ul>}
    </>}
  </details>;
}

export function GroupTagOverview({ tags, tagIds = noIds, groupId, canManage, busy, change }: TagControls & {
  tagIds?: string[]; groupId: string; canManage: boolean;
}) {
  const [newTag, setNewTag] = useState(false);
  const assigned = tags.filter(tag => tagIds.includes(tag.id));
  const available = tags.filter(tag => !tagIds.includes(tag.id));
  if (!canManage && assigned.length === 0) return null;

  function save(next: string[]) {
    void change({ kind: "assign", groupId, tagIds: next, expectedTagIds: tagIds });
  }

  return <section className="group-tag-overview">
    <h3>Group tags</h3>
    <GroupTagChips tags={assigned} tagIds={tagIds} showDescription />
    {canManage && <details className="group-tag-controls">
      <summary>Edit assigned tags</summary>
      {tagIds.length >= maxTags && <p>A group can have up to {maxTags} tags.</p>}
      {available.length > 0 && <label>Add an existing tag<select value="" disabled={busy || tagIds.length >= maxTags} onChange={event => {
        if (event.target.value) save([...tagIds, event.target.value]);
      }}><option value="">Select a tag</option>{available.map(tag => <option key={tag.id} value={tag.id}>{tag.name}</option>)}</select></label>}
      {assigned.length > 0 && <div className="group-tag-actions">
        {assigned.map(tag => <button key={tag.id} type="button" className="button button-secondary" disabled={busy}
          onClick={() => save(tagIds.filter(id => id !== tag.id))}>Remove <span data-no-translate>{tag.name}</span></button>)}
      </div>}
      {newTag ? <GroupTagForm initial={emptyDraft} submitLabel="Create and assign tag" busy={busy || tagIds.length >= maxTags} onCancel={() => setNewTag(false)} onSubmit={async draft => {
        if (await change({ kind: "create", draft, groupId })) setNewTag(false);
      }} /> : <button type="button" className="button button-secondary" disabled={busy || tagIds.length >= maxTags} onClick={() => setNewTag(true)}>Create and assign a tag</button>}
    </details>}
  </section>;
}
