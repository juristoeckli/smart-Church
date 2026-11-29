import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";

export type ServiceStaffingRole = {
  id: string;
  name: string;
  category?: string;
  eventChatAllowed: boolean;
  archivedAt?: string | null;
};

type RoleDraft = Pick<ServiceStaffingRole, "name" | "eventChatAllowed"> & { category: string };
const emptyDraft: RoleDraft = { name: "", category: "", eventChatAllowed: true };
const endpoint = "/api/events/staffing-roles";

export function useServiceStaffingRoles(departmentId: string, enabled: boolean) {
  const [roles, setRoles] = useState<ServiceStaffingRole[]>([]);
  const [loading, setLoading] = useState(enabled);
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    void fetch(endpoint, { headers: { "x-department-id": departmentId }, cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error();
        const result = await response.json() as { roles: ServiceStaffingRole[] };
        if (!controller.signal.aborted) setRoles(result.roles);
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load the staffing role catalog.");
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [departmentId, enabled, revision]);

  return {
    roles, loading, error,
    retry: () => setRevision(current => current + 1),
    onSaved: (role: ServiceStaffingRole) => setRoles(current => [...current.filter(item => item.id !== role.id), role]
      .sort((left, right) => left.name.localeCompare(right.name) || (left.category ?? "").localeCompare(right.category ?? ""))),
  };
}

export function StaffingRolePicker({ roles, selectedId, onChange }: {
  roles: ServiceStaffingRole[];
  selectedId?: string;
  onChange: (role: ServiceStaffingRole | null) => void;
}) {
  const selected = roles.find(role => role.id === selectedId);
  const activeRoles = roles.filter(role => !role.archivedAt);
  if (!activeRoles.length && !selectedId) return null;
  return <label className="staffing-role-picker">Staffing catalog role<select value={selectedId ?? ""} onChange={event => {
    const id = event.target.value;
    if (!id) onChange(null);
    const role = activeRoles.find(item => item.id === id);
    if (role) onChange(role);
  }}>
    <option value="">Custom role</option>
    {selectedId && (!selected || selected.archivedAt) && <option value={selectedId} disabled>
      {selected ? selected.name + " (archived)" : "Current catalog role"}
    </option>}
    {activeRoles.map(role => <option key={role.id} value={role.id}>
      {role.name}{role.category ? " · " + role.category : ""}
    </option>)}
  </select></label>;
}

export function StaffingRoleCatalog({ departmentId, csrfToken, catalog, onClose }: {
  departmentId: string;
  csrfToken: string;
  catalog: ReturnType<typeof useServiceStaffingRoles>;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<RoleDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = catalog.roles.find(role => role.id === selectedId);

  function selectRole(id: string) {
    const role = catalog.roles.find(item => item.id === id);
    setSelectedId(id);
    setDraft(role ? { name: role.name, category: role.category ?? "", eventChatAllowed: role.eventChatAllowed } : emptyDraft);
    setNotice("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await mutate(selectedId ? "PUT" : "POST");
  }

  async function mutate(method: "POST" | "PUT" | "DELETE", restore = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint + (selectedId ? "/" + encodeURIComponent(selectedId) : ""), {
        method,
        headers: { "content-type": "application/json", "x-department-id": departmentId, "x-csrf-token": csrfToken },
        ...(method === "DELETE" ? {} : { body: JSON.stringify({
          name: (restore ? selected?.name ?? "" : draft.name).trim(),
          category: (restore ? selected?.category ?? "" : draft.category).trim(),
          eventChatAllowed: restore ? selected?.eventChatAllowed : draft.eventChatAllowed,
          ...(restore ? { archived: false } : {}),
        }) }),
      });
      const result = await response.json() as ServiceStaffingRole | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not save staffing role." : "Could not save staffing role.");
      catalog.onSaved(result);
      setSelectedId(result.id);
      setDraft({ name: result.name, category: result.category ?? "", eventChatAllowed: result.eventChatAllowed });
      setNotice(method === "DELETE" ? "Staffing role archived." : restore ? "Staffing role restored." : "Staffing role saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save staffing role.");
    } finally {
      setBusy(false);
    }
  }

  return <div className="modal-backdrop" role="presentation" onMouseDown={event => {
    if (event.target === event.currentTarget && !busy) onClose();
  }}><section className="modal event-details-modal" role="dialog" aria-modal="true" aria-labelledby="staffing-role-catalog-title">
    <div className="modal-heading"><div><h2 id="staffing-role-catalog-title">Staffing roles</h2>
      <p>Manage reusable roles for events and worship plan templates.</p></div>
      <button className="icon-button" type="button" aria-label="Close staffing roles" disabled={busy} onClick={onClose}><X size={18} /></button>
    </div>
    {catalog.loading && <p role="status">Loading staffing roles…</p>}
    {catalog.error && <div><p role="alert">{catalog.error}</p>
      <button className="button button-secondary" type="button" onClick={catalog.retry}>Retry</button></div>}
    {!catalog.loading && !catalog.error && <form className="qualification-manager-list" onSubmit={event => void save(event)}>
      <label>Catalog role<select value={selectedId} disabled={busy} onChange={event => selectRole(event.target.value)}>
        <option value="">New staffing role</option>
        {catalog.roles.map(role => <option key={role.id} value={role.id}>
          {role.name}{role.category ? " · " + role.category : ""}{role.archivedAt ? " (archived)" : ""}
        </option>)}
      </select></label>
      <div className="qualification-manager-fields">
        <label>Name<input required maxLength={80} value={draft.name} disabled={busy}
          onChange={event => setDraft(current => ({ ...current, name: event.target.value }))} /></label>
        <label>Category<input maxLength={80} value={draft.category} disabled={busy}
          onChange={event => setDraft(current => ({ ...current, category: event.target.value }))} /></label>
        <label className="qualification-manager-active"><input type="checkbox" checked={draft.eventChatAllowed} disabled={busy}
          onChange={event => setDraft(current => ({ ...current, eventChatAllowed: event.target.checked }))} />Allow access to event chat</label>
      </div>
      <p>Chat eligibility changes apply to existing event assignments linked to this role.</p>
      {selected?.archivedAt && <p>This role is archived. Existing links and chat settings are kept.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="form-actions">
        {selected && (selected.archivedAt
          ? <button className="button button-secondary" type="button" disabled={busy} onClick={() => void mutate("PUT", true)}>Restore role</button>
          : <button className="button button-secondary" type="button" disabled={busy} onClick={() => void mutate("DELETE")}>Archive role</button>)}
        <button className="button button-primary" type="submit" disabled={busy || !draft.name.trim()}>{selected ? "Save role" : "Add role"}</button>
      </div>
    </form>}
  </section></div>;
}
