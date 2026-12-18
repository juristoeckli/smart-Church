import {
  formatEventDescriptionReference, parseEventDescription, parseEventDescriptionInline, safeEventDescriptionLink,
  type EventDescriptionInline,
} from "./event-description.js";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget } from "./website-native-target.js";

export const websiteFormattedTextLimit = 4_000;
export type WebsiteFormattedTextBlock = { type: "formatted-text"; text: string };
export type WebsiteFormattedTextDestination =
  | { type: "page"; pageId: string }
  | { type: "native"; target: WebsiteNativeContentTarget };
export type WebsiteFormattedTextInline =
  | { type: "text"; value: string }
  | { type: "strong" | "emphasis" | "strike"; children: WebsiteFormattedTextInline[] }
  | { type: "link"; href: string | null; children: WebsiteFormattedTextInline[] }
  | { type: "managed-link"; destination: WebsiteFormattedTextDestination; children: WebsiteFormattedTextInline[] };
export type WebsiteFormattedTextParagraph =
  | { type: "paragraph" | "quote"; lines: WebsiteFormattedTextInline[][] }
  | { type: "heading"; level: 2 | 3 | 4; lines: WebsiteFormattedTextInline[][] }
  | { type: "list"; ordered: boolean; start: number; items: WebsiteFormattedTextInline[][] };

const credentialQuery = /^(?:auth|authorization|authcode|authorizationcode|code|credential|credentials|key|apikey|accesskey|privatekey|clientsecret|password|passwd|pwd|secret|session|sessionid|sig|signature|token|jwt|bearer|samlresponse)$|(?:token|secret|password|signature)$/;

function containsCredential(value: string) {
  return credentialQuery.test(value.toLowerCase().replace(/[^a-z0-9]/g, ""));
}

/** Public website links exclude credentials and use HTTPS. */
export function normalizeWebsitePublicLink(value: unknown) {
  if (typeof value !== "string" || value.length > 2000) return null;
  const safe = safeEventDescriptionLink(value.trim());
  if (!safe?.startsWith("https://") || safe.length > 2000) return null;
  const url = new URL(safe);
  if ([...url.searchParams.keys()].some(containsCredential)) return null;
  try {
    if (decodeURIComponent(url.hash.slice(1)).split(/[?&;/]/)
      .some(part => part.includes("=") && containsCredential(part.split("=", 1)[0]!))) return null;
  } catch {
    return null;
  }
  return safe;
}

const pageIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function formatWebsiteFormattedTextDestination(destination: WebsiteFormattedTextDestination): string | null {
  if (destination.type === "page") {
    return typeof destination.pageId === "string" && pageIdPattern.test(destination.pageId)
      ? "website:page:" + destination.pageId.toLowerCase() : null;
  }
  if (destination.type !== "native") return null;
  const target = normalizeWebsiteNativeContentTarget(destination.target);
  if (!target) return null;
  const { sourceId, kind, id, occurrence } = target;
  return ["website", "native", sourceId, kind, id, ...(occurrence ? [occurrence] : [])].join(":");
}

function parseDestination(address: string | null): WebsiteFormattedTextDestination | null {
  if (!address || !address.startsWith("website:")) return null;
  const [, type, ...parts] = address.split(":");
  if (type === "page" && parts.length === 1 && pageIdPattern.test(parts[0]!)) {
    return { type: "page", pageId: parts[0]!.toLowerCase() };
  }
  if (type !== "native" || parts.length < 3) return null;
  const [sourceId, kind, id, ...time] = parts;
  const target = normalizeWebsiteNativeContentTarget({ sourceId, kind, id, occurrence: time.length ? time.join(":") : null });
  return target ? { type: "native", target } : null;
}

function normalizeFormattedAddress(address: string): string | null {
  const destination = parseDestination(address);
  return destination ? formatWebsiteFormattedTextDestination(destination) : normalizeWebsitePublicLink(address);
}

function parseFormattedInline(source: string): EventDescriptionInline[] {
  return parseEventDescriptionInline(source, normalizeFormattedAddress);
}

export function normalizeWebsiteFormattedText(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const normalized = value.replace(/\r\n?/g, "\n");
  if (/[^\P{Cc}\t\n]|\p{Cs}/u.test(normalized)) return null;
  const text = normalized.trim();
  return text && text.length <= websiteFormattedTextLimit ? text : null;
}

/** Convert event formatting to a public-safe tree. Event references remain inert literal text. */
function publicInline(nodes: EventDescriptionInline[], insideLink = false): WebsiteFormattedTextInline[] {
  return nodes.flatMap<WebsiteFormattedTextInline>(node => {
    if (node.type === "text") return [node];
    if (node.type === "reference") return [{ type: "text", value: formatEventDescriptionReference(node.reference) }];
    if (node.type === "link") {
      const destination = insideLink ? null : parseDestination(node.href);
      const href = insideLink || destination ? null : normalizeWebsitePublicLink(node.href);
      const children = publicInline(node.children, insideLink || Boolean(destination) || href !== null);
      if (destination) return [{ type: "managed-link", destination, children }];
      return href ? [{ type: "link", href, children }] : children;
    }
    return [{ type: node.type, children: publicInline(node.children, insideLink) }];
  });
}

export function parseWebsiteFormattedText(value: string): WebsiteFormattedTextParagraph[] {
  const text = normalizeWebsiteFormattedText(value);
  if (!text) return [];
  const blocks: WebsiteFormattedTextParagraph[] = [];
  const regularLines: string[] = [];
  function flushRegular() {
    if (!regularLines.length) return;
    for (const block of parseEventDescription(regularLines.join("\n"), parseFormattedInline)) {
      if (block.type === "list") {
        blocks.push({ ...block, items: block.items.map(item => publicInline(item)) });
      } else {
        blocks.push({ ...block, lines: block.lines.map(line => publicInline(line)) });
      }
    }
    regularLines.length = 0;
  }

  let quote: WebsiteFormattedTextParagraph | null = null;
  for (const line of text.split("\n")) {
    const heading = /^ {0,3}(#{2,4})[\t ]+(\S.*)$/.exec(line);
    if (heading) {
      flushRegular();
      quote = null;
      const level = heading[1]!.length as 2 | 3 | 4;
      blocks.push({ type: "heading", level, lines: [publicInline(parseFormattedInline(heading[2]!))] });
      continue;
    }
    const quoted = /^ {0,3}>[\t ]?(.*)$/.exec(line);
    if (quoted) {
      flushRegular();
      if (quote?.type !== "quote") {
        quote = { type: "quote", lines: [] };
        blocks.push(quote);
      }
      quote.lines.push(publicInline(parseFormattedInline(quoted[1]!.trim())));
      continue;
    }
    quote = null;
    regularLines.push(line);
  }
  flushRegular();
  return blocks;
}

export function websiteFormattedTextDestinations(text: string): WebsiteFormattedTextDestination[] {
  const destinations = new Map<string, WebsiteFormattedTextDestination>();
  function collect(nodes: WebsiteFormattedTextInline[]) {
    for (const node of nodes) {
      if (node.type === "managed-link") {
        const key = formatWebsiteFormattedTextDestination(node.destination);
        if (key) destinations.set(key, node.destination);
      }
      if ("children" in node) collect(node.children);
    }
  }
  for (const paragraph of parseWebsiteFormattedText(text)) {
    for (const line of paragraph.type === "list" ? paragraph.items : paragraph.lines) collect(line);
  }
  return [...destinations.values()];
}
