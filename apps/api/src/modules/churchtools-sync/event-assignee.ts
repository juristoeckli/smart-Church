export const concealedChurchToolsAssigneeLabel = "Name hidden in ChurchTools";

export const unresolvedChurchToolsAssigneeLabel = "Assigned in ChurchTools (name unavailable)";

export function unresolvedAssignment(personId: unknown, contactId: unknown, name: unknown) {
  return personId && !contactId && !name ? { churchToolsUnresolvedAssignee: true as const } : {};
}

export function isConcealedChurchToolsPerson(person: unknown): boolean {
  return Boolean(person && typeof person === "object" && "icon" in person && person.icon === "user-shield");
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function fullName(person: Record<string, unknown>) {
  return [text(person.firstName),text(person.lastName)].filter(Boolean).join(" ");
}

export function churchToolsAssigneeName(item: Record<string, unknown>, roleName: string) {
  if (isConcealedChurchToolsPerson(item.person)) return concealedChurchToolsAssigneeLabel;
  const person = record(item.person);
  const isPerson = person.domainType === "person";
  const named = text(item.personName) || text(person.name) || text(person.displayName)
    || (isPerson && text(person.title)) || fullName(person)
    || (isPerson && fullName(record(person.domainAttributes)));
  if (named) return named.slice(0,160);

  // Older event services use name for either a role or a free-text assignee.
  const fallback = text(item.name);
  const normalize = (value: string) => value.normalize("NFC").replace(/\s+/gu," ").trim().toLowerCase();
  if (!roleName || normalize(fallback) === normalize(roleName)) return "";
  return fallback.slice(0,160);
}
