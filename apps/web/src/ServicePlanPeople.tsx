import type { Contact, ServicePlanItem, ServicePosition } from "@smart-church/contracts";
import type { ReactNode } from "react";
import { effectiveServicePlanRoles, servicePlanPeople } from "./service-plan-responsibility-ui";
import { staffingPlaceholder } from "./StaffingPerson";
import "./staffing-person.css";

export function CueRoleAssignments({ item, positions, contacts, linkRoles, openPerson }: {
  item: ServicePlanItem; positions: ServicePosition[]; contacts: Contact[];
  linkRoles: (roles: string[]) => ReactNode; openPerson?: (id: string) => void;
}) {
  const direct = servicePlanPeople(item, [], contacts);
  return <>
    {effectiveServicePlanRoles(item).map(role => {
      const people = servicePlanPeople(item, positions, contacts, role);
      return <div className="cue-role-assignment" key={role}>
        {item.songRestricted ? role : linkRoles([role])}
        {people.length ? <> · <ServicePlanPeople people={people} openPerson={openPerson} /></> : " —"}
      </div>;
    })}
    {direct.length > 0 && <div className="cue-direct-assignment">
      <ServicePlanPeople people={direct} openPerson={openPerson} />
    </div>}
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
