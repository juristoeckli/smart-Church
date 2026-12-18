import { maxWebsitePageHeaderAutoplaySeconds, minWebsitePageHeaderAutoplaySeconds, type WebsitePageHeaderLink } from "./header-slides.js";
import { normalizeWebsitePageId, normalizeWebsitePublicLink, websitePageLine } from "./model.js";
import type { WebsiteVisibility } from "@smart-church/contracts";
import { splitWebsiteVisibility } from "./visibility-metadata.js";

export const maxWebsiteEditorialTeaserCards = 6;
export const maxWebsiteEditorialSliderSlides = 12;
export const maxWebsiteEditorialLineLength = 120;
export const maxWebsiteEditorialTextLength = 4000;

export type WebsiteEditorialAction = {
  label: string;
  link: WebsitePageHeaderLink;
};

export type WebsiteEditorialCard = {
  visibility?: WebsiteVisibility;
  title: string;
  text: string;
  imageId: string | null;
  action: WebsiteEditorialAction | null;
};

export type WebsiteEditorialButtonBlock = WebsiteEditorialAction & { type: "button"; style: "filled" | "outline" };
export type WebsiteEditorialTeaserBlock = { type: "teaser"; label: string; cards: WebsiteEditorialCard[] };
export type WebsiteEditorialSliderBlock = {
  type: "slider"; label: string; autoplaySeconds: number | null; slides: WebsiteEditorialCard[];
};
export type WebsiteEditorialBlock = WebsiteEditorialButtonBlock | WebsiteEditorialTeaserBlock | WebsiteEditorialSliderBlock;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function hasFields<const Fields extends readonly string[]>(
  value: unknown, fields: Fields,
): value is Record<Fields[number], unknown> {
  return record(value) && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function normalizeLine(value: unknown, required = false) {
  return typeof value === "string" && !/[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u.test(value)
    ? websitePageLine(value, maxWebsiteEditorialLineLength, required) : null;
}

function normalizeText(value: unknown) {
  if (typeof value !== "string") return null;
  const text = value.replace(/\r\n?/g, "\n");
  if (/[^\P{Cc}\t\n]|\p{Cs}/u.test(text)) return null;
  const clean = text.trim();
  return clean.length <= maxWebsiteEditorialTextLength ? clean : null;
}

function normalizeLink(value: unknown): WebsitePageHeaderLink | null {
  if (hasFields(value, ["type", "href"]) && value.type === "external") {
    const href = normalizeWebsitePublicLink(value.href);
    return href ? { type: "external", href } : null;
  }
  if (hasFields(value, ["type", "pageId"]) && value.type === "page") {
    const pageId = normalizeWebsitePageId(value.pageId);
    return pageId ? { type: "page", pageId } : null;
  }
  return null;
}

function normalizeAction(labelValue: unknown, linkValue: unknown): WebsiteEditorialAction | null {
  const label = normalizeLine(labelValue, true);
  const link = normalizeLink(linkValue);
  return label && link ? { label, link } : null;
}

function normalizeCard(value: unknown, requireTitle: boolean): WebsiteEditorialCard | null {
  if (!hasFields(value, ["title", "text", "imageId", "action"])) return null;
  const title = normalizeLine(value.title, requireTitle);
  const text = normalizeText(value.text);
  const imageId = normalizeWebsitePageId(value.imageId);
  const action = hasFields(value.action, ["label", "link"]) ? normalizeAction(value.action.label, value.action.link) : null;
  if (title === null || text === null || (!title && !text && !imageId)
    || (value.imageId !== null && !imageId) || (value.action !== null && !action)) return null;
  return { title, text, imageId, action };
}

function normalizeCards(value: unknown, limit: number, requireTitle: boolean): WebsiteEditorialCard[] | null {
  if (!Array.isArray(value) || value.length < 1 || value.length > limit) return null;
  const cards: WebsiteEditorialCard[] = [];
  for (const input of value) {
    const metadata = splitWebsiteVisibility(input);
    if (!metadata) return null;
    const card = normalizeCard(metadata.fields, requireTitle);
    if (!card) return null;
    cards.push({ ...card, ...(metadata.visibility && { visibility: metadata.visibility }) });
  }
  return cards;
}

function isAutoplayInterval(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value)
    && value >= minWebsitePageHeaderAutoplaySeconds && value <= maxWebsitePageHeaderAutoplaySeconds);
}

export function normalizeWebsiteEditorialBlock(value: unknown): WebsiteEditorialBlock | null {
  if (!record(value)) return null;
  if (value.type === "button" && hasFields(value, ["type", "label", "link", "style"])) {
    const action = normalizeAction(value.label, value.link);
    return action && (value.style === "filled" || value.style === "outline") ? { type: "button", style: value.style, ...action } : null;
  }
  if (value.type === "teaser" && hasFields(value, ["type", "label", "cards"])) {
    const label = normalizeLine(value.label);
    const cards = normalizeCards(value.cards, maxWebsiteEditorialTeaserCards, true);
    return label !== null && cards ? { type: "teaser", label, cards } : null;
  }
  if (value.type === "slider" && hasFields(value, ["type", "label", "autoplaySeconds", "slides"])) {
    const label = normalizeLine(value.label);
    const slides = normalizeCards(value.slides, maxWebsiteEditorialSliderSlides, false);
    return label !== null && slides && isAutoplayInterval(value.autoplaySeconds)
      ? { type: "slider", label, autoplaySeconds: value.autoplaySeconds, slides } : null;
  }
  return null;
}

export function websiteEditorialBlockImageIds(block: WebsiteEditorialBlock): string[] {
  if (block.type === "button") return [];
  const cards = block.type === "teaser" ? block.cards : block.slides;
  return [...new Set(cards.flatMap(card => card.imageId ? [card.imageId] : []))];
}

export function websiteEditorialBlockPageIds(block: WebsiteEditorialBlock): string[] {
  if (block.type === "button") return block.link.type === "page" ? [block.link.pageId] : [];
  const cards = block.type === "teaser" ? block.cards : block.slides;
  return [...new Set(cards.flatMap(card => card.action?.link.type === "page" ? [card.action.link.pageId] : []))];
}
