export const concealedChurchToolsAssigneeLabel = "Name hidden in ChurchTools";

export const unresolvedChurchToolsAssigneeLabel = "Assigned in ChurchTools (name unavailable)";

// A stale local link must never override a ChurchTools privacy marker in an event response.
export function visibleEventAssignment<T extends {
  contactId?: string; guestAssigneeName?: string; sourceAssigneeName?: string; sourcePastorName?: string; assigneeName?: string;
}>(position: T, concealed?: boolean) {
  if (!concealed && ![position.sourceAssigneeName, position.sourcePastorName, position.assigneeName, position.guestAssigneeName]
    .some(label => label?.trim() === concealedChurchToolsAssigneeLabel)) return position;
  const { contactId, guestAssigneeName, sourcePastorName, ...role } = position;
  return { ...role, sourceAssigneeName: concealedChurchToolsAssigneeLabel, assigneeName: concealedChurchToolsAssigneeLabel };
}

// Only local contact assignments imply a request when no response was recorded.
export function eventAssignmentResponse(position: { contactId?: string; sourceResponseStatus?: "pending" | "accepted" },
  churchToolsManaged: boolean, response?: { contact_id: string; status: "pending" | "accepted" | "declined" }) {
  if (position.contactId && response?.contact_id === position.contactId) return response.status;
  return position.sourceResponseStatus ?? (position.contactId && !churchToolsManaged ? "pending" : undefined);
}

export function unresolvedAssignment(personId: unknown, contactId: unknown, name: unknown) {
  return personId && !contactId && !name ? { churchToolsUnresolvedAssignee: true as const } : {};
}

export function isConcealedChurchToolsPerson(person: unknown): boolean {
  const entry = record(person);
  return entry.icon === "user-shield" || record(entry.domainAttributes).icon === "user-shield"
    || record(entry.domain_attributes).icon === "user-shield";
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
  const domain = person.domainType ?? person.domain_type;
  if (person.domainType != null && person.domain_type != null && person.domainType !== person.domain_type)
    return { conflict: true };
  // A domain object's own ID can identify the wrapper, not the person.
  const nested = domain === "person" ? person.domainIdentifier ?? person.domain_identifier ?? person.id : domain ? undefined : person.id;
  const values = [item.personId, item.person_id, person.personId, person.person_id, nested,
    domain === "person" ? person.domain_identifier : undefined]
    .filter(value => value != null && value !== 0 && value !== "0" && value !== "");
  if (!values.length) return {};
  if (domain && domain !== "person") return { conflict: true };
  const ids = values.map(value => typeof value === "string" ? value.trim()
    : typeof value === "number" && Number.isSafeInteger(value) ? String(value) : "");
  if (!ids[0] || ids.some(id => id !== ids[0])) return { conflict: true };
  return { id: ids[0] };
}

function fullName(person: Record<string, unknown>) {
  // Match the name variants accepted by the ChurchTools contact importer.
  const first = text(person.firstName) || text(person.first_name) || text(person.firstname) || text(person.givenName);
  const last = text(person.lastName) || text(person.last_name) || text(person.lastname) || text(person.familyName);
  return [first, last].filter(Boolean).join(" ");
}

export function churchToolsAssigneeName(item: Record<string, unknown>, roleName: string) {
  if (isConcealedChurchToolsPerson(item.person)) return concealedChurchToolsAssigneeLabel;
  const person = record(item.person);
  const isPerson = (person.domainType ?? person.domain_type) === "person";
  const attributes = isPerson ? [record(person.domainAttributes), record(person.domain_attributes)] : [];
  const named = text(item.personName) || text(item.person_name) || text(person.name) || text(person.displayName) || text(person.display_name)
    || (isPerson && text(person.title)) || fullName(person)
    || attributes.map(entry => text(entry.displayName) || text(entry.display_name) || fullName(entry)).find(Boolean)
    || attributes.map(entry => text(entry.name)).find(Boolean);
  if (named) return named.slice(0,160);

  // Older event services use name for either a role or a free-text assignee.
  const fallback = text(item.assigneeName) || text(item.assignee_name) || text(item.name);
  const normalize = (value: string) => value.normalize("NFC").replace(/\s+/gu," ").trim().toLowerCase();
  if (!roleName || normalize(fallback) === normalize(roleName)) return "";
  return fallback.slice(0,160);
}
