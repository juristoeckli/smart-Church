export const mapNewsletterProviders = ["google-maps", "openstreetmap", "umap", "brevo", "rapidmail"] as const;

type MapNewsletterSource = { sourceUrl: string; embedUrl: string; category: "map" | "newsletter" };

const googleHosts = new Set([
  "www.google.com", "google.com", "maps.google.com",
  "www.google.ch", "www.google.de", "www.google.at", "www.google.fr", "www.google.it", "www.google.co.uk",
]);
const osmHosts = new Set(["www.openstreetmap.org", "openstreetmap.org"]);
const umapHosts = new Set([
  "umap.openstreetmap.fr", "umap.osm.ch", "umap.openstreetmap.de", "umap.hotosm.org",
  "framacarte.org", "umap.geonue.com",
]);
const umapControls = new Set([
  "scaleControl", "miniMap", "miniMapControl", "scrollWheelZoom", "zoomControl", "moreControl",
  "searchControl", "tilelayersControl", "embedControl", "datalayersControl", "captionBar",
  "locateControl", "measureControl", "editinosmControl", "captionMenus", "captionControl",
]);
const osmLayers = new Set(["mapnik", "cyclemap", "transportmap", "hot", "cyclosm"]);
const prohibitedText = /[\p{Cc}\p{Cs}<>"\\]/u;

function publicEmbedUrl(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.trim();
  if (!text || text.length > 8000 || prohibitedText.test(text) || /\s/u.test(text)) return null;
  // Reject credentials, alternate ports and ambiguous/encoded path separators before URL normalization.
  const match = /^https:\/\/([a-z0-9.-]+(?::443)?)(\/[^?#]*)?(?:\?[^#]*)?(?:#.*)?$/i.exec(text);
  if (!match) return null;
  const path = match[2] || "/";
  if (/%(?:0[0-9a-f]|1[0-9a-f]|7f|2e|2f|5c)/i.test(path)) return null;
  try {
    const url = new URL(text);
    if (url.username || url.password || url.port || url.pathname !== path) return null;
    const seen = new Set<string>();
    for (const [key, parameter] of url.searchParams) {
      if (seen.has(key) || prohibitedText.test(parameter) || parameter.includes("\uFFFD")) return null;
      seen.add(key);
    }
    return url;
  } catch {
    return null;
  }
}

function source(url: URL, category: MapNewsletterSource["category"]): MapNewsletterSource {
  const canonical = url.href;
  return { sourceUrl: canonical, embedUrl: canonical, category };
}

function validDecimal(value: string, limit: number) {
  return /^-?\d{1,3}(?:\.\d{1,20})?$/.test(value) && Math.abs(Number(value)) <= limit;
}

function validCoordinates(value: string, limits: readonly number[]) {
  const parts = value.split(",");
  return parts.length === limits.length && parts.every((part, index) => validDecimal(part, limits[index]!));
}

function validMapZoom(value: string) {
  return /^(?:[0-9]|1[0-9]|2[0-2])(?:\.\d{1,4})?$/.test(value);
}

function googleMap(url: URL) {
  if (!googleHosts.has(url.hostname) || url.hash) return null;
  const pb = url.searchParams.get("pb");
  if (url.pathname === "/maps/embed" && pb) {
    // The consumer "Share / Embed a map" flow generates an opaque, public protobuf-like parameter.
    // Keep the original parameter encoding, including percent-encoded place names.
    if ([...url.searchParams.keys()].some(key => key !== "pb" && key !== "hl")
      || !/^!1m\d+!/.test(pb)
      || (url.searchParams.has("hl") && !/^[a-z]{2,3}(?:[-_][A-Za-z]{2,8})?$/.test(url.searchParams.get("hl")!))) return null;
  } else if (/^\/maps\/d(?:\/u\/\d{1,3})?\/embed$/.test(url.pathname)) {
    // My Maps publishes custom maps through a separate public embed route.
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(url.searchParams.get("mid") ?? "")) return null;
    for (const [key, value] of url.searchParams) {
      if (key === "mid") continue;
      if (key === "ehbc" && /^[0-9a-f]{6}$/i.test(value)) continue;
      if (key === "ll" && validCoordinates(value, [90, 180])) continue;
      if (key === "z" && validMapZoom(value)) continue;
      if (key === "noprof" && value === "1") continue;
      return null;
    }
    url.pathname = "/maps/d/embed";
  } else return null;
  url.hostname = "www.google.com";
  return source(url, "map");
}

function openstreetmap(url: URL) {
  if (!osmHosts.has(url.hostname) || url.pathname !== "/export/embed.html" || url.hash) return null;
  const bbox = url.searchParams.get("bbox");
  if (!bbox || !validCoordinates(bbox, [180, 90, 180, 90])) return null;
  const [west, south, east, north] = bbox.split(",").map(Number);
  if (west! >= east! || south! >= north!) return null;
  for (const [key, value] of url.searchParams) {
    if (key === "bbox") continue;
    if (key === "layer" && osmLayers.has(value)) continue;
    if (key === "marker" && validCoordinates(value, [90, 180])) continue;
    return null;
  }
  url.hostname = "www.openstreetmap.org";
  return source(url, "map");
}

function umap(url: URL) {
  if (!umapHosts.has(url.hostname)
    || !/^\/(?:[a-z]{2,3}(?:-[a-zA-Z]{2,8})?\/)?map\/[A-Za-z0-9_-]{1,180}_\d{1,12}\/?$/.test(url.pathname)) return null;
  if (url.hash) {
    const position = /^#([^/]+)\/([^/]+)\/([^/]+)$/.exec(url.hash);
    if (!position || !validMapZoom(position[1]!) || !validDecimal(position[2]!, 90)
      || !validDecimal(position[3]!, 180)) return null;
  }
  // Accept the provider's display options only. Editing and user-controlled remote-data URLs are excluded.
  for (const [key, value] of url.searchParams) {
    if (umapControls.has(key) && ["true", "false", "null", "expanded"].includes(value)) continue;
    if (key === "allowEdit" && value === "false") continue;
    if (key === "editMode" && ["disabled", "false"].includes(value)) continue;
    if (key === "onLoadPanel" && ["none", "caption", "datalayers", "dataBrowser"].includes(value)) continue;
    if (key === "datalayers" && value.split(",").every(id =>
      /^(?:\d{1,12}|[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(id))) continue;
    return null;
  }
  url.searchParams.set("editMode", "disabled");
  return source(url, "map");
}

function brevo(url: URL) {
  // Brevo's publicly shareable sign-up IDs are URL-safe opaque identifiers on provider-owned form hosts.
  if (!/^(?:[a-f0-9]{8}\.)?sibforms\.com$/.test(url.hostname) || url.search || url.hash
    || !/^\/(?:v2\/)?serve\/[A-Za-z0-9_-]{32,1500}$/.test(url.pathname)) return null;
  return source(url, "newsletter");
}

function rapidmail(url: URL) {
  if (!/^t[a-f0-9]{8}\.emailsys[12]a\.net$/.test(url.hostname) || url.hash
    || !/^\/\d{1,12}\/\d{1,12}\/[a-f0-9]{10}\/subscribe\/form\.html$/i.test(url.pathname)) return null;
  for (const [key, value] of url.searchParams) {
    if (key !== "_g" || !/^\d{1,13}$/.test(value)) return null;
  }
  return source(url, "newsletter");
}

/** Only provider-owned, public iframe URLs are accepted. No HTML, provider scripts or remote requests are needed. */
export function normalizeMapNewsletterSource(provider: string, value: unknown): MapNewsletterSource | null {
  const url = publicEmbedUrl(provider === "umap" && typeof value === "string" && value.trim().startsWith("//")
    ? "https:" + value.trim() : value);
  if (!url) return null;
  switch (provider) {
    case "google-maps": return googleMap(url);
    case "openstreetmap": return openstreetmap(url);
    case "umap": return umap(url);
    case "brevo": return brevo(url);
    case "rapidmail": return rapidmail(url);
    default: return null;
  }
}
