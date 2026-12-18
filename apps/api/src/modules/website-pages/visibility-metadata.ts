import { normalizeWebsiteVisibility, websiteVisibilityHasRestriction, type WebsiteVisibility } from "@smart-church/contracts";

/** Peel the optional metadata off before checking each element's original exact field set. */
export function splitWebsiteVisibility(value: unknown): { fields: Record<string, unknown>; visibility?: WebsiteVisibility } | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!Object.hasOwn(record, "visibility")) return { fields: record };
  const { visibility: raw, ...fields } = record;
  const visibility = normalizeWebsiteVisibility(raw);
  if (!visibility) return null;
  return { fields, ...(websiteVisibilityHasRestriction(visibility) && { visibility }) };
}
