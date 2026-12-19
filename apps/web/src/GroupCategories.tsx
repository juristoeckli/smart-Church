import { useEffect, useRef, useState, type FormEvent } from "react";

export type GroupCategory = { id: string; name: string };
type GroupCategoryAssignment = { groupId: string; expectedCategoryId: string | null };
type CategoryAction =
  | { kind: "create"; name: string }
  | { kind: "rename"; categoryId: string; name: string }
  | { kind: "delete"; categoryId: string }
  | ({ kind: "assign"; categoryId: string | null } & GroupCategoryAssignment)
  | { kind: "bulk"; categoryId: string | null; groups: GroupCategoryAssignment[] };

type CategoryState = { departmentId: string; categories: GroupCategory[]; ready: boolean; settled: boolean; busy: boolean; error: string; message: string };
const categoriesPath = "/api/groups/categories";
const emptyCategories: GroupCategory[] = [];
const maxBulkGroups = 100;

async function loadCategoryCatalog(departmentId: string, signal: AbortSignal) {
  const response = await fetch(categoriesPath, { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
  if (!response.ok) return null;
  const categories = await response.json() as GroupCategory[];
  return Array.isArray(categories) ? categories : null;
}

export function useGroupCategories(departmentId: string, csrfToken: string,
  onAssignmentsChanged: (signal: AbortSignal) => Promise<void>, onCategoryDeleted: (categoryId: string, signal: AbortSignal) => Promise<void>,
) {
  const emptyState = (): CategoryState => ({ departmentId, categories: emptyCategories, ready: false, settled: false, busy: false, error: "", message: "" });
  const [state, setState] = useState(emptyState);
  const scope = useRef<{ departmentId: string; controller: AbortController; writing: boolean } | null>(null);

  useEffect(() => {
    if (!departmentId) return;
    const controller = new AbortController();
    const signal = controller.signal;
    scope.current = { departmentId, controller, writing: false };
    setState(emptyState());
    void loadCategoryCatalog(departmentId, signal)
      .then(categories => {
        if (!signal.aborted && categories) setState(current => ({ ...current, categories, ready: true }));
      }).catch(() => { /* Categories are unavailable when using an older server. */ }).finally(() => {
        if (!signal.aborted) setState(current => ({ ...current, settled: true }));
      });
    return () => controller.abort();
  }, [departmentId]);

  async function change(action: CategoryAction): Promise<boolean> {
    const currentScope = scope.current;
    if (currentScope?.departmentId !== departmentId || currentScope.writing || currentScope.controller.signal.aborted) return false;
    currentScope.writing = true;
    const signal = currentScope.controller.signal;
    const update = (patch: Partial<CategoryState>) => {
      if (!signal.aborted) setState(current => ({ ...current, ...patch }));
    };
    update({ busy: true, error: "", message: "" });
    try {
      const path = action.kind === "assign" ? `/api/groups/${encodeURIComponent(action.groupId)}/category`
        : action.kind === "bulk" ? "/api/groups/bulk-category"
        : action.kind === "create" ? categoriesPath : `${categoriesPath}/${encodeURIComponent(action.categoryId)}`;
      const method = action.kind === "create" ? "POST" : action.kind === "delete" ? "DELETE" : "PUT";
      const body = action.kind === "assign" ? { categoryId: action.categoryId, expectedCategoryId: action.expectedCategoryId }
        : action.kind === "bulk" ? { categoryId: action.categoryId, groups: action.groups }
        : "name" in action ? { name: action.name } : undefined;
      const response = await fetch(path, {
        method, signal,
        headers: { "x-department-id": departmentId, "x-csrf-token": csrfToken, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });
      if (!response.ok) {
        if (response.status === 409 && (action.kind === "assign" || action.kind === "bulk")) {
          const [, categories] = await Promise.all([onAssignmentsChanged(signal), loadCategoryCatalog(departmentId, signal).catch(() => null)]);
          update({ ...(categories ? { categories } : {}), error: "These group categories changed. Review the refreshed categories and try again." });
          return false;
        }
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error ?? "Could not update group categories.");
      }
      if (signal.aborted) return false;

      if (action.kind === "create" || action.kind === "rename") {
        const category = await response.json() as GroupCategory;
        if (signal.aborted) return false;
        setState(current => ({ ...current, categories: [...current.categories.filter(item => item.id !== category.id), category].sort((a, b) => a.name.localeCompare(b.name)) }));
        update({ message: "Group category saved." });
      } else if (action.kind === "delete") {
        setState(current => ({ ...current, categories: current.categories.filter(category => category.id !== action.categoryId) }));
        await Promise.all([onAssignmentsChanged(signal), onCategoryDeleted(action.categoryId, signal)]);
        update({ message: "Group category deleted." });
      } else {
        const result = action.kind === "bulk" ? await response.json() as { updatedCount: number } : null;
        if (signal.aborted) return false;
        await onAssignmentsChanged(signal);
        update({ message: result ? `${result.updatedCount} ${result.updatedCount === 1 ? "group updated." : "groups updated."}` : "Group category updated." });
      }
      return !signal.aborted;
    } catch (reason) {
      update({ error: reason instanceof Error ? reason.message : "Could not update group categories." });
      return false;
    } finally {
      currentScope.writing = false;
      update({ busy: false });
    }
  }

  return { ...(state.departmentId === departmentId ? state : emptyState()), change };
}

type CategoryControls = Pick<ReturnType<typeof useGroupCategories>, "categories" | "change" | "busy">;

export function GroupCategoryCatalog({ categories, change, busy }: CategoryControls) {
  const [draft, setDraft] = useState<{ id?: string; name: string } | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft?.name.trim() || busy) return;
    const name = draft.name.trim();
    const saved = await change(draft.id ? { kind: "rename", categoryId: draft.id, name } : { kind: "create", name });
    if (saved) setDraft(null);
  }

  return <details className="group-tag-controls">
    <summary>Manage group categories</summary>
    {draft ? <form className="group-tag-form" onSubmit={save}>
      <label>Category name<input required maxLength={80} disabled={busy} value={draft.name} onChange={event => setDraft({ ...draft, name: event.target.value })} /></label>
      <div className="community-inline-actions">
        <button className="button button-primary" type="submit" disabled={busy || !draft.name.trim()}>Save category</button>
        <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft(null)}>Cancel</button>
      </div>
    </form> : <>
      <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft({ name: "" })}>Create group category</button>
      {categories.length > 0 && <ul className="group-tag-catalog">
        {categories.map(category => <li key={category.id}>
          <span data-no-translate>{category.name}</span>
          <div className="community-inline-actions">
            <button className="button button-secondary" type="button" disabled={busy} onClick={() => setDraft(category)} aria-label={`Rename category ${category.name}`}>Rename</button>
            <button className="button button-secondary" type="button" disabled={busy} aria-label={`Delete category ${category.name}`} onClick={() => {
              if (window.confirm(`Delete “${category.name}” from this location? It will be removed from groups and saved views.`)) void change({ kind: "delete", categoryId: category.id });
            }}>Delete</button>
          </div>
        </li>)}
      </ul>}
    </>}
  </details>;
}

