import type { PoolClient } from "pg";

export async function readManagedGroupTypeLabels(client: Pick<PoolClient, "query">, departmentId: string) {
  const { rows: [storage] } = await client.query<{ available: boolean }>(
    "SELECT to_regclass('public.group_type_definitions') IS NOT NULL AS available",
  );
  if (!storage?.available) return new Map<string, string>();

  const { rows } = await client.query<{ legacy_label: string; name: string }>(
    "SELECT legacy_label,name FROM group_type_definitions WHERE department_id=$1",
    [departmentId],
  );
  return new Map(rows.map(row => [row.legacy_label, row.name]));
}
