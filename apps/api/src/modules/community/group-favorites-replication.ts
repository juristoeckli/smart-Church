import type { PoolClient } from "pg";

export type GroupFavorite = { user_id: string; group_id: string; created_at: string };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !timestamp.test(value) || value.length !== 27 || value.startsWith("0000-")) return false;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value.slice(0, 23) + "Z";
}

export function groupFavoritesFromSnapshot(snapshot: { version: number; groupFavorites?: unknown }) {
  const rows = snapshot.groupFavorites;
  if (snapshot.version < 15) {
    if (rows !== undefined && (!Array.isArray(rows) || rows.length)) {
      throw new Error("The older Community snapshot contains unsupported group favorites.");
    }
    return [];
  }
  if (!Array.isArray(rows) || rows.length > 500_000) throw new Error("The Community group favorites snapshot is invalid.");
  const links = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== "object" || Array.isArray(row) || Object.keys(row).length !== 3
      || typeof row.user_id !== "string" || row.user_id.length !== 36 || !uuid.test(row.user_id)
      || typeof row.group_id !== "string" || row.group_id.length !== 36 || !uuid.test(row.group_id)
      || !validTimestamp(row.created_at)) throw new Error("A Community group favorite is invalid.");
    const key = `${row.user_id}:${row.group_id}`;
    if (links.has(key)) throw new Error("A Community group favorite appears more than once.");
    links.add(key);
  }
  return rows as GroupFavorite[];
}

export async function loadGroupFavorites(client: Pick<PoolClient, "query">, departmentId: string) {
  const { rows } = await client.query<GroupFavorite>(
    `SELECT user_id,group_id,to_char(created_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
       FROM group_directory_favorites WHERE department_id=$1 ORDER BY user_id,group_id`,
    [departmentId],
  );
  return rows;
}

export async function protectExistingGroupFavorites(client: Pick<PoolClient, "query">, departmentId: string) {
  const existing = await client.query("SELECT 1 FROM group_directory_favorites WHERE department_id=$1 LIMIT 1", [departmentId]);
  if (existing.rowCount) throw new Error("The incoming Community snapshot omits existing group favorites.");
}

export function mappedGroupFavorites(favorites: GroupFavorite[], userIdMap: Map<string, string>) {
  const seen = new Set<string>();
  return favorites.map(row => {
    const id = userIdMap.get(row.user_id);
    const key = `${id}:${row.group_id}`;
    if (!id || seen.has(key)) throw new Error("A group favorite's owner could not be mapped uniquely in the restored location.");
    seen.add(key);
    return { ...row, user_id: id };
  });
}

export async function restoreGroupFavorites(client: PoolClient, departmentId: string, favorites: GroupFavorite[]) {
  await client.query("DELETE FROM group_directory_favorites WHERE department_id=$1", [departmentId]);
  for (let first = 0; first < favorites.length; first += 1000) {
    const batch = favorites.slice(first, first + 1000);
    const result = await client.query(
      `INSERT INTO group_directory_favorites(department_id,user_id,group_id,created_at)
       SELECT $1,incoming.user_id,incoming.group_id,incoming.created_at
         FROM jsonb_to_recordset($2::jsonb) incoming(user_id uuid,group_id uuid,created_at timestamptz)
         JOIN department_memberships membership ON membership.department_id=$1 AND membership.user_id=incoming.user_id
         JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=incoming.group_id`,
      [departmentId, JSON.stringify(batch)],
    );
    if (result.rowCount !== batch.length) throw new Error("A Community group favorite refers to a user or group outside the restored location.");
  }
}
