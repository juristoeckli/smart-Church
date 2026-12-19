import type { WebsiteVisibility } from "@smart-church/contracts";
import { splitWebsiteVisibility } from "./visibility-metadata.js";

export const maxWebsitePageBlocks = 60;
export const maxWebsitePageContainerDepth = 4;
export const maxWebsitePageTabs = 8;
export const maxWebsitePageContainerLabel = 120;

export type WebsitePageContainerType = "disclosure" | "section" | "tabs";
export type WebsitePageSectionTone = "canvas" | "panel" | "accent";

export interface WebsitePageDisclosureBlock<Block> {
  type: "disclosure";
  visibility?: WebsiteVisibility;
  label: string;
  open: boolean;
  blocks: Block[];
}

export interface WebsitePageSectionBlock<Block> {
  type: "section";
  visibility?: WebsiteVisibility;
  label: string;
  tone: WebsitePageSectionTone;
  blocks: Block[];
}

export interface WebsitePageTab<Block> {
  visibility?: WebsiteVisibility;
  label: string;
  blocks: Block[];
}

export interface WebsitePageTabsBlock<Block> {
  type: "tabs";
  visibility?: WebsiteVisibility;
  label: string;
  tabs: WebsitePageTab<Block>[];
}

export type WebsitePageContainer<Block> =
  | WebsitePageDisclosureBlock<Block>
  | WebsitePageSectionBlock<Block>
  | WebsitePageTabsBlock<Block>;

export type WebsitePageBlockTree<Leaf> =
  | (Leaf & { visibility?: WebsiteVisibility })
  | WebsitePageDisclosureBlock<WebsitePageBlockTree<Leaf>>
  | WebsitePageSectionBlock<WebsitePageBlockTree<Leaf>>
  | WebsitePageTabsBlock<WebsitePageBlockTree<Leaf>>;

type NormalizeLine = (value: unknown, maxLength: number, required?: boolean) => string | null;
type NormalizeChildren<Block> = (value: unknown) => Block[] | null;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasFields<const Fields extends readonly string[]>(value: unknown, fields: Fields): value is Record<Fields[number], unknown> {
  return record(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function normalizeLabel(value: unknown, normalizeLine: NormalizeLine, required = false) {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
    ? normalizeLine(value, maxWebsitePageContainerLabel, required) : null;
}

export function isWebsitePageContainerType(value: unknown): value is WebsitePageContainerType {
  return value === "disclosure" || value === "section" || value === "tabs";
}

export function normalizeWebsitePageContainer<Block>(
  value: unknown, normalizeChildren: NormalizeChildren<Block>, normalizeLine: NormalizeLine,
): WebsitePageContainer<Block> | null {
  if (!record(value)) return null;
  if (value.type === "disclosure" && hasFields(value, ["type", "label", "open", "blocks"]) && typeof value.open === "boolean") {
    const label = normalizeLabel(value.label, normalizeLine, true);
    const blocks = label === null ? null : normalizeChildren(value.blocks);
    return label !== null && blocks ? { type: "disclosure", label, open: value.open, blocks } : null;
  }
  if (value.type === "section" && hasFields(value, ["type", "label", "tone", "blocks"])) {
    const { tone } = value;
    if (tone !== "canvas" && tone !== "panel" && tone !== "accent") return null;
    const label = normalizeLabel(value.label, normalizeLine);
    const blocks = label === null ? null : normalizeChildren(value.blocks);
    return label !== null && blocks ? { type: "section", label, tone, blocks } : null;
  }
  if (value.type !== "tabs" || !hasFields(value, ["type", "label", "tabs"]) || !Array.isArray(value.tabs)
    || value.tabs.length < 1 || value.tabs.length > maxWebsitePageTabs) return null;
  const label = normalizeLabel(value.label, normalizeLine);
  if (label === null) return null;
  const tabs: WebsitePageTab<Block>[] = [];
  for (const item of value.tabs) {
    const metadata = splitWebsiteVisibility(item);
    if (!metadata || !hasFields(metadata.fields, ["label", "blocks"])) return null;
    const tabLabel = normalizeLabel(metadata.fields.label, normalizeLine, true);
    const blocks = tabLabel === null ? null : normalizeChildren(metadata.fields.blocks);
    if (tabLabel === null || !blocks) return null;
    tabs.push({ label: tabLabel, blocks, ...(metadata.visibility && { visibility: metadata.visibility }) });
  }
  return { type: "tabs", label, tabs };
}

export function normalizeWebsitePageBlockList<Leaf extends object>(
  value: unknown, normalizeLeaf: (value: unknown) => Leaf | null, normalizeLine: NormalizeLine,
): WebsitePageBlockTree<Leaf>[] | null {
  let visited = 0;
  function normalizeList(input: unknown, depth: number): WebsitePageBlockTree<Leaf>[] | null {
    if (!Array.isArray(input) || input.length > maxWebsitePageBlocks - visited) return null;
    const result: WebsitePageBlockTree<Leaf>[] = [];
    for (const item of input) {
      if (++visited > maxWebsitePageBlocks) return null;
      const metadata = splitWebsiteVisibility(item);
      if (!metadata) return null;
      const container = isWebsitePageContainerType(metadata.fields.type);
      if (container && depth >= maxWebsitePageContainerDepth) return null;
      const block = container
        ? normalizeWebsitePageContainer(metadata.fields, children => normalizeList(children, depth + 1), normalizeLine)
        : normalizeLeaf(metadata.fields);
      if (block === null) return null;
      result.push({ ...block, ...(metadata.visibility && { visibility: metadata.visibility }) });
    }
    return result;
  }
  return normalizeList(value, 0);
}

function isContainer<Block extends { type: string }>(block: Block): block is Block & WebsitePageContainer<Block> {
  return isWebsitePageContainerType(block.type);
}

/** Visit the normalized tree in authored order, including each container before its contents. */
export function* walkWebsitePageBlocks<Block extends { type: string }>(blocks: readonly Block[]): IterableIterator<Block> {
  for (const block of blocks) {
    yield block;
    if (!isContainer(block)) continue;
    if (block.type === "tabs") {
      for (const tab of block.tabs) yield* walkWebsitePageBlocks(tab.blocks);
    } else {
      yield* walkWebsitePageBlocks(block.blocks);
    }
  }
}

/** Keep a stable order across disclosure children, sections, and individual tab panels. */
export function flattenWebsitePageBlocks<Block extends { type: string }>(
  blocks: readonly Block[],
): Exclude<Block, { type: WebsitePageContainerType }>[] {
  return [...walkWebsitePageBlocks(blocks)].filter((block): block is Exclude<Block, { type: WebsitePageContainerType }> =>
    !isWebsitePageContainerType(block.type));
}
