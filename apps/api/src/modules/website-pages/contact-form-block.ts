import { normalizeWebsitePageId, websitePageLine } from "./model.js";

const fields = ["type", "formId", "label", "description", "imageId", "layout", "opensAt", "closesAt"] as const;
const dateTime = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2})(?:\.(\d{1,3}))?Z$/;
const lineControls = /[\p{Cc}\p{Cs}\p{Zl}\p{Zp}]/u;
const descriptionControls = /[^\P{Cc}\t\n]|\p{Cs}/u;

export const maxWebsiteContactFormBlockLabel = 120;
export const maxWebsiteContactFormBlockDescription = 4000;

export type WebsiteContactFormBlock = {
  type: "contact-form";
  formId: string;
  label: string;
  description: string;
  imageId: string | null;
  layout: "stacked" | "split";
  opensAt: string | null;
  closesAt: string | null;
};

function hasBlockFields(value: unknown): value is Record<typeof fields[number], unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    && Object.keys(value).length === fields.length && fields.every(field => Object.hasOwn(value, field));
}

function normalizeDescription(value: unknown) {
  if (typeof value !== "string") return null;
  const description = value.replace(/\r\n?/g, "\n");
  if (descriptionControls.test(description)) return null;
  const clean = description.trim();
  return clean.length <= maxWebsiteContactFormBlockDescription ? clean : null;
}

function normalizeScheduleTime(value: unknown) {
  if (typeof value !== "string") return null;
  const match = dateTime.exec(value);
  if (!match || match[0] !== value || value.startsWith("0000-")) return null;
  const canonical = match[1] + "." + (match[2] ?? "").padEnd(3, "0") + "Z";
  const timestamp = new Date(canonical);
  return Number.isFinite(timestamp.getTime()) && timestamp.toISOString() === canonical ? canonical : null;
}

export function normalizeWebsiteContactFormBlock(value: unknown): WebsiteContactFormBlock | null {
  if (!hasBlockFields(value) || value.type !== "contact-form" || (value.layout !== "stacked" && value.layout !== "split")
    || typeof value.label !== "string" || lineControls.test(value.label)) return null;
  const formId = normalizeWebsitePageId(value.formId);
  const label = websitePageLine(value.label, maxWebsiteContactFormBlockLabel);
  const description = normalizeDescription(value.description);
  const imageId = normalizeWebsitePageId(value.imageId);
  const opensAt = normalizeScheduleTime(value.opensAt);
  const closesAt = normalizeScheduleTime(value.closesAt);

  if (!formId || label === null || description === null || (value.imageId !== null && !imageId)
    || (value.opensAt !== null && !opensAt) || (value.closesAt !== null && !closesAt)
    || (opensAt && closesAt && opensAt >= closesAt)) return null;
  return { type: "contact-form", formId, label, description, imageId, layout: value.layout, opensAt, closesAt };
}

export function isWebsiteContactFormBlockOpen(block: Pick<WebsiteContactFormBlock, "opensAt" | "closesAt">, now: Date | number): boolean {
  const instant = now instanceof Date ? now.getTime() : now;
  return Number.isFinite(instant)
    && (block.opensAt === null || Date.parse(block.opensAt) <= instant)
    && (block.closesAt === null || instant < Date.parse(block.closesAt));
}
