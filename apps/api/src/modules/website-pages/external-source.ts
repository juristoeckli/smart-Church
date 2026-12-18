import { websiteExternalServices, type WebsiteExternalCategory, type WebsiteExternalProvider } from "@smart-church/contracts";
import { normalizeMapNewsletterSource } from "./external-map-newsletter.js";
import { normalizeDonationSource } from "./external-donations.js";
import { normalizeOtherServiceSource } from "./external-other-services.js";

export type WebsiteExternalSource = {
  provider: WebsiteExternalProvider;
  category: WebsiteExternalCategory;
  sourceUrl: string;
  embedUrl: string | null;
};

/** Accept the provider's single iframe snippet without retaining or executing any markup. */
function externalSourceInput(value: unknown): unknown {
  if (typeof value !== "string") return null;
  const input = value.trim();
  if (input.length > 12000) return null;
  if (!input.startsWith("<")) return input;
  const iframe = /^<iframe\b((?:[^<>"']|"[^"]*"|'[^']*')*)>\s*<\/iframe\s*>$/i.exec(input);
  if (!iframe) return null;
  const attributes = iframe[1]!;
  const token = /\s+([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>\x60]+)))?/gy;
  const names = new Set<string>();
  let source: string | null = null;
  let offset = 0;
  while (offset < attributes.length && attributes.slice(offset).trim()) {
    const match = token.exec(attributes);
    if (!match) return null;
    offset = token.lastIndex;
    const name = match[1]!.toLowerCase();
    if (names.has(name) || name === "srcdoc" || name.startsWith("on")) return null;
    names.add(name);
    if (name === "src") source = match[2] ?? match[3] ?? match[4] ?? null;
  }
  if (!source) return null;
  return source.replace(/&(?:amp|quot|apos|#\d{1,7}|#x[0-9a-f]{1,6});/gi, entity => {
    if (entity.toLowerCase() === "&amp;") return "&";
    if (entity.toLowerCase() === "&quot;") return '"';
    if (entity.toLowerCase() === "&apos;") return "'";
    const hex = entity[2]?.toLowerCase() === "x";
    const point = Number.parseInt(entity.slice(hex ? 3 : 2, -1), hex ? 16 : 10);
    return point > 0 && point <= 0x10ffff ? String.fromCodePoint(point) : "\uFFFD";
  });
}

/** Provider URL normalization is local only. Neither authoring nor publishing fetches external services. */
export function normalizeWebsiteExternalSource(provider: unknown, value: unknown): WebsiteExternalSource | null {
  if (typeof provider !== "string" || !Object.hasOwn(websiteExternalServices, provider)) return null;
  const key = provider as WebsiteExternalProvider;
  const { category } = websiteExternalServices[key];
  const input = externalSourceInput(value);
  const source = category === "map" || category === "newsletter" ? normalizeMapNewsletterSource(key, input)
    : category === "donation" ? normalizeDonationSource(key, input)
    : normalizeOtherServiceSource(key, input);
  if (!source || source.category !== category) return null;
  return { provider: key, ...source };
}
