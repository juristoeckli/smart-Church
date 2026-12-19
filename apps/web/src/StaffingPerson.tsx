import type { Contact, ServicePosition } from "@smart-church/contracts";
import { getActiveLanguage, translate } from "./i18n";
import { staffingLabel } from "./staffing-directory";
import "./staffing-person.css";

const assigned = { en: "Assigned", de: "Besetzt", fr: "Attribué", it: "Assegnato" };

export function staffingPlaceholder(name?: string) {
  if (name?.trim() === "Name hidden in ChurchTools") return {
    en: "Name hidden in ChurchTools", de: "Name in ChurchTools verborgen",
    fr: "Nom masqué dans ChurchTools", it: "Nome nascosto in ChurchTools",
  }[getActiveLanguage()];
  if (name?.trim() === "Assigned in ChurchTools (name unavailable)") return {
    en: "Assigned in ChurchTools (name unavailable)", de: "In ChurchTools besetzt (Name nicht verfügbar)",
    fr: "Attribué dans ChurchTools (nom indisponible)", it: "Assegnato in ChurchTools (nome non disponibile)",
  }[getActiveLanguage()];
}

export function ResponsiblePeople({ people, openPerson }: {
  people: { id?: string; name: string }[]; openPerson?: (id: string) => void;
}) {
  return <>{people.map(({ id, name }, index) => <span key={id ?? "unavailable"} data-no-translate>
    {index > 0 && ", "}{id && openPerson
      ? <button type="button" className="staffing-person-link" onClick={() => openPerson(id)}>{name}</button>
      : name}
  </span>)}</>;
}

export function StaffingPerson({ person, position, openPerson }: {
  person?: Contact; position: ServicePosition; openPerson?: (id: string) => void;
}) {
  const label = staffingLabel(position);
  const placeholder = staffingPlaceholder(label);
  if (placeholder) return <span data-no-translate>{placeholder}</span>;
  const name = (person && person.id === position.contactId && !person.archivedAt && [person.firstName, person.lastName].filter(Boolean).join(" ").trim())
    || label;
  if (!name) return <span>{position.contactId ? assigned[getActiveLanguage()] : translate("events.unassigned")}</span>;
  if (!openPerson || !person || person.archivedAt || person.id !== position.contactId) return <span data-no-translate>{name}</span>;
  return <button type="button" className="staffing-person-link" data-no-translate
    onClick={() => openPerson(person.id)}>{name}</button>;
}
