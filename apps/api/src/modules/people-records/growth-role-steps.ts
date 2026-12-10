import type { PoolClient } from "pg";

export type GrowthRoleStep = { id: string; name: string };

export async function readGrowthRoleSteps(
  database: Pick<PoolClient, "query">,
  departmentId: string,
  lock = false,
): Promise<GrowthRoleStep[]> {
  const { rows: [storage] } = await database.query<{ available: boolean }>(
    "SELECT to_regclass('public.people_growth_config') IS NOT NULL AS available",
  );
  if (!storage?.available) return [];

  const { rows: [config] } = await database.query<{ steps: GrowthRoleStep[] }>(
    `SELECT steps FROM people_growth_config WHERE department_id=$1${lock ? " FOR SHARE" : ""}`,
    [departmentId],
  );
  return (config?.steps ?? []).map(step => ({ ...step, id: step.id.toLowerCase() }));
}
