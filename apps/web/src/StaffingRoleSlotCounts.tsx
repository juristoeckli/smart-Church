import { useState } from "react";
import { applyServiceRoleSlotCounts, serviceRoleSlotLimit, type ServicePlanItem, type ServicePosition, type StaffingRoleSlotDefinition } from "@smart-church/contracts";
import { effectiveServicePlanRoles, roleKey } from "./service-plan-responsibility-ui";
import { translate } from "./i18n";

function isOccupied(position: ServicePosition) {
  return Boolean(position.contactId || position.guestAssigneeName?.trim() || position.churchToolsManaged || position.sourceAssigneeName
    || position.sourcePastorName || position.sourceResponseStatus || position.assigneeName);
}

export function updateStaffingSlotCount(positions: ServicePosition[], role: StaffingRoleSlotDefinition, count: number) {
  return applyServiceRoleSlotCounts(positions, [role], [{ staffingRoleId: role.id, count }], isOccupied) ?? positions;
}

export function updateServicePlanRoleReference(items: ServicePlanItem[], positions: readonly ServicePosition[], previousName?: string, nextName?: string) {
  const name = roleKey(previousName ?? "");
  if (!name || positions.some(position => roleKey(position.name) === name)) return items;
  return items.map(item => {
    const before = effectiveServicePlanRoles(item);
    if (!before.some(role => roleKey(role) === name)) return item;
    const renamed = before.flatMap(role => roleKey(role) === name ? nextName ? [nextName] : [] : [role]);
    const roles = effectiveServicePlanRoles({ responsiblePositions: renamed });
    const responsibilityText = nextName && item.responsibilityText
      ? item.responsibilityText.replace(/\[([^\[\]]+)\]/g, (token, role: string) => roleKey(role) === name ? "[" + nextName + "]" : token)
      : item.responsibilityText;
    return { ...item, responsibilityText, position: roles.length === 1 ? roles[0] : undefined, responsiblePositions: roles.length ? roles : undefined };
  });
}

export function StaffingRoleSlotCounts<Role extends StaffingRoleSlotDefinition & { archivedAt?: string | null }>({ roles, positions, onApply, disabled }: {
  roles: readonly Role[];
  positions: readonly ServicePosition[];
  onApply: (role: Role, count: number) => void;
  disabled?: boolean;
}) {
  const [selectedId, setSelectedId] = useState("");
  const active = roles.filter(role => !role.archivedAt);
  const role = active.find(candidate => candidate.id === selectedId);
  const slots = role ? positions.filter(position => position.staffingRoleId === role.id) : [];
  if (!active.length) return null;
  return <fieldset className="staffing-slot-counts" disabled={disabled}>
    <legend>{translate("events.slotCounts")}</legend>
    <label>{translate("events.slotCountsRole")}<select value={role?.id ?? ""} onChange={event => setSelectedId(event.currentTarget.value)}>
      <option value="">{translate("events.multiStaffChooseRole")}</option>
      {active.map(item => <option value={item.id} key={item.id}>{item.category ? item.category + " · " : ""}{item.name}</option>)}
    </select></label>
    {role && <SlotCountInput key={role.id + ":" + slots.length} current={slots.length}
      min={slots.filter(isOccupied).length} max={serviceRoleSlotLimit - positions.length + slots.length} onApply={count => onApply(role, count)} />}
  </fieldset>;
}

function SlotCountInput({ current, min, max, onApply }: { current: number; min: number; max: number; onApply: (count: number) => void }) {
  const [draft, setDraft] = useState(String(current));
  const count = draft === "" ? NaN : Number(draft);
  return <>
    <label>{translate("events.slotCountsPeople")}<input type="number" inputMode="numeric" step="any" value={draft}
      onChange={event => setDraft(event.currentTarget.value)} onKeyDown={event => {
        if (event.key === "Enter") event.preventDefault();
      }} /></label>
    <button className="button button-secondary" type="button"
      disabled={!Number.isInteger(count) || count < min || count > max || count === current}
      onClick={() => onApply(count)}>{translate("events.slotCountsApply")}</button>
    {min > 0 && count < min && <small role="status">{translate("events.slotCountsAssigned").replace("{count}", String(min))}</small>}
    {count > max && <small role="status">{translate("events.slotCountsLimit").replace("{count}", String(max))}</small>}
  </>;
}
