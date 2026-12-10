import type { PoolClient } from "pg";

export const groupVisibilitySnapshotVersion = 95;

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const groupVisibilities = new Set<unknown>([null, "public", "internal", "restricted", "hidden"]);

function isUuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && uuid.test(value);
}

export function validGroupVisibilitySnapshot(
  groups: ReadonlyArray<Record<string, unknown>>,
  input: unknown,
  version: number,
  departmentId: string,
  memberIds: ReadonlySet<unknown>,
) {
  if (version < groupVisibilitySnapshotVersion) {
    return (input === undefined || (Array.isArray(input) && !input.length))
      && groups.every(group => group?.visibility == null);
  }

  if (!Array.isArray(input) || input.length > 500_000) return false;
  const groupIds = new Set<string>();
  for (const group of groups) {
    if (!group || group.department_id !== departmentId || !isUuid(group.id) || groupIds.has(group.id)
      || !groupVisibilities.has(group.visibility)) return false;
    groupIds.add(group.id);
  }

  const keys = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 3
      || row.department_id !== departmentId || !isUuid(row.group_id) || !groupIds.has(row.group_id)
      || !isUuid(row.user_id) || !memberIds.has(row.user_id)) return false;
    const key = `${row.group_id}:${row.user_id}`;
    if (keys.has(key)) return false;
    keys.add(key);
  }
  return true;
}

export async function protectExistingGroupVisibility(
  client: Pick<PoolClient, "query">, departmentId: string, snapshotVersion: number,
) {
  if (snapshotVersion >= groupVisibilitySnapshotVersion) return;
  const { rows: [existing] } = await client.query<{ configured: boolean }>(
    `SELECT EXISTS (SELECT 1 FROM church_groups WHERE department_id=$1 AND visibility IS NOT NULL)
           OR EXISTS (SELECT 1 FROM group_visibility_grants WHERE department_id=$1) AS configured`,
    [departmentId],
  );
  if (existing?.configured) throw new Error("The older snapshot omits this location's group visibility or viewer grants.");
}
