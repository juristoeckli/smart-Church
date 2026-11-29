import { serviceEventBuiltInFactKeys, type ServiceEventBuiltInFact, type ServiceEventFactSelection } from "@smart-church/contracts";
import type { PoolClient } from "pg";

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// Keep null, [] and omitted values distinct without accepting AJV scalar-to-array coercion.
export const factSelectionProperties = {
  factDefinitionIds: { description: "Selected custom event fact IDs, or null for all." },
  builtInFactKeys: { description: "Selected built-in event fact keys, or null for all." },
} as const;

export function normalizeFactDefinitionIds(value: unknown): string[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.length > 100 || value.some(id => typeof id !== "string" || !uuid.test(id))) return undefined;
  const sorted: string[] = value.map(id => id.toLowerCase()).sort();
  return new Set(sorted).size === sorted.length ? sorted : undefined;
}

export function normalizeBuiltInFactKeys(value: unknown): ServiceEventBuiltInFact[] | null | undefined {
  if (value === null) return null;
  if (!Array.isArray(value) || value.some(key => !serviceEventBuiltInFactKeys.includes(key)) || new Set(value).size !== value.length) return undefined;
  return serviceEventBuiltInFactKeys.filter(key => value.includes(key));
}

export function normalizeEventFactSelection(value: { factDefinitionIds?: unknown; builtInFactKeys?: unknown }): ServiceEventFactSelection | undefined {
  const factDefinitionIds = normalizeFactDefinitionIds(value.factDefinitionIds);
  const builtInFactKeys = normalizeBuiltInFactKeys(value.builtInFactKeys);
  if ((value.factDefinitionIds !== undefined && factDefinitionIds === undefined)
    || (value.builtInFactKeys !== undefined && builtInFactKeys === undefined)) return undefined;
  return { ...(factDefinitionIds !== undefined ? { factDefinitionIds } : {}), ...(builtInFactKeys !== undefined ? { builtInFactKeys } : {}) };
}

export async function loadSelectedFactDefinitions(client: PoolClient, departmentId: string, ids: readonly string[]) {
  if (!ids.length) return [];
  const { rows } = await client.query<{ id: string; archived_at: Date | null }>(
    "SELECT id,archived_at FROM service_event_fact_definitions WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id FOR SHARE",
    [departmentId, ids],
  );
  return rows.length === ids.length ? rows : undefined;
}

export async function validSelectedFactDefinitions(client: PoolClient, departmentId: string, ids: string[] | null | undefined, existing: readonly string[] = []) {
  if (!ids?.length) return true;
  const rows = await loadSelectedFactDefinitions(client, departmentId, ids);
  return Boolean(rows?.every(row => !row.archived_at || existing.includes(row.id)));
}
