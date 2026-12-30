import type { Contact, ServicePlanItem, ServicePosition } from "@smart-church/contracts";

export function visiblePlanTitle(item: Pick<ServicePlanItem, "title" | "songRestricted">) {
  return item.songRestricted ? "Restricted song" : item.title;
}

export function effectiveServicePlanRoles(item: Pick<ServicePlanItem, "position" | "responsiblePositions">): string[] {
  const roles = [...(item.position ? [item.position] : []), ...(item.responsiblePositions ?? [])];
  const seen = new Set<string>();
  return roles.map((role) => role.trim()).filter((role) => {
    const key = roleKey(role);
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export const roleKey = (name: string) => name.trim().normalize("NFC").toLowerCase();

export function personalRoleKeys(positions: readonly ServicePosition[]) {
  return new Set(positions.filter(position => position.canRespond &&
    (position.responseStatus ?? position.sourceResponseStatus) !== "declined").map(position => roleKey(position.name)));
}

export function personalPlanMatcher(positions: readonly ServicePosition[], viewerContactId?: string) {
  const mine = personalRoleKeys(positions);
  return (item: ServicePlanItem) => !item.songRestricted && !item.isSectionHeading && (
    Boolean(viewerContactId && item.responsibleContactIds?.includes(viewerContactId)) ||
    effectiveServicePlanRoles(item).some(role => mine.has(roleKey(role))));
}

type PlanPerson = { id?: string; name: string };

function directPeople(item: Pick<ServicePlanItem, "responsibleContactIds">, contacts: Contact[]): PlanPerson[] {
  return (item.responsibleContactIds ?? []).flatMap(id => {
    const contact = contacts.find(candidate => !candidate.archivedAt && candidate.id.toLowerCase() === id.toLowerCase());
    const name = contact && [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim();
    return contact && name ? [{ id: contact.id, name }] : [];
  });
}

export function servicePlanContactNames(item: Pick<ServicePlanItem, "responsibleContactIds">, contacts: Contact[]) {
  return directPeople(item, contacts).map(person => person.name);
}

function rolePeople(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[], selectedRole?: string): PlanPerson[] {
  const people: PlanPerson[] = [];
  for (const role of effectiveServicePlanRoles(item)) {
    if (selectedRole && roleKey(role) !== roleKey(selectedRole)) continue;
    for (const position of positions) {
      if (roleKey(position.name) !== roleKey(role) || (position.responseStatus ?? position.sourceResponseStatus) === "declined") continue;
      const hidden = "Name hidden in ChurchTools";
      const unavailable = "Assigned in ChurchTools (name unavailable)";
      const labels = [position.assigneeName?.trim(), position.sourceAssigneeName?.trim(), position.sourcePastorName?.trim(), position.guestAssigneeName?.trim()];
      if (labels.includes(hidden) || labels.includes(unavailable)) {
        people.push({ name: labels.includes(hidden) ? hidden : unavailable });
        continue;
      }
      const contact = contacts.find(candidate => candidate.id === position.contactId);
      if (contact?.archivedAt) continue;
      const name = contact && [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim();
      const fallback = position.assigneeName?.trim() || position.guestAssigneeName?.trim() || position.sourceAssigneeName?.trim() || position.sourcePastorName?.trim();
      if (contact && name) people.push({ id: contact.id, name });
      else if (fallback) people.push({ name: fallback });
    }
  }
  return people;
}

export function servicePlanRoleAssignees(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[]) {
  return rolePeople(item, positions, contacts).map(person => person.name);
}

export function servicePlanPeople(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[], selectedRole?: string) {
  const unique = new Map<string, PlanPerson>();
  const people = rolePeople(item, positions, contacts, selectedRole);
  if (!selectedRole) people.push(...directPeople(item, contacts));
  for (const person of people) {
    unique.set(person.id ? "id:" + person.id : "text:" + person.name, person);
  }
  return [...unique.values()];
}

export function additionalCueContacts(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[]) {
  const assigned = new Set(rolePeople(item, positions, contacts).map(person => person.id).filter(Boolean));
  return servicePlanPeople(item, [], contacts).filter(person => !assigned.has(person.id));
}

export function cueAssignmentLines(roles: readonly string[], direct: string[], resolve?: (role: string) => string[]) {
  const lines = roles.map(role => {
    const names = [...new Set(resolve?.(role) ?? [])];
    return names.length ? role + " · " + names.join(", ") : resolve ? role + " —" : role;
  });
  if (direct.length) lines.push("Responsible · " + direct.join(", "));
  return lines;
}

export function servicePlanResponsibilityText(item: ServicePlanItem, assigneesForRole?: (role: string) => string[],
  positions?: readonly ServicePosition[]) {
  const roles = effectiveServicePlanRoles(item);
  return item.responsibilityText?.replace(/\[([^\[\]]+)\]\??/g, (token, name: string) => {
    const role = roles.find(candidate => roleKey(candidate) === roleKey(name));
    if (!role) return token;
    // A name-only reference cannot identify one team when several use the same role.
    const teams = new Set(positions?.filter(slot => roleKey(slot.name) === roleKey(role))
      .map(slot => roleKey(slot.category ?? "")));
    if (teams.size > 1) return token;
    const people = [...new Set(assigneesForRole?.(role) ?? [])];
    return people.length ? people.join(", ") : token;
  });
}
