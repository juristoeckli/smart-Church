import type { Contact, ServicePlanItem, ServicePosition } from "@smart-church/contracts";
import type { ReactNode } from "react";
import { additionalCueContacts, effectiveServicePlanRoles, roleKey, servicePlanPeople } from "./service-plan-responsibility-ui";
import { staffingPlaceholder } from "./StaffingPerson";
import "./staffing-person.css";

export function CueRoleAssignments({ item, positions, contacts, linkRoles, openPerson, selectedRole }: {
  item: ServicePlanItem; positions: ServicePosition[]; contacts: Contact[];
  selectedRole?: string;
  linkRoles?: (roles: string[]) => ReactNode; openPerson?: (id: string) => void;
}) {
  const direct = selectedRole ? [] : additionalCueContacts(item, positions, contacts);
  return <>
    {effectiveServicePlanRoles(item).filter(role => !selectedRole || roleKey(role) === selectedRole).map(role => {
      const people = servicePlanPeople(item, positions, contacts, role);
      return <span style={{display:"block"}} className="cue-role-assignment" key={role}>
        {item.songRestricted || !linkRoles ? <span data-no-translate>{role}</span> : linkRoles([role])}
        {people.length ? <> · <ServicePlanPeople people={people} openPerson={openPerson} /></> : " —"}
      </span>;
    })}
    {direct.length > 0 && <span style={{display:"block"}} className="cue-direct-assignment">
      <ServicePlanPeople people={direct} openPerson={openPerson} />
    </span>}
  </>;
}

export function ServicePlanPeople({ people, openPerson }: {
  people: ReturnType<typeof servicePlanPeople>; openPerson?: (id: string) => void;
}) {
  return <>{people.map(({ id, name }, index) =>
    <span key={id ?? "text:" + name} data-no-translate>{index > 0 && ", "}
      {id && openPerson
        ? <button type="button" className="staffing-person-link" onClick={() => openPerson(id)}>{name}</button>
        : staffingPlaceholder(name) ?? name}
    </span>)}</>;
}
