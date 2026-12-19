import type { servicePlanPeople } from "./service-plan-responsibility-ui";
import { staffingPlaceholder } from "./StaffingPerson";
import "./staffing-person.css";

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
