import type { Contact, ServiceEvent, ServicePosition } from "@smart-church/contracts";

export function responsibleIdsForEvent(event: ServiceEvent) {
  return [...new Set(event.responsibleContactIds ?? (event.responsibleContactId ? [event.responsibleContactId] : []))];
}

export function staffingDirectory(contacts: readonly Contact[]) {
  return new Map(contacts.filter(contact => !contact.archivedAt).map(contact =>
    [contact.id, [contact.firstName, contact.lastName].filter(Boolean).join(" ").trim()]));
}

export function responsiblePeople(event: ServiceEvent, directory: ReadonlyMap<string, string>) {
  return responsibleIdsForEvent(event).flatMap(id => {
    const name = directory.get(id);
    return name ? [{ id, name }] : [];
  });
}

export function staffingAssignment(position: ServicePosition, directory: ReadonlyMap<string, string>) {
  const hidden = position.assigneeName === "Name hidden in ChurchTools";
  const contactId = !hidden && position.contactId && directory.get(position.contactId) ? position.contactId : undefined;
  const assignee = (contactId && directory.get(contactId)) || position.assigneeName?.trim()
    || position.guestAssigneeName?.trim() || (position.contactId ? "Assigned person unavailable" : "");
  const status = position.responseStatus === "accepted" ? "Confirmed" : position.responseStatus === "declined" ? "Declined"
    : !assignee ? "Unfilled" : position.contactId || position.responseStatus === "pending" ? "Requested" : "Assigned";
  return { assignee, contactId, status };
}
