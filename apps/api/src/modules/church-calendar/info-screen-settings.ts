const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const booleans = ["includeInternal", "showSubtitle", "showDescription", "showStaffing"] as const;
const selectionLimit = 24;

export type CalendarInfoScreenSettings = {
  calendarIds: string[];
  resourceIds: string[];
  days: number;
  zoom: number;
} & Record<(typeof booleans)[number], boolean>;

function idSelection(value: unknown, minimum: number) {
  if (!Array.isArray(value) || value.length < minimum || value.length > selectionLimit
    || !value.every((id) => typeof id === "string" && isCalendarInfoScreenId(id))) return null;
  const ids = value.map((id: string) => id.toLowerCase());
  return new Set(ids).size === ids.length ? ids : null;
}

export function parseCalendarInfoScreenSettings(value: unknown): CalendarInfoScreenSettings | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const input = value as Record<string, unknown>;
  const { days, zoom, includeInternal, showSubtitle, showDescription, showStaffing } = input;
  if (Object.keys(input).length !== 8 || !booleans.every((key) => typeof input[key] === "boolean")
    || typeof days !== "number" || !Number.isInteger(days) || days < 1 || days > 14
    || typeof zoom !== "number" || !Number.isInteger(zoom) || zoom < 50 || zoom > 200) return null;
  const calendarIds = idSelection(input.calendarIds, 1);
  const resourceIds = idSelection(input.resourceIds, 0);
  if (!calendarIds || !resourceIds) return null;
  return { calendarIds, resourceIds, days, zoom, includeInternal: includeInternal === true, showSubtitle: showSubtitle === true,
    showDescription: showDescription === true, showStaffing: showStaffing === true };
}

export function parseCalendarInfoScreenName(value: unknown) {
  if (typeof value !== "string") return null;
  const name = value.trim();
  return name && Array.from(name).length <= 120 && !/\p{Cc}/u.test(name) ? name : null;
}

const idList = { type: "array", maxItems: selectionLimit, uniqueItems: true, items: { type: "string", format: "uuid" } } as const;
export const calendarInfoScreenSettingsProperties = {
  calendarIds: { ...idList, minItems: 1 }, resourceIds: idList,
  days: { type: "integer", minimum: 1, maximum: 14 }, zoom: { type: "integer", minimum: 50, maximum: 200 },
  includeInternal: { type: "boolean" }, showSubtitle: { type: "boolean" },
  showDescription: { type: "boolean" }, showStaffing: { type: "boolean" },
} as const;

export function isCalendarInfoScreenId(value: string) {
  return value.length === 36 && uuid.test(value);
}
