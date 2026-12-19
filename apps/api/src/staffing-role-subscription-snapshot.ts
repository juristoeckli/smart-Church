import type { PoolClient } from "pg";

export const staffingRoleSubscriptionsVersion = 94;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const timestamp = /^(?!0000)\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

export const staffingRoleSubscriptionsSnapshotQuery = `
  SELECT department_id,user_id,staffing_role_id,mode,
         to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at,
         to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS updated_at
    FROM service_staffing_role_subscriptions WHERE department_id=$1 ORDER BY user_id,staffing_role_id
`;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && uuid.test(value);
}

function isTimestamp(value: unknown) {
  if (typeof value !== "string" || value.length !== 27 || !timestamp.test(value)) return false;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value.slice(0, 23) + "Z";
}

export function validStaffingRoleSubscriptionsSnapshot(
  input: unknown, version: number, departmentId: string, memberIds: ReadonlySet<unknown>, roleIds: ReadonlySet<string>,
): boolean {
  if (version < staffingRoleSubscriptionsVersion) return input === undefined || (Array.isArray(input) && !input.length);
  if (!Array.isArray(input) || input.length > 500_000) return false;
  const subscriptions = new Set<string>();
  for (const row of input) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 6
      || row.department_id !== departmentId || !isUuid(row.user_id) || !memberIds.has(row.user_id)
      || !isUuid(row.staffing_role_id) || !roleIds.has(row.staffing_role_id)
      || (row.mode !== "instant" && row.mode !== "digest")
      || !isTimestamp(row.created_at) || !isTimestamp(row.updated_at)) return false;
    const key = `${row.user_id}:${row.staffing_role_id}`;
    if (subscriptions.has(key)) return false;
    subscriptions.add(key);
  }
  return true;
}

export async function protectExistingStaffingRoleSubscriptions(client: Pick<PoolClient, "query">, departmentId: string, snapshotVersion: number) {
  if (snapshotVersion >= staffingRoleSubscriptionsVersion) return;
  const existing = await client.query("SELECT 1 FROM service_staffing_role_subscriptions WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (existing.rowCount) throw new Error("The older snapshot omits this location's staffing role subscriptions.");
}
