import type { PoolClient } from "pg";

type Position = { swapAllowed?: boolean; staffingRoleId?: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// All duty queries bind the selected department as $1. Keep same-day requests open until local midnight.
export const dutyTodaySql = "(SELECT (now() AT TIME ZONE COALESCE(time_zone,'UTC'))::date FROM departments WHERE id=$1)";

// SQL expressions are supplied only by the callers' static queries.
export function dutySwapPositionPolicySql(position: string, department: string) {
  return `((${position}) IS NOT NULL
    AND (${position})->>'swapAllowed' IS DISTINCT FROM 'false'
    AND COALESCE((${position})->>'churchToolsManaged','false')='false'
    AND COALESCE((${position})->>'churchToolsAgendaGroup','')=''
    AND COALESCE((${position})->>'sourceAssigneeName','')=''
    AND COALESCE((${position})->>'sourcePastorName','')=''
    AND COALESCE((${position})->>'sourceResponseStatus','')=''
    AND NOT EXISTS (
      SELECT 1 FROM service_staffing_roles swap_role WHERE swap_role.department_id=${department}
        AND swap_role.id::text=lower((${position})->>'staffingRoleId') AND NOT swap_role.volunteer_swap_allowed
    ))`;
}

export async function canSwapDutyPositions(client: Pick<PoolClient, "query">, departmentId: string, positions: readonly Position[]) {
  if (positions.some(position => position.swapAllowed === false)) return false;
  const roleIds = [...new Set(positions.flatMap(({ staffingRoleId }) =>
    typeof staffingRoleId === "string" && uuid.test(staffingRoleId) ? [staffingRoleId.toLowerCase()] : []))];
  if (!roleIds.length) return true;
  // Existing assignments retain the linked role's restriction after archival. Lock both
  // allowed and blocked roles so a policy change cannot race request or acceptance.
  const { rows } = await client.query<{ volunteer_swap_allowed: boolean }>(
    "SELECT volunteer_swap_allowed FROM service_staffing_roles WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
    [departmentId, roleIds],
  );
  return rows.every(role => role.volunteer_swap_allowed);
}
