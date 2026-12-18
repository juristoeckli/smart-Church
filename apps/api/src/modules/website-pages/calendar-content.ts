import type { PoolClient } from "pg";
import { isServerModuleEnabled } from "../module-sdk.js";
import { readWebsiteCalendarAgenda, readWebsiteCalendarAgendaChoices, websiteCalendarImageHref, websiteCalendarNativeTarget } from "../church-calendar/website-calendar-public.js";
import type { WebsiteCalendarImageMetadata } from "../church-calendar/website-calendar-image.js";
import type { WebsiteCalendarOccurrence } from "../church-calendar/website-calendar-occurrences.js";
import { normalizeWebsiteCalendarTopicKey, type WebsiteCalendarTopicChoice } from "../church-calendar/website-calendar-topics.js";
import { normalizeWebsitePageId } from "./model.js";
import { websiteNativeContentHref } from "./native-content-path.js";

type CalendarChoice = { id: string } & Pick<WebsitePageCalendarContent, "title" | "calendars" | "topics">;
type OccurrenceFields = Pick<WebsiteCalendarOccurrence,
  "title" | "description" | "place" | "url" | "allDay"
  | "startsAt" | "endsAt" | "startsAtUtc" | "endsAtUtc" | "startDate" | "endDateExclusive">;
export type WebsitePageCalendarOccurrence = OccurrenceFields & {
  kind: "imported" | "standalone"; subtitle: string; calendarName: string | null;
  groupHref: string | null; eventHref: string | null; detailHref: string | null;
  image: (WebsiteCalendarImageMetadata & { href: string }) | null;
};
export type WebsitePageCalendarContent = {
  title: string; agendaHref: string; calendars: { id: string; name: string }[];
  topics: WebsiteCalendarTopicChoice[]; occurrences: WebsitePageCalendarOccurrence[];
};
export type WebsitePageCalendarOptions = { topicKey?: string | null; calendarId?: string | null; limit?: number };

const moduleId = "church-calendar";
const publicBase = "/api/public/church-calendar/website-calendar/";
const defaultLimit = 6;
const maxLimit = 12;
const requiredTables = [
  "church_calendar_website_settings", "church_calendar_website_occurrences", "church_calendar_website_customizations",
  "church_calendar_website_manual_appointments", "church_calendar_calendars", "church_calendar_public_feeds",
  "church_calendar_appointments", "church_calendar_appointment_exceptions", "church_calendar_extra_dates",
  "church_calendar_tag_definitions", "church_calendar_appointment_images", "church_groups", "service_events", "event_registrations",
];

async function availability(client: PoolClient, departmentId: string) {
  if (!isServerModuleEnabled(moduleId) || !normalizeWebsitePageId(departmentId)) return false;
  const { rows: [result] } = await client.query<{ available: boolean }>(`
    SELECT EXISTS(SELECT 1 FROM departments WHERE id=$1 AND $2=ANY(enabled_modules))
      AND NOT EXISTS (
        SELECT 1 FROM unnest($3::text[]) AS dependency(name) WHERE to_regclass('public.' || name) IS NULL
      ) AS available`, [departmentId, moduleId, requiredTables]);
  return result?.available === true;
}

async function selectableCalendars(client: PoolClient, departmentId: string, pageId?: string) {
  if (!await availability(client, departmentId)) return [];
  const { rows: [page] } = await client.query<{ id: string }>(`
    SELECT page_id AS id FROM church_calendar_website_settings WHERE department_id=$1 AND enabled
      AND ($2::uuid IS NULL OR page_id=$2)`, [departmentId, pageId ?? null]);
  if (!page) return [];
  const choices = await readWebsiteCalendarAgendaChoices(client, page.id, departmentId);
  return choices ? [{ id: page.id, ...choices }] : [];
}

/** The caller has already established the Website Pages administrator's location. */
export function listWebsitePageCalendars(client: PoolClient, departmentId: string): Promise<CalendarChoice[]> {
  return selectableCalendars(client, departmentId);
}

