import type { Contact, ServicePosition } from "@smart-church/contracts";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";

export type StaffingCandidateGroup = { id: string; name: string; memberIds: ReadonlySet<string> };

export function ServiceVolunteerOptions({ contacts, positions, roles, groups, unavailableContact, t }: {
  contacts: readonly Contact[];
  positions: readonly Pick<ServicePosition, "staffingRoleId">[];
  roles: readonly ServiceStaffingRole[];
  groups: readonly StaffingCandidateGroup[];
  unavailableContact?: { id: string; name: string; reason: string };
  t: (message: string) => string;
}) {
  const linkedGroups = positions.flatMap((position) => {
    const ids = roles.find((role) => role.id === position.staffingRoleId)?.candidateGroupIds;
    return ids?.length ? [groups.filter((group) => ids.includes(group.id))] : [];
  });
  const suggested: Contact[] = [];
  const others: Contact[] = [];
  for (const contact of contacts) {
    // Each linked role must match at least one of its groups.
    const matches = linkedGroups.length > 0 && linkedGroups.every((roleGroups) => roleGroups.some((group) => group.memberIds.has(contact.id)));
    (matches ? suggested : others).push(contact);
  }
  const options = (people: readonly Contact[]) => people.map((person) =>
    <option key={person.id} value={person.id}>{person.firstName} {person.lastName}</option>);
  return <>
    {suggested.length > 0 && <optgroup label={t("Suggested volunteers")}>{options(suggested)}</optgroup>}
    {suggested.length > 0 && others.length > 0
      ? <optgroup label={t("Other eligible volunteers")}>{options(others)}</optgroup>
      : options(others)}
    {unavailableContact && <option value={unavailableContact.id} disabled>
      {unavailableContact.name} · {t(unavailableContact.reason)}
    </option>}
  </>;
}
