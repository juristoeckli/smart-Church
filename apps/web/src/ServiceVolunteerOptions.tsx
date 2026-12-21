import type { Contact, ServicePosition } from "@smart-church/contracts";
import type { ServiceStaffingRole } from "./StaffingRoleCatalog";

export type StaffingCandidateGroup = { id: string; name: string; memberIds: ReadonlySet<string> };

const personName = (person: Contact) => [person.firstName, person.lastName].filter(Boolean).join(" ");

export function duplicateVolunteerLabels(people: readonly Contact[]) {
  const groups = new Map<string, Contact[]>();
  for (const person of people) {
    if (person.archivedAt) continue;
    const key = personName(person).normalize("NFC").trim().replace(/\s+/gu, " ").toLowerCase();
    const group = groups.get(key) ?? [];
    group.push(person);
    groups.set(key, group);
  }
  const labels = new Map<string, string>();
  for (const [name, group] of groups) {
    if (name && group.length === 1) continue;
    let length = 6;
    const limit = Math.max(...group.map(person => person.id.length));
    while (length < limit && new Set(group.map(person => person.id.slice(0, length))).size < group.length) length++;
    for (const person of group) labels.set(person.id, [personName(person).trim(), "#" + person.id.slice(0, length)].filter(Boolean).join(" · "));
  }
  return labels;
}

export function ServiceVolunteerOptions({ contacts, positions, roles, groups, unavailableContact, labels, t }: {
  labels?: ReadonlyMap<string, string>;
  contacts: readonly Contact[];
  positions: readonly Pick<ServicePosition, "staffingRoleId">[];
  roles: readonly ServiceStaffingRole[];
  groups: readonly StaffingCandidateGroup[];
  unavailableContact?: { id: string; name: string; reason: string };
  t: (message: string) => string;
}) {
  const linkedGroups = positions.flatMap(position => {
    const role = roles.find(item => item.id === position.staffingRoleId);
    if (!role?.candidateGroupIds?.length) return [];
    const groupsForRole = groups.filter(group => role.candidateGroupIds!.includes(group.id));
    const tagMatches = role.candidateTagMatchedContactIds === undefined ? undefined : new Set(role.candidateTagMatchedContactIds);
    return [{ groupsForRole, tagMatches }];
  });
  const suggested: Contact[] = [];
  const others: Contact[] = [];
  for (const contact of contacts) {
    // Each linked role must match at least one of its groups.
    const matches = linkedGroups.length > 0 && linkedGroups.every(({ groupsForRole, tagMatches }) =>
      (!tagMatches || tagMatches.has(contact.id)) && groupsForRole.some(group => group.memberIds.has(contact.id)));
    (matches ? suggested : others).push(contact);
  }
  const options = (people: readonly Contact[]) => people.map((person) =>
    <option key={person.id} value={person.id}>{labels?.get(person.id) ?? <>{person.firstName} {person.lastName}</>}</option>);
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
