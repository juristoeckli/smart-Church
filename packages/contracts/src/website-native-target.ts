export const websiteNativeContentKinds = [
  "calendar-imported", "calendar-manual", "group-linked", "group-manual", "news-imported", "news-manual",
] as const;
export type WebsiteNativeContentKind = typeof websiteNativeContentKinds[number];
export type WebsiteNativeContentTarget = { sourceId: string; kind: WebsiteNativeContentKind; id: string; occurrence: string | null };
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const occurrencePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?$/;
export function isWebsiteNativeContentKind(value: unknown): value is WebsiteNativeContentKind {
  return typeof value === "string" && websiteNativeContentKinds.some(kind => kind === value);
}

export function normalizeWebsiteNativeTarget(sourceId: unknown, kind: unknown, id: unknown, occurrence: unknown): WebsiteNativeContentTarget | null {
  if (typeof sourceId !== "string" || !uuid.test(sourceId) || typeof id !== "string" || !uuid.test(id) || !isWebsiteNativeContentKind(kind)) return null;
  if (kind === "calendar-imported") {
    if (typeof occurrence !== "string" || !occurrencePattern.test(occurrence)) return null;
  } else if (occurrence != null) return null;
  return { sourceId: sourceId.toLowerCase(), kind, id: id.toLowerCase(), occurrence: typeof occurrence === "string" ? occurrence : null };
}

/** Validate a stored native reference with the full target identity. */
export function normalizeWebsiteNativeContentTarget(value: unknown): WebsiteNativeContentTarget | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const fields = ["sourceId", "kind", "id", "occurrence"] as const;
  if (Object.keys(value).length !== fields.length || !fields.every(field => Object.hasOwn(value, field))) return null;
  const target = value as Record<typeof fields[number], unknown>;
  if (target.occurrence !== null && typeof target.occurrence !== "string") return null;
  const normalized = normalizeWebsiteNativeTarget(target.sourceId, target.kind, target.id, target.occurrence);
  if (normalized?.occurrence) {
    const date = new Date(normalized.occurrence + "Z");
    if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 19) !== normalized.occurrence) return null;
  }
  return normalized;
}
