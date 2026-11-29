import type { Contact, ServicePlanItem, ServicePosition } from "@smart-church/contracts";

export function effectiveServicePlanRoles(item: Pick<ServicePlanItem, "position" | "responsiblePositions">): string[] {
  const roles = [...(item.position ? [item.position] : []), ...(item.responsiblePositions ?? [])];
  const seen = new Set<string>();
  return roles.map((role) => role.trim()).filter((role) => {
    const key = role.toLocaleLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function servicePlanContactNames(item: Pick<ServicePlanItem, "responsibleContactIds">, contacts: Contact[]): string[] {
  return (item.responsibleContactIds ?? []).flatMap((id) => {
    const contact = contacts.find((candidate) => candidate.id.toLowerCase() === id.toLowerCase());
    return contact ? [`${contact.firstName} ${contact.lastName}`.trim()] : [];
  });
}

export function servicePlanRoleAssignees(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[]): string[] {
  return effectiveServicePlanRoles(item).flatMap((role) => positions.flatMap((position) => {
    if (position.name.trim().toLocaleLowerCase() !== role.toLocaleLowerCase()) return [];
    const contact = contacts.find((candidate) => candidate.id === position.contactId);
    const name = contact ? `${contact.firstName} ${contact.lastName}`.trim() : position.assigneeName ?? position.sourceAssigneeName;
    return name ? [name] : [];
  }));
}

export function servicePlanResponsibilityText(item: ServicePlanItem, assigneesForRole?: (role: string) => string[]) {
  const roles = effectiveServicePlanRoles(item);
  return item.responsibilityText?.replace(/\[([^\[\]]+)\]\??/g, (token, name: string) => {
    const role = roles.find(candidate => candidate.toLocaleLowerCase() === name.trim().toLocaleLowerCase());
    if (!role) return token;
    const people = [...new Set(assigneesForRole?.(role) ?? [])];
    return people.length ? people.join(", ") : token;
  });
}
