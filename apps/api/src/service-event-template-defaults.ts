import type { ServiceEventTemplateDefaults } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import { factSelectionProperties, normalizeEventFactSelection } from "./service-event-fact-selection.js";
import { normalizeEventDescription } from "./service-event-description.js";

const eventKinds = ["service", "meeting", "community", "other"] as const;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const contactIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const textLimit = { title: 160, location: 160, description: 2000 } as const;

export const serviceEventTemplateDefaultsSchema = {
  type: ["object", "null"],
  additionalProperties: false,
  properties: {
    ...factSelectionProperties,
    title: { type: "string", maxLength: textLimit.title },
    kind: { type: "string", enum: eventKinds },
    location: { type: "string", maxLength: textLimit.location },
    description: { type: "string", maxLength: textLimit.description },
    descriptionMarkdown: {},
    startTime: { type: "string", pattern: clockPattern.source },
    endTime: { type: "string", pattern: clockPattern.source },
    localResponsibleContactIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } },
    delegateStaffing: {},
  },
} as const;

export function normalizeEventTemplateDefaults(input: unknown): ServiceEventTemplateDefaults | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const known = Object.keys(serviceEventTemplateDefaultsSchema.properties);
  const values = input as Record<string, unknown>;
  if (Object.keys(values).some(key => !known.includes(key))) return undefined;

  const facts = normalizeEventFactSelection(values);
  if (!facts) return undefined;
  const result: ServiceEventTemplateDefaults = { ...facts };
  for (const field of ["title", "location"] as const) {
    const value = values[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || Array.from(value).length > textLimit[field] || value.includes("\0")) return undefined;
    const trimmed = value.trim();
    if (trimmed) result[field] = trimmed;
  }
  const description = normalizeEventDescription(values);
  if (!description) return undefined;
  if (description.description !== undefined) result.description = description.description;
  if (typeof description.descriptionMarkdown === "string") result.descriptionMarkdown = description.descriptionMarkdown;
  if (values.kind !== undefined) {
    const kind = eventKinds.find(option => option === values.kind);
    if (!kind) return undefined;
    result.kind = kind;
  }
  for (const field of ["startTime", "endTime"] as const) {
    const value = values[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || !clockPattern.test(value)) return undefined;
    result[field] = value;
  }
  if (result.endTime && (!result.startTime || result.endTime === result.startTime)) return undefined;
  if (values.localResponsibleContactIds !== undefined) {
    const ids = values.localResponsibleContactIds;
    if (!Array.isArray(ids) || ids.length > 20 || ids.some(id => typeof id !== "string" || !contactIdPattern.test(id))) return undefined;
    const normalized = ids.map(id => id.toLowerCase());
    if (new Set(normalized).size !== normalized.length) return undefined;
    result.localResponsibleContactIds = normalized;
  }
  if (values.delegateStaffing !== undefined) {
    if (typeof values.delegateStaffing !== "boolean") return undefined;
    result.delegateStaffing = values.delegateStaffing;
  }
  return Object.keys(result).length ? result : null;
}

export async function activeTemplateResponsibleContactIds(client: PoolClient, departmentId: string, ids: readonly string[]) {
  if (!ids.length) return [];
  const result = await client.query<{ id: string }>(
    "SELECT id FROM contacts WHERE department_id=$1 AND id=ANY($2::uuid[]) AND archived_at IS NULL ORDER BY id FOR SHARE",
    [departmentId, ids],
  );
  const active = new Set(result.rows.map(row => row.id));
  return ids.filter(id => active.has(id));
}
