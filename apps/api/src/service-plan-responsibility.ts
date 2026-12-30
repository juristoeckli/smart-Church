import { staffingCategoryKey } from "./event-staffing-categories.js";
import type { ServicePlanItem } from "@smart-church/contracts";
import type { PoolClient } from "pg";

export function servicePlanPositionsMatch(items: ServicePlanItem[], positions: ReadonlyArray<{ name: string }>) {
  const names = new Set(positions.map(position => staffingCategoryKey(position.name)));
  return items.every(item => {
    const roles = [...(item.position ? [item.position] : []), ...(item.responsiblePositions ?? [])];
    return roles.every(role => names.has(staffingCategoryKey(role)));
  });
}

export async function servicePlanContactsBelongToLocation(db: Pick<PoolClient, "query">, departmentId: string, items: ServicePlanItem[], lock = false) {
  const ids = [...new Set(items.flatMap(item => item.responsibleContactIds ?? []).map(id => id.toLowerCase()))];
  if (!ids.length) return true;
  const contacts = await db.query(
    "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[])" + (lock ? " FOR KEY SHARE" : ""),
    [departmentId, ids],
  );
  return contacts.rowCount === ids.length;
}
