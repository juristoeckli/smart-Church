import type { ServiceEventTemplateDefaults } from "@smart-church/contracts";
import { factSelectionProperties, normalizeEventFactSelection } from "./service-event-fact-selection.js";

const eventKinds = ["service", "meeting", "community", "other"] as const;
const clockPattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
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
    startTime: { type: "string", pattern: clockPattern.source },
    endTime: { type: "string", pattern: clockPattern.source },
  },
} as const;

export function normalizeEventTemplateDefaults(input: unknown): ServiceEventTemplateDefaults | null | undefined {
  if (input === null) return null;
  if (!input || typeof input !== "object" || Array.isArray(input)) return undefined;
  const known = ["title", "kind", "location", "description", "startTime", "endTime", ...Object.keys(factSelectionProperties)];
  const values = input as Record<string, unknown>;
  if (Object.keys(values).some(key => !known.includes(key))) return undefined;

  const facts = normalizeEventFactSelection(values);
  if (!facts) return undefined;
  const result: ServiceEventTemplateDefaults = { ...facts };
  for (const field of ["title", "location", "description"] as const) {
    const value = values[field];
    if (value === undefined) continue;
    if (typeof value !== "string" || Array.from(value).length > textLimit[field] || value.includes("\0")) return undefined;
    const trimmed = value.trim();
    if (trimmed) result[field] = trimmed;
  }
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
  if (result.endTime && (!result.startTime || result.endTime <= result.startTime)) return undefined;
  return Object.keys(result).length ? result : null;
}
