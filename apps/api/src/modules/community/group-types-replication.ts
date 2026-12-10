import type { PoolClient } from "pg";

const versionWithGroupTypes = 18;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const timestamp = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const control = /[\u0000-\u001f\u007f]/u;

export type GroupTypeDefinition = {
  id: string;
  legacy_label: string;
  name: string;
  plural_name: string;
  code: string;
  color: string;
  description: string;
  position: number;
  archived_at: string | null;
  revision: number;
};

type Db = Pick<PoolClient, "query">;

export function validGroupTypeSnapshotTimestamp(value: unknown) {
  if (value === null) return true;
  if (typeof value !== "string" || value.length !== 27 || !timestamp.test(value) || value.startsWith("0000-")) return false;
  const instant = new Date(value);
  return Number.isFinite(instant.getTime()) && instant.toISOString() === value.slice(0, 23) + "Z";
}

function validLabel(value: unknown) {
  return typeof value === "string" && value.trim() === value && value.length > 0
    && Array.from(value).length <= 80 && !control.test(value);
}

function validGroupType(value: unknown): value is GroupTypeDefinition {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 10) return false;
  const row = value as Partial<GroupTypeDefinition>;
  return typeof row.id === "string" && row.id.length === 36 && uuid.test(row.id)
    && validLabel(row.legacy_label) && validLabel(row.name) && validLabel(row.plural_name)
    && typeof row.code === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,23}$/u.test(row.code) && row.code.trim() === row.code
    && typeof row.color === "string" && row.color.length === 7 && /^#[0-9a-f]{6}$/u.test(row.color)
    && typeof row.description === "string" && row.description.trim() === row.description
    && Array.from(row.description).length <= 1000 && !control.test(row.description.replace(/[\n\t]/gu, ""))
    && typeof row.position === "number" && Number.isInteger(row.position) && row.position >= 0 && row.position <= 10_000
    && typeof row.revision === "number" && Number.isInteger(row.revision) && row.revision > 0 && row.revision <= 2_147_483_647
    && validGroupTypeSnapshotTimestamp(row.archived_at);
}

export function groupTypesFromSnapshot(snapshot: { version: number; groupTypeDefinitions?: unknown }): GroupTypeDefinition[] {
  const rows = snapshot.groupTypeDefinitions;
  if (snapshot.version < versionWithGroupTypes) {
    if (rows !== undefined && (!Array.isArray(rows) || rows.length)) {
      throw new Error("The older Community snapshot contains unsupported group types.");
    }
    return [];
  }
  if (!Array.isArray(rows) || rows.length > 100_000) {
    throw new Error("The Community group type snapshot is invalid or exceeds the supported limits.");
  }
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const row of rows) {
    if (!validGroupType(row) || ids.has(row.id) || labels.has(row.legacy_label)) {
      throw new Error("The Community snapshot contains an invalid or duplicate group type.");
    }
    ids.add(row.id);
    labels.add(row.legacy_label);
  }
  return rows;
}

export async function loadGroupTypes(client: Db, departmentId: string) {
  const { rows } = await client.query<GroupTypeDefinition>(
    `SELECT id,legacy_label,name,plural_name,code,color,description,position,revision,
            to_char(archived_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS archived_at
       FROM group_type_definitions WHERE department_id=$1 ORDER BY id`,
    [departmentId],
  );
  return rows;
}

export async function hasGroupTypes(client: Db, departmentId: string) {
  const existing = await client.query("SELECT 1 FROM group_type_definitions WHERE department_id=$1 LIMIT 1", [departmentId]);
  return Boolean(existing.rowCount);
}

export async function protectExistingGroupTypes(client: Db, departmentId: string) {
  if (await hasGroupTypes(client, departmentId)) throw new Error("The incoming Community snapshot omits existing managed group types.");
}

export async function restoreGroupTypes(client: PoolClient, departmentId: string, types: GroupTypeDefinition[]) {
  await client.query("DELETE FROM group_type_definitions WHERE department_id=$1", [departmentId]);
  for (let first = 0; first < types.length; first += 500) {
    const batch = types.slice(first, first + 500);
    await client.query(
      `INSERT INTO group_type_definitions
         (id,department_id,legacy_label,name,plural_name,code,color,description,position,archived_at,revision)
       SELECT incoming.id,$1,incoming.legacy_label,incoming.name,incoming.plural_name,incoming.code,incoming.color,
              incoming.description,incoming.position,incoming.archived_at,incoming.revision
       FROM jsonb_to_recordset($2::jsonb) incoming(id uuid,legacy_label text,name text,plural_name text,code text,
         color text,description text,position integer,archived_at timestamptz,revision integer)`,
      [departmentId, JSON.stringify(batch)],
    );
  }
}
