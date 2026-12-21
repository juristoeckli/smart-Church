import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { translate } from "./i18n";
import { StaffingGroupChecklist, type StaffingGroupChoice } from "./StaffingGroupChecklist";
import { StaffingRoleCandidateTags } from "./StaffingRoleCandidateTags";

export type ServiceStaffingRole = {
  id: string;
  name: string;
  category?: string;
  description?: string;
  sortOrder?: number;
  calendarTitleAddition?: string;
  eventChatAllowed: boolean;
  sendServiceRequestEmails?: boolean;
  volunteerSwapAllowed?: boolean;
  dutyReminderEmailEnabled?: boolean;
  selfDeclineAllowed?: boolean;
  allowCommentOnConfirmation?: boolean;
  liveRunSheetAllowed?: boolean;
  candidateGroupIds?: string[];
  onlyAssignFromGroups?: boolean;
  allowSelfClaim?: boolean;
  selfClaimGroupIds?: string[];
  candidateTagMatchedContactIds?: string[];
  archivedAt?: string | null;
};

type RoleDraft = Pick<ServiceStaffingRole, "name" | "eventChatAllowed"> & {
  category: string;
  description: string;
  sortOrder: string;
  calendarTitleAddition: string;
  candidateGroupIds: string[];
  onlyAssignFromGroups: boolean;
  allowSelfClaim: boolean;
  selfClaimGroupIds: string[];
  sendServiceRequestEmails: boolean;
  volunteerSwapAllowed: boolean;
  dutyReminderEmailEnabled: boolean;
  selfDeclineAllowed: boolean;
  allowCommentOnConfirmation: boolean;
  liveRunSheetAllowed: boolean;
};
const emptyDraft: RoleDraft = { name: "", category: "", description: "", sortOrder: "", calendarTitleAddition: "", eventChatAllowed: true, candidateGroupIds: [], onlyAssignFromGroups: false, allowSelfClaim: false, selfClaimGroupIds: [], sendServiceRequestEmails: true, volunteerSwapAllowed: true, dutyReminderEmailEnabled: false, selfDeclineAllowed: true, allowCommentOnConfirmation: false, liveRunSheetAllowed: false };
const endpoint = "/api/events/staffing-roles";

function roleDraft(role: ServiceStaffingRole): RoleDraft {
  return {
    name: role.name,
    category: role.category ?? "",
    description: role.description ?? "",
    sortOrder: role.sortOrder === undefined ? "" : String(role.sortOrder),
    calendarTitleAddition: role.calendarTitleAddition ?? "",
    eventChatAllowed: role.eventChatAllowed,
    candidateGroupIds: role.candidateGroupIds ?? [],
    onlyAssignFromGroups: role.onlyAssignFromGroups ?? false,
    allowSelfClaim: role.allowSelfClaim ?? false,
    selfClaimGroupIds: role.selfClaimGroupIds ?? [],
    sendServiceRequestEmails: role.sendServiceRequestEmails ?? true,
    volunteerSwapAllowed: role.volunteerSwapAllowed ?? true,
    dutyReminderEmailEnabled: role.dutyReminderEmailEnabled ?? false,
    selfDeclineAllowed: role.selfDeclineAllowed ?? true,
    allowCommentOnConfirmation: role.allowCommentOnConfirmation ?? false,
    liveRunSheetAllowed: role.liveRunSheetAllowed ?? false,
  };
}

