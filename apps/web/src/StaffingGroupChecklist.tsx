import type { ChurchGroup } from "@smart-church/contracts";

export type StaffingGroupChoice = Pick<ChurchGroup, "id" | "name" | "status">;
const maxGroups = 20;

export function StaffingGroupChecklist({ groups, selectedIds, savedIds, onChange, disabled, legend, explanation, t }: {
  groups?: readonly StaffingGroupChoice[];
  selectedIds: readonly string[];
  savedIds: readonly string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
  legend: string;
  explanation?: string;
  t: (message: string) => string;
}) {
  const activeGroups = (groups ?? []).filter((group) => group.status === "active");
  const unavailableIds = [...new Set([...selectedIds, ...savedIds])]
    .filter((id) => !activeGroups.some((group) => group.id === id));
  const atLimit = selectedIds.length >= maxGroups;

  function control(id: string, name: string, unavailable = false) {
    const checked = selectedIds.includes(id);
    return <label key={id}>
      <input type="checkbox" checked={checked} disabled={!groups || (!checked && atLimit)}
        onChange={(event) => onChange(event.target.checked ? [...selectedIds, id] : selectedIds.filter((item) => item !== id))} />
      <span>{name}{unavailable && groups && <small>{t("Inactive or unavailable")}</small>}</span>
    </label>;
  }

  return <fieldset disabled={disabled}>
    <legend>{legend}</legend>
    {explanation && <p>{explanation}</p>}
    {!groups && <p>{t("Group list is unavailable. Saved selections are kept.")}</p>}
    {groups && !activeGroups.length && <p>{t("No active groups are available.")}</p>}
    <div className="service-asset-list">
      {activeGroups.map((group) => control(group.id, group.name))}
      {unavailableIds.map((id) => control(id, groups?.find((group) => group.id === id)?.name ?? t("Unavailable group"), true))}
    </div>
    {atLimit && <p role="status">{t("You can select up to 20 groups.")}</p>}
  </fieldset>;
}
