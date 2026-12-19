import { eventDescriptionLimit, eventDescriptionPlainText } from "@smart-church/contracts";

export function normalizeEventDescription(input: { description?: unknown; descriptionMarkdown?: unknown }): {
  description?: string;
  descriptionMarkdown?: string | null;
} | null {
  const markup = input.descriptionMarkdown;
  if (markup !== undefined && markup !== null && (typeof markup !== "string"
    || Array.from(markup).length > eventDescriptionLimit || markup.includes("\0"))) return null;
  const descriptionMarkdown = typeof markup === "string" ? (markup.trim() ? markup.replace(/\r\n?/g, "\n") : null) : markup;
  const plainText = descriptionMarkdown ? eventDescriptionPlainText(descriptionMarkdown) : input.description;
  if (plainText !== undefined && (typeof plainText !== "string" || Array.from(plainText).length > eventDescriptionLimit || plainText.includes("\0"))) return null;
  const description = plainText?.trim();
  return {
    ...(description ? { description } : {}),
    ...(descriptionMarkdown !== undefined ? { descriptionMarkdown } : {}),
  };
}
