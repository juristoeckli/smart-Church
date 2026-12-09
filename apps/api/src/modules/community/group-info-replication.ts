import type { PoolClient } from "pg";
import { groupInfoAudiences, groupInfoFieldLimit, groupInfoHasOptions, groupInfoKinds, groupInfoPositionLimit,
  normalizeGroupInfoLabel, normalizeGroupInfoValue, type GroupInfoDefinition, type GroupInfoValue } from "./group-info-value.js";

type GroupInfoValueSet = { group_id: string; revision: number; values: Record<string, GroupInfoValue> };

export type GroupInfo = {
  groupInfoDefinitions: GroupInfoDefinition[];
  groupInfoValueSets: GroupInfoValueSet[];
};

type SnapshotInput = { version: number; groupInfoDefinitions?: unknown; groupInfoValueSets?: unknown };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && value.length === 36 && uuid.test(value);
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isLabel(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && [...value].length <= 100 && normalizeGroupInfoLabel(value) === value;
}

function isDefinition(row: unknown): row is GroupInfoDefinition {
  if (!isRecord(row) || Object.keys(row).length !== 8 || !isUuid(row.id) || !isLabel(row.label)
    || !groupInfoAudiences.some(audience => audience === row.audience)
    || typeof row.active !== "boolean" || !isIntegerInRange(row.position, 0, groupInfoPositionLimit)
    || !isIntegerInRange(row.revision, 1, 2_147_483_647) || !Array.isArray(row.options)) return false;
  const kind = groupInfoKinds.find(candidate => candidate === row.kind);
  if (!kind) return false;
  if (!groupInfoHasOptions(kind)) return row.options.length === 0;
  if (!row.options.length || row.options.length > groupInfoFieldLimit) return false;
  const ids = new Set<string>();
  const labels = new Set<string>();
  for (const option of row.options) {
    if (!isRecord(option) || Object.keys(option).length !== 2 || !isUuid(option.id) || !isLabel(option.label)) return false;
    const key = option.label.toLowerCase();
    if (ids.has(option.id) || labels.has(key)) return false;
    ids.add(option.id);
    labels.add(key);
  }
  return true;
}

export function groupInfoFromSnapshot(snapshot: SnapshotInput): GroupInfo {
  const definitions = snapshot.groupInfoDefinitions;
  const valueSets = snapshot.groupInfoValueSets;
  if (snapshot.version < 16) {
    if ([definitions, valueSets].some(value => value !== undefined && (!Array.isArray(value) || value.length))) {
      throw new Error("The older Community snapshot contains unsupported group information data.");
    }
    return { groupInfoDefinitions: [], groupInfoValueSets: [] };
  }
  if (!Array.isArray(definitions) || definitions.length > groupInfoFieldLimit
    || !Array.isArray(valueSets) || valueSets.length > 500_000) {
    throw new Error("The Community group information snapshot is invalid.");
  }
  const fields = new Map<string, GroupInfoDefinition>();
  for (const definition of definitions) {
    if (!isDefinition(definition) || fields.has(definition.id)) throw new Error("A Community group information field is invalid.");
    if (definition.kind === "either_or" && snapshot.version < 17) {
      throw new Error("The older Community snapshot contains an unsupported Either-or group information field.");
    }
    fields.set(definition.id, definition);
  }
  const groups = new Set<string>();
  for (const row of valueSets) {
    if (!isRecord(row) || Object.keys(row).length !== 3 || !isUuid(row.group_id) || groups.has(row.group_id)
      || !isIntegerInRange(row.revision, 1, 2_147_483_647) || !isRecord(row.values)
      || Object.keys(row.values).length > groupInfoFieldLimit) throw new Error("A Community group information value set is invalid.");
    for (const [fieldId, value] of Object.entries(row.values)) {
      const field = fields.get(fieldId);
      const normalized = field && normalizeGroupInfoValue(field, value);
      const matches = Array.isArray(value) && Array.isArray(normalized)
        ? value.length === normalized.length && normalized.every(optionId => value.includes(optionId))
        : value !== undefined && value !== null && value === normalized;
      if (!matches) throw new Error("A Community group information value is invalid for its field.");
    }
    groups.add(row.group_id);
  }
  return { groupInfoDefinitions: definitions as GroupInfoDefinition[], groupInfoValueSets: valueSets as GroupInfoValueSet[] };
}

export async function loadGroupInfo(client: Pick<PoolClient, "query">, departmentId: string): Promise<GroupInfo> {
  const definitions = await client.query<GroupInfoDefinition>(
    `SELECT id,label,kind,audience,active,position,revision,options
       FROM group_info_field_definitions WHERE department_id=$1 ORDER BY id`,
    [departmentId],
  );
  const valueSets = await client.query<GroupInfoValueSet>(
    `SELECT group_id,revision,"values"
       FROM group_info_value_sets WHERE department_id=$1 ORDER BY group_id`,
    [departmentId],
  );
  return { groupInfoDefinitions: definitions.rows, groupInfoValueSets: valueSets.rows };
}

export async function protectExistingGroupInfo(client: Pick<PoolClient, "query">, departmentId: string) {
  const existing = await client.query(
    `SELECT EXISTS(SELECT FROM group_info_field_definitions WHERE department_id=$1)
         OR EXISTS(SELECT FROM group_info_value_sets WHERE department_id=$1) AS present`,
    [departmentId],
  );
  if (existing.rows[0]?.present) throw new Error("The incoming Community snapshot omits existing group information.");
}

export async function protectExistingEitherOrFields(client: Pick<PoolClient, "query">, departmentId: string) {
  const existing = await client.query(
    "SELECT 1 FROM group_info_field_definitions WHERE department_id=$1 AND kind='either_or' LIMIT 1",
    [departmentId],
  );
  if (existing.rowCount) throw new Error("The incoming Community snapshot omits existing Either-or group information fields.");
}

export async function restoreGroupInfo(client: PoolClient, departmentId: string, info: GroupInfo) {
  await client.query("DELETE FROM group_info_value_sets WHERE department_id=$1", [departmentId]);
  await client.query("DELETE FROM group_info_field_definitions WHERE department_id=$1", [departmentId]);
  const { groupInfoDefinitions, groupInfoValueSets } = info;
  for (let first = 0; first < groupInfoDefinitions.length; first += 500) {
    const batch = groupInfoDefinitions.slice(first, first + 500);
    await client.query(
      `INSERT INTO group_info_field_definitions(id,department_id,label,kind,audience,active,position,revision,options)
       SELECT incoming.id,$1,incoming.label,incoming.kind,incoming.audience,incoming.active,incoming.position,incoming.revision,incoming.options
         FROM jsonb_to_recordset($2::jsonb) incoming(id uuid,label text,kind text,audience text,active boolean,position integer,revision integer,options jsonb)`,
      [departmentId, JSON.stringify(batch)],
    );
  }
  for (let first = 0; first < groupInfoValueSets.length; first += 500) {
    const batch = groupInfoValueSets.slice(first, first + 500);
    const result = await client.query(
      `INSERT INTO group_info_value_sets(department_id,group_id,revision,"values")
       SELECT $1,incoming.group_id,incoming.revision,incoming."values"
         FROM jsonb_to_recordset($2::jsonb) incoming(group_id uuid,revision integer,"values" jsonb)
         JOIN church_groups group_row ON group_row.department_id=$1 AND group_row.id=incoming.group_id`,
      [departmentId, JSON.stringify(batch)],
    );
    if (result.rowCount !== batch.length) throw new Error("A Community group info value set refers to a group outside the restored location.");
  }
}
