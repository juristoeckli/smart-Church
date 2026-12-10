import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import { isWebsiteCalendarTopicKey } from "./website-calendar-topics.js";

type Row = Record<string, unknown>;

const invalid = "The Website Calendar snapshot has invalid settings or occurrences.";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const wall = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:\.0{1,6})?$/;
const utc = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3,6}Z$/;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && uuid.test(value);
}

function boundedInteger(value: unknown, min: number, max: number) {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0");
}

function isUtc(value: unknown): value is string {
  if (typeof value !== "string" || !utc.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 23) === value.slice(0, 23);
}

function wallSeconds(value: unknown) {
  return typeof value === "string" && wall.test(value) ? cleanLocalDateTime(value) : null;
}

function isDay(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && cleanLocalDateTime(value + "T00:00:00") !== null;
}

function isProjection(value: unknown, row: Row, original: string, startsAt: string) {
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).length !== 16) return false;
  const item = value as Row;
  if (item.appointmentId !== row.appointment_id || item.calendarId !== row.calendar_id || item.originalStart !== original
    || item.startsAt !== startsAt || typeof item.endsAt !== "string" || cleanLocalDateTime(item.endsAt) !== item.endsAt
    || !isText(item.title) || !isText(item.subtitle) || !isText(item.place) || !isText(item.calendarName)
    || (item.description !== null && !isText(item.description))
    || (item.url !== null && (!isText(item.url) || !item.url.startsWith("https://")))) return false;
  if (item.allDay === true) {
    return item.startsAtUtc === null && item.endsAtUtc === null && isDay(item.startDate) && isDay(item.endDateExclusive)
      && item.startDate === startsAt.slice(0, 10) && item.startDate < item.endDateExclusive;
  }
  return item.allDay === false && item.startDate === null && item.endDateExclusive === null
    && isUtc(item.startsAtUtc) && isUtc(item.endsAtUtc) && item.startsAtUtc <= item.endsAtUtc;
}

function isPreview(value: unknown, limit: number, multiline = false) {
  if (value === null) return true;
  if (!isText(value) || !value || value.trim() !== value || [...value].length > limit) return false;
  return !/\p{Cc}/u.test(multiline ? value.replace(/[\t\n]/g, "") : value);
}

export function validateWebsiteCalendarSnapshot(settings: Row[], occurrences: Row[], customizations: Row[]) {
  if (settings.length > 1) throw new Error(invalid);
  const current = settings[0];
  if (!current) {
    if (occurrences.length || customizations.length) throw new Error(invalid);
    return;
  }
  if (!isUuid(current.page_id) || !boundedInteger(current.revision, 1, 2_147_483_647)
    || !isText(current.title) || !current.title || current.title.trim() !== current.title || [...current.title].length > 120
    || !Array.isArray(current.calendar_ids) || current.calendar_ids.length > 100 || !current.calendar_ids.every(isUuid)
    || new Set(current.calendar_ids).size !== current.calendar_ids.length
    || !boundedInteger(current.horizon_days, 1, 366) || !boundedInteger(current.display_limit, 1, 100)
    || !Array.isArray(current.website_tag_keys) || current.website_tag_keys.length > 100 || !current.website_tag_keys.every(isWebsiteCalendarTopicKey)
    || new Set(current.website_tag_keys).size !== current.website_tag_keys.length
    || typeof current.show_registration_links !== "boolean" || typeof current.show_appointment_images !== "boolean"
    || typeof current.enabled !== "boolean" || current.enabled !== (current.next_import_at !== null)
    || (current.last_import_at !== null && !isUtc(current.last_import_at))
    || (current.next_import_at !== null && !isUtc(current.next_import_at))
    || ((current.last_import_at === null) !== (current.import_complete === null))
    || (current.import_complete !== null && typeof current.import_complete !== "boolean")
    || (current.last_import_at === null && occurrences.length)) throw new Error(invalid);

  const references = new Set<string>();
  for (const row of occurrences) {
    const original = wallSeconds(row.original_start);
    const startsAt = wallSeconds(row.starts_at);
    if (!isUuid(row.appointment_id) || !isUuid(row.calendar_id) || !original || !startsAt
      || !isProjection(row.projected, row, original, startsAt)) throw new Error(invalid);
    const reference = row.appointment_id + ":" + original;
    if (references.has(reference)) throw new Error(invalid);
    references.add(reference);
  }

  const customized = new Set<string>();
  for (const row of customizations) {
    const original = wallSeconds(row.original_start);
    if (!isUuid(row.appointment_id) || !original || !boundedInteger(row.revision, 1, 2_147_483_647)
      || !isPreview(row.preview_title, 160) || !isPreview(row.preview_text, 2000, true)
      || typeof row.hidden !== "boolean") throw new Error(invalid);
    const reference = row.appointment_id + ":" + original;
    if (customized.has(reference)) throw new Error(invalid);
    customized.add(reference);
  }
}
