import { normalizeWebsitePageId, normalizeWebsitePublicLink, websitePageLine } from "./model.js";
import { normalizeWebsiteNativeContentTarget, type WebsiteNativeContentTarget, type WebsiteVisibility } from "@smart-church/contracts";
import { splitWebsiteVisibility } from "./visibility-metadata.js";

export const maxWebsitePageHeaderSlides = 12;
export const minWebsitePageHeaderAutoplaySeconds = 3;
export const maxWebsitePageHeaderAutoplaySeconds = 30;

export type WebsitePageHeaderLink =
  | { type: "external"; href: string }
  | { type: "page"; pageId: string }
  | { type: "native"; target: WebsiteNativeContentTarget };

type SlideText = {
  visibility?: WebsiteVisibility;
  alt: string;
  label: string;
  link: WebsitePageHeaderLink | null;
};

export type WebsitePageHeaderSlide = SlideText & (
  | { type: "image"; imageId: string; mobileImageId: string | null }
  | {
    type: "video";
    assetId: string;
    mobileAssetId: string | null;
    posterImageId: string | null;
    mobilePosterImageId: string | null;
  }
);

export type WebsitePageHeader = {
  placement: "below" | "behind";
  width: "full" | "content";
  height: "compact" | "standard" | "tall";
  autoplaySeconds: number | null;
  slides: WebsitePageHeaderSlide[];
};

function record(value: unknown, fields: number): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length === fields;
}

export function normalizeWebsitePageHeaderLink(value: unknown): WebsitePageHeaderLink | null {
  if (!record(value, 2)) return null;
  if (value.type === "external") {
    const href = normalizeWebsitePublicLink(value.href);
    return href ? { type: "external", href } : null;
  }
  if (value.type === "page") {
    const pageId = normalizeWebsitePageId(value.pageId);
    return pageId ? { type: "page", pageId } : null;
  }
  if (value.type === "native") {
    const target = normalizeWebsiteNativeContentTarget(value.target);
    return target ? { type: "native", target } : null;
  }
  return null;
}

function normalizeSlideText(value: Record<string, unknown>): SlideText | null {
  const alt = websitePageLine(value.alt, 200);
  const label = websitePageLine(value.label, 120);
  const link = normalizeWebsitePageHeaderLink(value.link);
  if (alt === null || label === null || (value.link !== null && (!link || !label))) return null;
  return { alt, label, link };
}

function normalizeSlide(value: unknown): WebsitePageHeaderSlide | null {
  if (record(value, 6) && value.type === "image") {
    const text = normalizeSlideText(value);
    const imageId = normalizeWebsitePageId(value.imageId);
    const mobileImageId = normalizeWebsitePageId(value.mobileImageId);
    if (!text || !imageId || (value.mobileImageId !== null && !mobileImageId)) return null;
    return { type: "image", imageId, mobileImageId, ...text };
  }
  if (!record(value, 8) || value.type !== "video") return null;
  const text = normalizeSlideText(value);
  const assetId = normalizeWebsitePageId(value.assetId);
  const mobileAssetId = normalizeWebsitePageId(value.mobileAssetId);
  const posterImageId = normalizeWebsitePageId(value.posterImageId);
  const mobilePosterImageId = normalizeWebsitePageId(value.mobilePosterImageId);
  if (!text || !assetId || (value.mobileAssetId !== null && !mobileAssetId)
    || (value.posterImageId !== null && !posterImageId) || (value.mobilePosterImageId !== null && !mobilePosterImageId)) return null;
  return { type: "video", assetId, mobileAssetId, posterImageId, mobilePosterImageId, ...text };
}

function isAutoplayInterval(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value)
    && value >= minWebsitePageHeaderAutoplaySeconds && value <= maxWebsitePageHeaderAutoplaySeconds);
}

export function normalizeWebsitePageHeader(value: unknown): WebsitePageHeader | null {
  if (!record(value, 5)) return null;
  const { placement, width, height, autoplaySeconds } = value;
  if ((placement !== "below" && placement !== "behind") || (width !== "full" && width !== "content")
    || (height !== "compact" && height !== "standard" && height !== "tall") || !isAutoplayInterval(autoplaySeconds)
    || !Array.isArray(value.slides) || value.slides.length < 1 || value.slides.length > maxWebsitePageHeaderSlides) return null;

  const slides: WebsitePageHeaderSlide[] = [];
  for (const valueSlide of value.slides) {
    const metadata = splitWebsiteVisibility(valueSlide);
    if (!metadata) return null;
    const slide = normalizeSlide(metadata.fields);
    if (!slide) return null;
    slides.push({ ...slide, ...(metadata.visibility && { visibility: metadata.visibility }) });
  }
  return { placement, width, height, autoplaySeconds, slides };
}

export function websitePageHeaderImageIds(header?: WebsitePageHeader | null) {
  const ids = header?.slides.flatMap(slide => slide.type === "image"
    ? [slide.imageId, slide.mobileImageId]
    : [slide.posterImageId, slide.mobilePosterImageId]) ?? [];
  return [...new Set(ids.filter(id => id !== null))];
}

export function websitePageHeaderLinkIds(header?: WebsitePageHeader | null) {
  return [...new Set(header?.slides.flatMap(slide => slide.link?.type === "page" ? [slide.link.pageId] : []) ?? [])];
}

export function websitePageHeaderNativeTargets(header?: WebsitePageHeader | null): WebsiteNativeContentTarget[] {
  return header?.slides.flatMap(slide => slide.link?.type === "native" ? [slide.link.target] : []) ?? [];
}

export function websitePageHeaderVideoIds(header?: WebsitePageHeader | null) {
  const ids = header?.slides.flatMap(slide => slide.type === "video" ? [slide.assetId, slide.mobileAssetId] : []) ?? [];
  return [...new Set(ids.filter(id => id !== null))];
}
