import type { PoolClient } from "pg";

type Db = Pick<PoolClient, "query">;
export const communityPublicGroupContactVersion = 24;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const invalid = "The Community public group contact snapshot contains invalid or duplicate groups.";
const unavailable = "A public group contact setting references a group outside the restored location.";

export type PublicGroupContactSnapshot = { publicGroupContactIds: string[] };
type Input = { version: number; publicGroupContactIds?: unknown };

export function publicGroupContactFromSnapshot(snapshot: Input): string[] {
  const ids = snapshot.publicGroupContactIds;
  if (snapshot.version < communityPublicGroupContactVersion) {
    if (ids !== undefined) throw new Error(invalid);
    return [];
  }
  if (!Array.isArray(ids) || ids.length > 100_000 || !ids.every(id => typeof id === "string" && uuid.test(id))
    || new Set(ids).size !== ids.length) throw new Error(invalid);
  return [...ids].sort();
}

export async function loadPublicGroupContacts(db: Db, departmentId: string) {
  const { rows } = await db.query<{ group_id: string }>(
    "SELECT group_id FROM community_group_public_contact WHERE department_id=$1 ORDER BY group_id", [departmentId],
  );
  return rows.map(row => row.group_id);
}

export async function hasPublicGroupContacts(db: Db, departmentId: string) {
  return Boolean((await db.query("SELECT 1 FROM community_group_public_contact WHERE department_id=$1 LIMIT 1", [departmentId])).rowCount);
}

export async function protectExistingPublicGroupContacts(db: Db, departmentId: string) {
  if (await hasPublicGroupContacts(db, departmentId)) {
    throw new Error("The older or missing Community snapshot omits public group contact settings already present at the standby location.");
  }
}

export async function restorePublicGroupContacts(client: PoolClient, departmentId: string, ids: string[]) {
  await client.query("DELETE FROM community_group_public_contact WHERE department_id=$1", [departmentId]);
  if (!ids.length) return;
  const inserted = await client.query(`
    INSERT INTO community_group_public_contact (department_id,group_id)
      SELECT $1,id FROM church_groups WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, ids]);
  if (inserted.rowCount !== ids.length) throw new Error(unavailable);
}
