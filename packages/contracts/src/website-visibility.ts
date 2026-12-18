export type WebsiteVisibility = {
  hidden: boolean;
  opensAt: string | null;
  closesAt: string | null;
};

const dateTime = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/;

export function normalizeWebsiteVisibilityTime(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const match = dateTime.exec(value);
  if (!match || match[0] !== value || value.startsWith("0000-")) return null;
  const canonical = match[1] + "." + (match[2] ?? "").padEnd(3, "0") + "Z";
  const timestamp = new Date(canonical);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString() === canonical ? canonical : null;
}

export function normalizeWebsiteVisibility(value: unknown): WebsiteVisibility | null {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 3) return null;
  const fields = value as Record<string, unknown>;
  if (typeof fields.hidden !== "boolean" || !Object.hasOwn(fields, "hidden")
    || !Object.hasOwn(fields, "opensAt") || !Object.hasOwn(fields, "closesAt")) return null;
  const opensAt = normalizeWebsiteVisibilityTime(fields.opensAt);
  const closesAt = normalizeWebsiteVisibilityTime(fields.closesAt);
  if ((fields.opensAt !== null && !opensAt) || (fields.closesAt !== null && !closesAt)
    || (opensAt && closesAt && opensAt >= closesAt)) return null;
  return { hidden: fields.hidden, opensAt, closesAt };
}

export function websiteVisibilityHasRestriction(visibility: WebsiteVisibility | undefined): boolean {
  return Boolean(visibility && (visibility.hidden || visibility.opensAt !== null || visibility.closesAt !== null));
}

/** Visibility opens inclusively and closes exclusively. */
export function isWebsiteVisibilityOpen(visibility: WebsiteVisibility | undefined, now: Date | number): boolean {
  if (!visibility) return true;
  const instant = now instanceof Date ? now.getTime() : now;
  return Number.isFinite(instant) && !visibility.hidden
    && (visibility.opensAt === null || Date.parse(visibility.opensAt) <= instant)
    && (visibility.closesAt === null || instant < Date.parse(visibility.closesAt));
}
