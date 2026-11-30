export function normalizeGuestAssigneeName(input: unknown): string | undefined {
  if (typeof input !== "string" || /[\x00-\x1f\x7f\uD800-\uDFFF]/u.test(input)) return;
  const name = input.trim();
  return name && Array.from(name).length <= 160 ? name : undefined;
}
