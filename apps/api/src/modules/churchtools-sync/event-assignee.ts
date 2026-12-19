export const concealedChurchToolsAssigneeLabel = "Name hidden in ChurchTools";

export const unresolvedChurchToolsAssigneeLabel = "Assigned in ChurchTools (name unavailable)";

export function unresolvedAssignment(personId: unknown, contactId: unknown, name: unknown) {
  return personId && !contactId && !name ? { churchToolsUnresolvedAssignee: true as const } : {};
}

export function isConcealedChurchToolsPerson(person: unknown): boolean {
  return Boolean(person && typeof person === "object" && "icon" in person && person.icon === "user-shield");
}

export function staffingBreakdown(events: readonly { positions: readonly {
  sourceConcealed?: boolean; churchToolsUnresolvedAssignee?: boolean; personId?: string; sourceAssigneeName?: string; sourceResponseStatus?: string;
}[] }[]) {
  const counts = { conflicts: 0, named: 0, idOnly: 0, hidden: 0, vacant: 0, accepted: 0, pending: 0 };
  for (const event of events) for (const slot of event.positions) {
    if (slot.sourceConcealed || slot.sourceAssigneeName === concealedChurchToolsAssigneeLabel) counts.hidden++;
    else if (slot.sourceAssigneeName?.trim()) counts.named++;
    else if (slot.churchToolsUnresolvedAssignee) { counts.conflicts++; continue; }
    else if (slot.personId) counts.idOnly++;
    else { counts.vacant++; continue; }
    if (slot.sourceResponseStatus === "accepted") counts.accepted++;
    if (slot.sourceResponseStatus === "pending") counts.pending++;
  }
  return counts;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

export function staffingPersonIdentity(item: Record<string, unknown>): { id?: string; conflict?: true } {
  if (isConcealedChurchToolsPerson(item.person)) return {};
  const person = record(item.person);
  const domain = person.domainType;
  // A domain object's own ID can identify the wrapper, not the person.
  const nested = domain === "person" ? person.domainIdentifier ?? person.id : domain ? undefined : person.id;
  const values = [item.personId, item.person_id, person.personId, nested]
    .filter(value => value != null && value !== 0 && value !== "0" && value !== "");
  if (!values.length) return {};
  if (domain && domain !== "person") return { conflict: true };
  const ids = values.map(value => typeof value === "string" ? value.trim()
    : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : "");
  if (!ids[0] || ids.some(id => id !== ids[0])) return { conflict: true };
  return { id: ids[0] };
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
