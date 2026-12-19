const publicBase = "/api/public/website-pages/";
const maxSegments = 16;
const maxSegmentLength = 80;
const segment = /^[A-Za-z0-9._~-]+$/;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function normalizeWebsiteRedirectPath(value: unknown): string | null {
  if (typeof value !== "string" || !value.startsWith("/") || value.length > maxSegments * (maxSegmentLength + 1) + 1) return null;
  const normalized = value.replace(/\/$/, "");
  const parts = normalized.slice(1).split("/");
  return parts.length <= maxSegments
    && parts.every(part => part.length <= maxSegmentLength && segment.test(part) && part !== "." && part !== "..") ? normalized : null;
}

/** Parse the original URL without decoding or resolving arbitrary path segments. */
export function websiteRedirectRequestPath(url: string) {
  const path = url.split("?", 1)[0];
  if (!path?.startsWith(publicBase)) return null;
  const rest = path.slice(publicBase.length);
  const split = rest.indexOf("/");
  if (split < 0) return null;
  const siteId = rest.slice(0, split);
  const sourcePath = normalizeWebsiteRedirectPath(rest.slice(split));
  return uuid.test(siteId) && sourcePath ? { siteId: siteId.toLowerCase(), sourcePath } : null;
}