export async function isWebsitePageCalendarSelectable(
  client: PoolClient, departmentId: string, pageId: string, options: Pick<WebsitePageCalendarOptions, "calendarId" | "topicKey"> = {},
) {
  const id = normalizeWebsitePageId(pageId);
  if (!id) return false;
  const [source] = await selectableCalendars(client, departmentId, id);
  return Boolean(source
    && (options.calendarId == null || source.calendars.some(calendar => calendar.id === normalizeWebsitePageId(options.calendarId)))
    && (options.topicKey == null || source.topics.some(topic => topic.key === normalizeWebsiteCalendarTopicKey(options.topicKey))));
}

/** Reuse the native visitor projection in the surrounding page's repeatable-read transaction. */
export async function readWebsitePageCalendarContent(
  client: PoolClient, departmentId: string, pageId: string, options: WebsitePageCalendarOptions = {},
): Promise<WebsitePageCalendarContent | null> {
  const id = normalizeWebsitePageId(pageId);
  const scope = normalizeWebsitePageId(departmentId);
  const topic = options.topicKey == null ? undefined : normalizeWebsiteCalendarTopicKey(options.topicKey);
  const calendar = options.calendarId == null ? undefined : normalizeWebsitePageId(options.calendarId);
  const limit = options.limit ?? defaultLimit;
  if (!id || !scope || topic === null || calendar === null || !Number.isInteger(limit) || limit <= 0
      || !await availability(client, scope)) return null;

  const page = await readWebsiteCalendarAgenda(client, id, { topic, calendar }, {
    departmentId: scope, displayLimit: Math.min(limit, maxLimit), requireApprovedFilters: true,
  });
  if (!page) return null;

  return projectWebsitePageCalendar(page, id, { calendar, topic });
}

export function projectWebsitePageCalendar(page: NonNullable<Awaited<ReturnType<typeof readWebsiteCalendarAgenda>>>, id: string,
  { calendar, topic }: { calendar?: string; topic?: string } = {}): WebsitePageCalendarContent {
  const filters = new URLSearchParams();
  if (calendar) filters.set("calendar", calendar);
  if (topic) filters.set("topic", topic);
  const agendaHref = publicBase + id + (filters.size ? "?" + filters : "");
  const occurrences = page.occurrences.map<WebsitePageCalendarOccurrence>(entry => {
    const { title, description, place, url, allDay, startsAt, endsAt, startsAtUtc, endsAtUtc, startDate, endDateExclusive } = entry.occurrence;
    const time = { allDay, startsAt, endsAt, startsAtUtc, endsAtUtc, startDate, endDateExclusive };
    const target = websiteCalendarNativeTarget(entry);
    const detailHref = page.siteId ? websiteNativeContentHref(page.siteId, id, target.kind, target.id, target.occurrence, page.slugs.get(target.kind + ":" + target.id)) : null;
    const details = { title, description, place, url, detailHref, ...time };
    if (entry.kind === "standalone") {
      const registration = page.standaloneRegistrationLinks.get(entry.occurrence.id);
      return { ...details, kind: "standalone", subtitle: "", calendarName: null, image: null,
        groupHref: registration?.groupHref ?? null, eventHref: registration?.eventHref ?? null };
    }
    const { occurrence } = entry;
    const registration = page.registrationLinks.get(occurrence.appointmentId + ":" + occurrence.originalStart);
    const metadata = page.images.get(occurrence.appointmentId);
    return { ...details, kind: "imported", subtitle: occurrence.subtitle, calendarName: occurrence.calendarName,
      groupHref: registration?.groupHref ?? null, eventHref: registration?.eventHref ?? null,
      image: metadata ? { ...metadata, href: websiteCalendarImageHref(id, occurrence) } : null };
  });
  return { title: page.title, agendaHref, calendars: page.calendars, topics: page.topics, occurrences };
}
