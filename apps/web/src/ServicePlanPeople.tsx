import type { Contact, ServicePlanItem, ServicePosition } from "@smart-church/contracts";
import type { ReactNode } from "react";
import { additionalCueContacts, effectiveServicePlanRoles, roleKey, servicePlanPeople } from "./service-plan-responsibility-ui";
import { staffingPlaceholder } from "./StaffingPerson";
import "./staffing-person.css";

function cueRoleGroups(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[], selectedRole?: string) {
  return effectiveServicePlanRoles(item).filter(role => !selectedRole || roleKey(role) === selectedRole).map(role => {
    const groups = new Map<string, { category: string; slots: ServicePosition[] }>();
    for (const slot of positions) {
      if (roleKey(slot.name) !== roleKey(role)) continue;
      const category = slot.category?.trim() ?? "";
      const key = roleKey(category);
      const group = groups.get(key) ?? { category, slots: [] };
      group.slots.push(slot);
      groups.set(key, group);
    }
    if (!groups.size) groups.set("", { category: "", slots: [] });
    return { role, teams: [...groups.values()].map(({ category, slots }) => ({
      rawCategory: category, category: groups.size > 1 ? category || "—" : "",
      people: servicePlanPeople(item, slots, contacts, role),
    })) };
  });
}

export function cueTeamLines(item: ServicePlanItem, positions: ServicePosition[], contacts: Contact[]) {
  const lines = cueRoleGroups(item, positions, contacts).flatMap(({ role, teams }) =>
    teams.map(({ category, people }) => {
      const names = people.map(({ name }) => staffingPlaceholder(name) ?? name);
      return role + (category ? " (" + category + ")" : "") + (names.length ? " · " + names.join(", ") : " —");
    }));
  const direct = additionalCueContacts(item, positions, contacts);
  if (direct.length) lines.push("Responsible · " + direct.map(person => person.name).join(", "));
  return lines;
}

export function CueRoleAssignments({ item, positions, contacts, linkRoles, openPerson, selectedRole }: {
  item: ServicePlanItem; positions: ServicePosition[]; contacts: Contact[];
  selectedRole?: string;
  linkRoles?: (roles: string[], category?: string) => ReactNode; openPerson?: (id: string) => void;
}) {
  const direct = selectedRole ? [] : additionalCueContacts(item, positions, contacts);
  return <>
    {cueRoleGroups(item, positions, contacts, selectedRole).map(({ role, teams }) => {

      return <span style={{display:"block"}} className="cue-role-assignment" key={role}>
        {item.songRestricted || !linkRoles ? <span data-no-translate>{role}</span> : linkRoles([role])}
        {teams.map(({ category, rawCategory, people }, index) => <span key={index} style={category ? {display:"block"} : undefined}>
          {category && (linkRoles && !item.songRestricted ? linkRoles([role], rawCategory) : <bdi data-no-translate>{category}</bdi>)}
          {people.length ? <> · <ServicePlanPeople people={people} openPerson={openPerson} /></> : " —"}
        </span>)}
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
