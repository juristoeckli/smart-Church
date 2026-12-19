import type { Contact, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import "./staffing-person.css";

const assigned = { en: "Assigned", de: "Besetzt", fr: "Attribué", it: "Assegnato" };

export function StaffingPerson({ person, position, openPerson }: {
  person?: Contact; position: ServicePosition; openPerson?: (id: string) => void;
}) {
  const name = (person && [person.firstName, person.lastName].filter(Boolean).join(" ").trim())
    || position.assigneeName?.trim() || position.guestAssigneeName?.trim();
  if (!name) return <span>{position.contactId ? assigned[getActiveLanguage()] : translate("events.unassigned")}</span>;
  if (!openPerson || !person || person.id !== position.contactId) return <span data-no-translate>{name}</span>;
  return <button type="button" className="staffing-person-link" data-no-translate
    onClick={() => openPerson(person.id)}>{name}</button>;
}
