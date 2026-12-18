export const eventDescriptionLimit = 2_000;

export type EventDescriptionReference = {
  kind: "person" | "group" | "song" | "wiki";
  id: string;
};

export type EventDescriptionInline =
  | { type: "text"; value: string }
  | { type: "strong" | "emphasis" | "strike"; children: EventDescriptionInline[] }
  | { type: "link"; href: string | null; children: EventDescriptionInline[] }
  | { type: "reference"; reference: EventDescriptionReference };

export type EventDescriptionBlock =
  | { type: "paragraph"; lines: EventDescriptionInline[][] }
  | { type: "list"; ordered: boolean; start: number; items: EventDescriptionInline[][] };

const marker = String.raw`\[\[(?<kind>person|group|song|wiki):(?<id>[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})\]\]`;
const embeddedReference = new RegExp(marker, "i");
const inlineTokens = new RegExp([
  marker,
  String.raw`\[(?<label>[^\[\]\n]+)\]\((?<address>[^\s()]+)\)`,
  String.raw`(?<delimiter>\*\*\*|___|\*\*|__|~~|\*|_)(?<inside>[^\n]+?)\k<delimiter>`,
  String.raw`(?<url>https?://[^\s<>{}\[\]"'()]+)`,
].join("|"), "gi");

export function safeEventDescriptionLink(value: string) {
  if (!/^https?:\/\//i.test(value) || /[\x00-\x20\x7f"'<>\\]/.test(value) || embeddedReference.test(value)) return null;
  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}

export function eventDescriptionReferenceKey({ kind, id }: EventDescriptionReference) {
  return kind + ":" + id.toLowerCase();
}

export function formatEventDescriptionReference(reference: EventDescriptionReference) {
  return "[[" + eventDescriptionReferenceKey(reference) + "]]";
}

function parseInline(source: string, remainingDepth = Number.POSITIVE_INFINITY, normalizeLink = safeEventDescriptionLink): EventDescriptionInline[] {
  if (remainingDepth <= 0) return [{ type: "text", value: source }];
  const nodes: EventDescriptionInline[] = [];
  let offset = 0;
  for (const token of source.matchAll(inlineTokens)) {
    const { kind, id, address, label, delimiter, inside, url } = token.groups!;
    const index = token.index;
    if (index > offset) nodes.push({ type: "text", value: source.slice(offset, index) });
    if (kind) {
      nodes.push({ type: "reference", reference: { kind: kind.toLowerCase() as EventDescriptionReference["kind"], id: id.toLowerCase() } });
    } else if (delimiter) {
      const type = delimiter.length === 1 ? "emphasis" : delimiter === "~~" ? "strike" : "strong";
      const children = parseInline(inside, remainingDepth - 1, normalizeLink);
      nodes.push({ type, children: delimiter.length === 3 ? [{ type: "emphasis", children }] : children });
    } else if (url) {
      const address = url.replace(/[.,;:!?]+$/, "");
      nodes.push({ type: "link", href: safeEventDescriptionLink(address), children: [{ type: "text", value: address }] });
      if (address.length < url.length) nodes.push({ type: "text", value: url.slice(address.length) });
    } else {
      nodes.push({ type: "link", href: normalizeLink(address), children: parseInline(label, remainingDepth - 1, normalizeLink) });
    }
    offset = index + token[0].length;
  }
  if (offset < source.length) nodes.push({ type: "text", value: source.slice(offset) });
  return nodes;
}

export function parseEventDescriptionInline(source: string, normalizeLink = safeEventDescriptionLink): EventDescriptionInline[] {
  return parseInline(source, 12, normalizeLink);
}

export function parseEventDescription(source: string, parseLine = (line: string) => parseInline(line)): EventDescriptionBlock[] {
  const blocks: EventDescriptionBlock[] = [];
  let current: EventDescriptionBlock | undefined;
  for (const line of source.replace(/\r\n?/g, "\n").split("\n")) {
    if (!line.trim()) {
      current = undefined;
      continue;
    }
    const item = /^\s*(?:[-*+]|([0-9]{1,9})[.)])\s+(\S.*)$/.exec(line);
    if (item) {
      const ordered = item[1] !== undefined;
      if (current?.type !== "list" || current.ordered !== ordered) {
        current = { type: "list", ordered, start: ordered ? Number(item[1]) : 1, items: [] };
        blocks.push(current);
      }
      current.items.push(parseLine(item[2]));
    } else {
      if (current?.type !== "paragraph") {
        current = { type: "paragraph", lines: [] };
        blocks.push(current);
      }
      current.lines.push(parseLine(line.trim()));
    }
  }
  return blocks;
}

export function eventDescriptionReferences(source: string): EventDescriptionReference[] {
  const refs = new Map<string, EventDescriptionReference>();
  function collect(nodes: EventDescriptionInline[]) {
    for (const node of nodes) {
      if (node.type === "reference") refs.set(eventDescriptionReferenceKey(node.reference), node.reference);
      else if ("children" in node) collect(node.children);
    }
  }
  for (const block of parseEventDescription(source)) {
    for (const row of block.type === "list" ? block.items : block.lines) collect(row);
  }
  return [...refs.values()];
}

function plainLine(nodes: EventDescriptionInline[]): string {
  return nodes.map(node => {
    if (node.type === "text") return node.value;
    return node.type === "reference" ? "" : plainLine(node.children);
  }).join("");
}

export function eventDescriptionPlainText(source: string) {
  return parseEventDescription(source).map(block => {
    const rows = block.type === "list" ? block.items : block.lines;
    const plaintext = rows.map(row => plainLine(row).replace(/[ \t]{2,}/g, " ").trim()).filter(Boolean);
    return plaintext.map((line, index) => block.type === "paragraph" ? line
      : (block.ordered ? `${block.start + index}. ` : "- ") + line).join("\n");
  }).filter(Boolean).join("\n\n");
}
