import { useEffect, useRef, useState, type FormEvent } from "react";
import { Star } from "lucide-react";
import "./group-favorites.css";

type FavoriteState = { scopeKey: string; groupIds: string[]; ready: boolean; busy: boolean; error: string };
const emptyIds: string[] = [];

export function useGroupFavorites(departmentId: string, accountId: string | undefined, csrfToken: string) {
  const scopeKey = accountId ? `${departmentId}:${accountId}` : "";
  const emptyState = (): FavoriteState => ({ scopeKey, groupIds: emptyIds, ready: false, busy: false, error: "" });
  const [state, setState] = useState(emptyState);
  const active = useRef<{ scopeKey: string; controller: AbortController; revision: number; writing: boolean } | null>(null);

  useEffect(() => {
    if (!departmentId || !scopeKey) return;
    const controller = new AbortController();
    const signal = controller.signal;
    const scope = { scopeKey, controller, revision: 0, writing: false };
    active.current = scope;
    setState(emptyState());

    async function load() {
      if (scope.writing) return;
      const request = ++scope.revision;
      try {
        const response = await fetch("/api/groups/favorites", { headers: { "x-department-id": departmentId }, cache: "no-store", signal });
        if (signal.aborted || request !== scope.revision) return;
        if (response.status === 401 || response.status === 403) {
          setState(emptyState());
          return;
        }
        if (!response.ok) return;
        const { groupIds } = await response.json() as { groupIds?: string[] };
        if (!signal.aborted && request === scope.revision && Array.isArray(groupIds)) {
          setState(current => ({ ...current, groupIds: [...new Set(groupIds)], ready: true }));
        }
      } catch { /* The directory can load independently of personal favorites. */ }
    }

    const refresh = () => void load();
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("focus", refresh);
    };
  }, [departmentId, scopeKey]);

  async function change(groupId: string, favorite: boolean): Promise<boolean> {
    const scope = active.current;
    if (!scopeKey || scope?.scopeKey !== scopeKey || scope.writing || scope.controller.signal.aborted || state.scopeKey !== scopeKey || !state.ready) return false;
    const signal = scope.controller.signal;
    scope.writing = true;
    scope.revision += 1;
    setState(current => ({ ...current, busy: true, error: "" }));
    try {
      const response = await fetch(`/api/groups/${encodeURIComponent(groupId)}/favorite`, {
        method: "PUT", signal,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        body: JSON.stringify({ favorite }),
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null) as { error?: string } | null;
        throw new Error(result?.error ?? "Could not update your favorite groups.");
      }
      const result = await response.json() as { favorite: boolean };
      if (signal.aborted) return false;
      setState(current => {
        const remaining = current.groupIds.filter(id => id !== groupId);
        return { ...current, groupIds: result.favorite ? [groupId, ...remaining] : remaining };
      });
      return true;
    } catch (reason) {
      if (!signal.aborted) setState(current => ({ ...current, error: reason instanceof Error ? reason.message : "Could not update your favorite groups." }));
      return false;
    } finally {
      scope.writing = false;
      if (!signal.aborted) setState(current => ({ ...current, busy: false }));
    }
  }

  return { ...(state.scopeKey === scopeKey ? state : emptyState()), change };
}

export function GroupFavoriteButton({ groupName, favorite, disabled, onChange }: {
  groupName: string;
  favorite: boolean;
  disabled: boolean;
  onChange: (favorite: boolean) => void;
}) {
  return <button type="button" className="icon-button group-favorite-button" aria-label={`Favorite ${groupName}`} aria-pressed={favorite}
    title={favorite ? "Remove from favorites" : "Add to favorites"} disabled={disabled} onClick={() => onChange(!favorite)}>
    <Star size={17} fill={favorite ? "currentColor" : "none"} aria-hidden="true" />
  </button>;
}

type FavoriteGroup = { id: string; name: string };

export function GroupFavoritesShelf<Group extends FavoriteGroup>({ groups, groupIds, busy, onOpen, onChange }: {
  groups: Group[];
  groupIds: string[];
  busy: boolean;
  onOpen: (group: Group) => void;
  onChange: (id: string, favorite: boolean) => Promise<boolean>;
}) {
  const [expanded, setExpanded] = useState(true);
  const [draftId, setDraftId] = useState("");
  const byId = new Map(groups.map(group => [group.id, group]));
  const favorites = groupIds.flatMap(id => {
    const group = byId.get(id);
    return group ? [group] : [];
  });
  const choices = groups.filter(group => !groupIds.includes(group.id));
  const availableDraftId = choices.some(group => group.id === draftId) ? draftId : "";

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !availableDraftId) return;
    if (await onChange(availableDraftId, true)) setDraftId("");
  }

  return <details className="group-favorites-shelf" open={expanded} onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary>Favorites <span>({favorites.length})</span></summary>
    {favorites.length ? <ul className="group-favorites-list">
      {favorites.map(group => <li key={group.id}>
        <button type="button" className="button button-secondary" onClick={() => onOpen(group)}><span data-no-translate>{group.name}</span></button>
        <GroupFavoriteButton groupName={group.name} favorite disabled={busy} onChange={value => void onChange(group.id, value)} />
      </li>)}
    </ul> : <p>No favorite groups yet.</p>}
    {choices.length > 0 && <form className="community-inline-actions" onSubmit={add}>
      <label>Choose a group to favorite<select value={availableDraftId} disabled={busy} onChange={event => setDraftId(event.target.value)}>
        <option value="">Select a group</option>
        {choices.map(group => <option key={group.id} value={group.id} data-no-translate>{group.name}</option>)}
      </select></label>
      <button type="submit" className="button button-secondary" disabled={busy || !availableDraftId}>Add to favorites</button>
    </form>}
  </details>;
}
