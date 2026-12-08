import { eventDescriptionLimit, eventDescriptionPlainText } from "@smart-church/contracts";

export const calendarDescriptionLimit = 8_000;
export const calendarDescriptionProperties = {
  description: { type: "string", maxLength: calendarDescriptionLimit },
  descriptionMarkdown: { type: ["string", "null"], maxLength: calendarDescriptionLimit },
} as const;

export type CalendarDescriptionInput = { description?: string; descriptionMarkdown?: string | null };
type CalendarDescription = { description: string; descriptionMarkdown: string | null };
type StoredCalendarDescription = { description: string; description_markdown?: string | null };
const emptyDescription = { description: "", descriptionMarkdown: null };

export function normalizeCalendarDescription(input: CalendarDescriptionInput): CalendarDescriptionInput | null {
  const markup = input.descriptionMarkdown;
  if (markup !== undefined && markup !== null && (typeof markup !== "string"
    || Array.from(markup).length > calendarDescriptionLimit || markup.includes("\0"))) return null;
  const descriptionMarkdown = typeof markup === "string" ? (markup.trim() ? markup.replace(/\r\n?/g, "\n") : null) : markup;
  const plaintext = descriptionMarkdown ? eventDescriptionPlainText(descriptionMarkdown) : input.description;
  if (plaintext !== undefined && (typeof plaintext !== "string"
    || Array.from(plaintext).length > calendarDescriptionLimit || plaintext.includes("\0"))) return null;
  return { description: plaintext?.trim(), descriptionMarkdown };
}

export function effectiveCalendarDescription(parent: StoredCalendarDescription, override?: Record<string, unknown>): CalendarDescription {
  const description = typeof override?.description === "string" ? override.description : parent.description;
  const descriptionMarkdown = override && Object.hasOwn(override, "descriptionMarkdown")
    ? typeof override.descriptionMarkdown === "string" ? override.descriptionMarkdown : null
    : description === parent.description ? parent.description_markdown ?? null : null;
  return { description, descriptionMarkdown };
}

export function calendarDescriptionForWrite(input: CalendarDescriptionInput, previous: CalendarDescription = emptyDescription): CalendarDescription {
  const description = input.description ?? previous.description;
  if (input.descriptionMarkdown !== undefined) return { description, descriptionMarkdown: input.descriptionMarkdown };
  return { description, descriptionMarkdown: description === previous.description ? previous.descriptionMarkdown : null };
}

export function calendarDescriptionOverride(input: CalendarDescriptionInput, parent: StoredCalendarDescription,
  previous?: Record<string, unknown>): CalendarDescriptionInput {
  const current = effectiveCalendarDescription(parent, previous);
  if (input.descriptionMarkdown !== undefined || (input.description !== undefined && input.description !== current.description)) {
    return calendarDescriptionForWrite(input, current);
  }
  return {
    ...(typeof previous?.description === "string" ? { description: previous.description } : {}),
    ...(previous && Object.hasOwn(previous, "descriptionMarkdown") ? { descriptionMarkdown: current.descriptionMarkdown } : {}),
  };
}

export function generatedCalendarEventDescription({ description, descriptionMarkdown }: CalendarDescription) {
  const characters = Array.from(description);
  return {
    description: characters.slice(0, eventDescriptionLimit).join("") || null,
    descriptionMarkdown: descriptionMarkdown && Array.from(descriptionMarkdown).length <= eventDescriptionLimit
      && characters.length <= eventDescriptionLimit ? descriptionMarkdown : null,
  };
}