export function GroupCategoryOverview({ categories, change, busy, groupId, categoryId, canManage }: CategoryControls & {
  groupId: string; categoryId: string | null; canManage: boolean;
}) {
  const category = categories.find(item => item.id === categoryId);
  return <div className="group-tag-overview">
    {canManage ? <label className="community-group-status-filter">Assigned category<select disabled={busy} value={categoryId ?? ""} onChange={event => {
      void change({ kind: "assign", groupId, expectedCategoryId: categoryId, categoryId: event.target.value || null });
    }}>
      <option value="">Uncategorized</option>
      {categoryId && !category && <option value={categoryId}>Current category</option>}
      {categories.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
    </select></label> : <p>Category {category ? <strong data-no-translate>{category.name}</strong> : categoryId ? "unavailable" : "Uncategorized"}</p>}
  </div>;
}

export function GroupBulkCategory({ categories, change, busy, groups }: CategoryControls & { groups: GroupCategoryAssignment[] }) {
  const [draft, setDraft] = useState("");
  const choice = draft === "uncategorized" || categories.some(category => category.id === draft) ? draft : "";

  async function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !choice || groups.length === 0 || groups.length > maxBulkGroups) return;
    if (await change({ kind: "bulk", categoryId: choice === "uncategorized" ? null : choice, groups })) setDraft("");
  }

  return <form className="community-inline-actions" onSubmit={apply}>
    <label>Category for selected groups<select value={choice} disabled={busy} onChange={event => setDraft(event.target.value)}>
      <option value="">Choose a category</option>
      <option value="uncategorized">Uncategorized</option>
      {categories.map(category => <option key={category.id} value={category.id}>{category.name}</option>)}
    </select></label>
    <button className="button button-secondary" type="submit" disabled={busy || !choice || groups.length > maxBulkGroups}>Apply category</button>
    {groups.length > maxBulkGroups && <p>Select up to {maxBulkGroups} groups.</p>}
  </form>;
}
