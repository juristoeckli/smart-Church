import type { Contact, ServicePlanItem } from "@smart-church/contracts";
import { effectiveServicePlanRoles } from "./service-plan-responsibility-ui";

type Role = { name: string };
type Props = {
  item: ServicePlanItem;
  contacts: Contact[];
  roles: Role[];
  onChange: (patch: Partial<ServicePlanItem>) => void;
};

const MAX_ASSIGNEES = 20;
const contactName = (contact: Contact) => `${contact.firstName} ${contact.lastName}`.trim();

export function ServicePlanResponsibilityEditor({ item, contacts, roles, onChange }: Props) {
  const contactIds = item.responsibleContactIds ?? [];
  const selectedRoles = effectiveServicePlanRoles(item);
  const availableRoles = [...new Set(roles.map((role) => role.name.trim()))].filter((name) => name && !selectedRoles.some((selected) => selected.toLocaleLowerCase() === name.toLocaleLowerCase()));
  const selectedContactIds = new Set(contactIds.map((id) => id.toLowerCase()));
  const availableContacts = contacts.filter((contact) => !contact.archivedAt && !selectedContactIds.has(contact.id.toLowerCase()));

  function setRoles(next: string[]) {
    onChange({ responsiblePositions: next.length ? next : undefined, position: next.length === 1 ? next[0] : undefined });
  }

  function moveRole(index: number, offset: number) {
    const next = [...selectedRoles];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    setRoles(next);
  }

  function moveContact(index: number, offset: number) {
    const next = [...contactIds];
    [next[index], next[index + offset]] = [next[index + offset], next[index]];
    onChange({ responsibleContactIds: next });
  }

  return <fieldset className="service-plan-responsibility-editor">
    <legend>Item responsibility</legend>
    <div className="service-plan-responsibility-list">
      <strong>Roles</strong>
      {selectedRoles.map((role, index) => <div className="service-plan-responsibility-chip" key={`${role}:${index}`}><span>{role}</span><button type="button" className="community-row-action" aria-label={`Move ${role} up`} disabled={index === 0} onClick={() => moveRole(index, -1)}>↑</button><button type="button" className="community-row-action" aria-label={`Move ${role} down`} disabled={index === selectedRoles.length - 1} onClick={() => moveRole(index, 1)}>↓</button><button type="button" className="community-row-action community-row-delete" aria-label={`Remove ${role}`} onClick={() => setRoles(selectedRoles.filter((_, roleIndex) => roleIndex !== index))}>×</button></div>)}
      <label>Add role<select value="" disabled={selectedRoles.length >= MAX_ASSIGNEES || availableRoles.length === 0} onChange={(event) => { if (event.target.value) setRoles([...selectedRoles, event.target.value]); }}><option value="">{selectedRoles.length >= MAX_ASSIGNEES ? "Maximum of 20 roles" : "Choose a role"}</option>{availableRoles.map((role) => <option key={role} value={role}>{role}</option>)}</select></label>
    </div>
    <div className="service-plan-responsibility-list">
      <strong>Assigned people</strong>
      {contactIds.map((id, index) => {
        const contact = contacts.find((candidate) => candidate.id.toLowerCase() === id.toLowerCase());
        return <div className="service-plan-responsibility-chip" key={`${id}:${index}`}><span>{contact ? contactName(contact) : "Unavailable person"}</span><button type="button" className="community-row-action" aria-label={`Move ${contact ? contactName(contact) : "person"} up`} disabled={index === 0} onClick={() => moveContact(index, -1)}>↑</button><button type="button" className="community-row-action" aria-label={`Move ${contact ? contactName(contact) : "person"} down`} disabled={index === contactIds.length - 1} onClick={() => moveContact(index, 1)}>↓</button><button type="button" className="community-row-action community-row-delete" aria-label={`Remove ${contact ? contactName(contact) : "person"}`} onClick={() => onChange({ responsibleContactIds: contactIds.filter((_, contactIndex) => contactIndex !== index) })}>×</button></div>;
      })}
      <label>Add person<select value="" disabled={contactIds.length >= MAX_ASSIGNEES || availableContacts.length === 0} onChange={(event) => { if (event.target.value) onChange({ responsibleContactIds: [...contactIds, event.target.value] }); }}><option value="">{contactIds.length >= MAX_ASSIGNEES ? "Maximum of 20 people" : "Choose a person"}</option>{availableContacts.map((contact) => <option key={contact.id} value={contact.id}>{contactName(contact)}</option>)}</select></label>
    </div>
    <label>Responsibility notes<textarea rows={2} maxLength={1000} value={item.responsibilityText ?? ""} onChange={(event) => onChange({ responsibilityText: event.target.value || undefined })} /></label>
  </fieldset>;
}