export function useServiceStaffingRoles(departmentId: string, enabled: boolean) {
  const [directory, setDirectory] = useState<{ departmentId: string; roles: ServiceStaffingRole[] }>();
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
        if (!Array.isArray(result?.roles) || result.roles.some(role =>
          !role || typeof role.id !== "string" || typeof role.name !== "string")) throw new Error();
        if (!controller.signal.aborted) setDirectory({ departmentId, roles: result.roles });
      }).catch(() => {
        if (!controller.signal.aborted) setError("Could not load the staffing role catalog.");
      }).finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [departmentId, enabled, revision]);

  return {
    roles: enabled && directory?.departmentId === departmentId ? directory.roles : [], loading, error,
    retry: () => setRevision(current => current + 1),
    onSaved: (role: ServiceStaffingRole) => setDirectory(current => {
      if (current?.departmentId !== departmentId) return current;
      return { departmentId, roles: [...current.roles.filter(item => item.id !== role.id), role]
        .sort((left, right) => Number(Boolean(left.archivedAt)) - Number(Boolean(right.archivedAt))
          || (left.category ?? "").toLocaleLowerCase().localeCompare((right.category ?? "").toLocaleLowerCase())
          || (left.sortOrder ?? Number.MAX_SAFE_INTEGER) - (right.sortOrder ?? Number.MAX_SAFE_INTEGER)
          || left.name.toLocaleLowerCase().localeCompare(right.name.toLocaleLowerCase()) || left.id.localeCompare(right.id)) };
    }),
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

export function StaffingRoleCatalog({ departmentId, csrfToken, catalog, categoryNames, groups, t, onRosterSettingsChanged, onClose }: {
  departmentId: string;
  csrfToken: string;
  catalog: ReturnType<typeof useServiceStaffingRoles>;
  categoryNames: readonly string[];
  groups?: readonly StaffingGroupChoice[];
  t: (message: string) => string;
  onRosterSettingsChanged?: () => void;
  onClose: () => void;
}) {
  const [selectedId, setSelectedId] = useState("");
  const [draft, setDraft] = useState<RoleDraft>(emptyDraft);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selected = catalog.roles.find(role => role.id === selectedId);
  const savedGroupIds = selected?.candidateGroupIds ?? [];
  const candidateGroupsChanged = draft.candidateGroupIds.length !== savedGroupIds.length
    || draft.candidateGroupIds.some((id) => !savedGroupIds.includes(id));
  const savedClaimGroupIds = selected?.selfClaimGroupIds ?? [];
  const claimGroupIdsChanged = draft.selfClaimGroupIds.length !== savedClaimGroupIds.length
    || draft.selfClaimGroupIds.some(id => !savedClaimGroupIds.includes(id));
  const selfClaimChanged = draft.allowSelfClaim !== (selected?.allowSelfClaim ?? false);
  const claimGroupChoices = groups?.filter(group => group.status === "active" && draft.candidateGroupIds.includes(group.id));
  const visibleClaimGroupIds = draft.selfClaimGroupIds.filter(id => claimGroupChoices?.some(group => group.id === id));
  const invalidSelfClaim = draft.allowSelfClaim && (selfClaimChanged || claimGroupIdsChanged || candidateGroupsChanged)
    && (!visibleClaimGroupIds.length || visibleClaimGroupIds.length !== draft.selfClaimGroupIds.length);

  function selectRole(id: string) {
    const role = catalog.roles.find(item => item.id === id);
    setSelectedId(id);
    setDraft(role ? roleDraft(role) : emptyDraft);
    setNotice("");
    setError("");
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (draft.onlyAssignFromGroups && !draft.candidateGroupIds.length) { setError(translate("events.strictGroupsRequired")); return; }
    if (invalidSelfClaim) { setError(translate("events.selfClaimGroupRequired")); return; }
    await mutate(selectedId ? "PUT" : "POST");
  }

  async function mutate(method: "POST" | "PUT" | "DELETE", restore = false) {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const response = await fetch(endpoint + (selectedId ? "/" + encodeURIComponent(selectedId) : ""), {
        method,
        headers: {
          "x-department-id": departmentId, "x-csrf-token": csrfToken,
          ...(method !== "DELETE" ? { "content-type": "application/json" } : {}),
        },
        ...(method === "DELETE" ? {} : { body: JSON.stringify({
          name: (restore ? selected?.name ?? "" : draft.name).trim(),
          category: (restore ? selected?.category ?? "" : draft.category).trim(),
          eventChatAllowed: restore ? selected?.eventChatAllowed : draft.eventChatAllowed,
          ...(restore ? {} : {
            sendServiceRequestEmails: draft.sendServiceRequestEmails,
            volunteerSwapAllowed: draft.volunteerSwapAllowed,
            dutyReminderEmailEnabled: draft.dutyReminderEmailEnabled,
            selfDeclineAllowed: draft.selfDeclineAllowed,
            allowCommentOnConfirmation: draft.allowCommentOnConfirmation,
            liveRunSheetAllowed: draft.liveRunSheetAllowed,
            onlyAssignFromGroups: draft.onlyAssignFromGroups,
            ...(selfClaimChanged ? { allowSelfClaim: draft.allowSelfClaim } : {}),
            ...(claimGroupIdsChanged ? { selfClaimGroupIds: draft.selfClaimGroupIds } : {}),
            description: draft.description.trim(),
            sortOrder: draft.sortOrder === "" ? null : Number(draft.sortOrder),
            calendarTitleAddition: draft.calendarTitleAddition.trim(),
          }),
          ...(restore ? { archived: false } : candidateGroupsChanged ? { candidateGroupIds: draft.candidateGroupIds } : {}),
        }) }),
      });
      const result = await response.json() as ServiceStaffingRole | { error?: string };
      if (!response.ok || !("id" in result)) throw new Error("error" in result ? result.error ?? "Could not save staffing role." : "Could not save staffing role.");
      catalog.onSaved(result);
      if ((selected?.selfDeclineAllowed ?? true) !== (result.selfDeclineAllowed ?? true)
        || (selected?.allowCommentOnConfirmation ?? false) !== (result.allowCommentOnConfirmation ?? false)
        || (selected?.onlyAssignFromGroups ?? false) !== (result.onlyAssignFromGroups ?? false) || candidateGroupsChanged
        || (selected?.allowSelfClaim ?? false) !== (result.allowSelfClaim ?? false) || claimGroupIdsChanged
        || selected?.description !== result.description || selected?.sortOrder !== result.sortOrder) onRosterSettingsChanged?.();
      setSelectedId(result.id);
      setDraft(roleDraft(result));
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
        <label>Category<input list="staffing-category-names" maxLength={80} value={draft.category} disabled={busy}
          onChange={event => setDraft(current => ({ ...current, category: event.target.value }))} /></label>
        <datalist id="staffing-category-names">{categoryNames.map(name => <option key={name} value={name} />)}</datalist>
        <label className="qualification-manager-active"><input type="checkbox" checked={draft.eventChatAllowed} disabled={busy}
          onChange={event => setDraft(current => ({ ...current, eventChatAllowed: event.target.checked }))} />Allow access to event chat</label>
      </div>
      <label>{t("Role description")}<textarea maxLength={500} rows={3} value={draft.description} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, description: event.target.value }))} />
        <small>{t("Shown in the roster and sent in duty requests for this role.")}</small></label>
      <label>{t("Role sort order")}<input type="number" min={0} max={10000} step={1} value={draft.sortOrder} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, sortOrder: event.target.value }))} />
        <small>{t("Lower numbers appear first in this category. Clear the field to use the default order.")}</small></label>
      <label>{t("Calendar title addition")}<input maxLength={120} value={draft.calendarTitleAddition} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, calendarTitleAddition: event.target.value }))} />
        <small>{t("Use [First name], [Last name], or [Last initial].")}</small></label>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.sendServiceRequestEmails} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, sendServiceRequestEmails: event.target.checked }))} />
        {t("Send duty request emails")}</label>
      <p>{t("Volunteers still see duty requests in Smart-Church when emails are off.")}</p>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.dutyReminderEmailEnabled} disabled={busy}
        onChange={(event) => setDraft((current) => ({ ...current, dutyReminderEmailEnabled: event.target.checked }))} />
        {t("Send confirmed duty reminder emails")}</label>
      <p>{t("Volunteers who have confirmed this role can receive reminder emails when they opt in.")}</p>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.selfDeclineAllowed} disabled={busy}
        onChange={(event) => setDraft((current) => ({ ...current, selfDeclineAllowed: event.target.checked }))} />
        {t("Allow volunteers to decline this role")}</label>
      <p>{t("Turn this off if volunteers must contact an event manager to decline. They can still accept assignments.")}</p>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.volunteerSwapAllowed} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, volunteerSwapAllowed: event.target.checked }))} />
        {translate("events.allowRoleSwaps")}</label>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.allowCommentOnConfirmation} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, allowCommentOnConfirmation: event.target.checked }))} />
        {translate("events.allowDutyConfirmationComments")}</label>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.liveRunSheetAllowed} disabled={busy}
        onChange={event => setDraft(current => ({ ...current, liveRunSheetAllowed: event.target.checked }))} />
        {t("Allow this role to control the live run sheet")}</label>
      <p>{t("Volunteers with an active assignment to this role can control the live run sheet for that event.")}</p>
      <StaffingGroupChecklist groups={groups} selectedIds={draft.candidateGroupIds} savedIds={savedGroupIds}
        disabled={busy} legend={t("Candidate groups")}
        explanation={draft.onlyAssignFromGroups ? translate("events.strictGroupsDescription")
          : t("Suggest eligible active group members when scheduling this role. Other eligible volunteers remain available.")}
        onChange={candidateGroupIds => setDraft(current => ({ ...current, candidateGroupIds,
          selfClaimGroupIds: current.selfClaimGroupIds.filter(groupId => candidateGroupIds.includes(groupId)),
        }))} t={t} />
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.onlyAssignFromGroups}
        disabled={busy || (!draft.onlyAssignFromGroups && !draft.candidateGroupIds.length)}
        onChange={event => setDraft(current => ({ ...current, onlyAssignFromGroups: event.target.checked }))} />
        {translate("events.strictGroupsLabel")}</label>
      <small>{draft.candidateGroupIds.length ? translate("events.strictGroupsDescription") : translate("events.strictGroupsRequired")}</small>
      <label className="qualification-manager-active"><input type="checkbox" checked={draft.allowSelfClaim}
        disabled={busy || (!draft.allowSelfClaim && !claimGroupChoices?.length)}
        onChange={event => setDraft(current => ({ ...current, allowSelfClaim: event.target.checked }))} />
        {translate("events.selfClaimOptIn")}</label>
      <small>{translate(claimGroupChoices?.length ? "events.selfClaimConfigHelp" : "events.selfClaimLinkGroups")}</small>
      {draft.allowSelfClaim && <StaffingGroupChecklist groups={claimGroupChoices} selectedIds={visibleClaimGroupIds} savedIds={[]}
        legend={translate("events.selfClaimEligibleGroups")} disabled={busy}
        onChange={selfClaimGroupIds => setDraft(current => ({ ...current, selfClaimGroupIds }))} t={t} />}
      {invalidSelfClaim && <p role="status">{translate("events.selfClaimGroupRequired")}</p>}
      <p>Chat eligibility changes apply to existing event assignments linked to this role.</p>
      {selected?.archivedAt && <p>This role is archived. Existing links and chat settings are kept.</p>}
      {notice && <p role="status">{notice}</p>}
      {error && <p role="alert">{error}</p>}
      <div className="form-actions">
        {selected && (selected.archivedAt
          ? <button className="button button-secondary" type="button" disabled={busy} onClick={() => void mutate("PUT", true)}>Restore role</button>
          : <button className="button button-secondary" type="button" disabled={busy} onClick={() => void mutate("DELETE")}>Archive role</button>)}
        <button className="button button-primary" type="submit" disabled={busy || !draft.name.trim() || invalidSelfClaim || (draft.onlyAssignFromGroups && !draft.candidateGroupIds.length)}>{selected ? "Save role" : "Add role"}</button>
      </div>
    </form>}
    {selected && !selected.archivedAt && !catalog.error && <StaffingRoleCandidateTags key={selected.id}
      departmentId={departmentId} roleId={selected.id} csrfToken={csrfToken} onChanged={catalog.retry} t={t} />}
  </section></div>;
}
