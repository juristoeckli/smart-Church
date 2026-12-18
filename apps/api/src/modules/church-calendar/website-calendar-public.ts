import type { FastifyInstance } from "fastify";
import type { Pool, PoolClient } from "pg";
import { addDays, cleanLocalDateTime, startOfDay, wallDate } from "../../calendar-occurrences.js";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { readWebsiteNativeContentSiteId, websiteNativeContentHref } from "../website-pages/native-content-path.js";
import { readPublishedNativeSlugs } from "../website-pages/native-content-slugs.js";
import { websiteCalendarWindow } from "./website-calendar.js";
import { readWebsiteCalendarDirectRegistrationLinks, readWebsiteCalendarRegistrationLinks, type RegistrationLinks } from "./website-calendar-registration-links.js";
import { readPublishedWebsiteCalendarManualAppointments, type WebsiteCalendarManualOccurrence } from "./website-calendar-manual.js";
import { readWebsiteCalendarImageMetadata, type WebsiteCalendarImageMetadata } from "./website-calendar-image.js";
import { normalizeWebsiteCalendarTopicKey, readWebsiteCalendarOccurrenceTopicKeys, readWebsiteCalendarTopicChoices,
  type WebsiteCalendarTopicChoice } from "./website-calendar-topics.js";
import {
  listWebsitePublicCalendars, readWebsiteCalendarOccurrencesForReferences,
  type WebsiteCalendarOccurrence, type WebsiteCalendarReference, type WebsiteCalendarWindow,
} from "./website-calendar-occurrences.js";

const base = "/api/public/church-calendar/website-calendar/";
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const cacheBatchSize = 100;
const contentPolicy = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
const copy = {
  en: { title: "Website calendar", unavailable: "This calendar page is unavailable.", filters: "Filter events by calendar", topics: "Filter events by topic", allTopics: "All topics",
    all: "All calendars", standalone: "Website appointment", allDay: "All day", details: "Event website", groupRegistration: "Sign up for the group", eventRegistration: "Register for the event", aiImage: "AI-generated image", empty: "No events match this selection." },
  de: { title: "Website-Kalender", unavailable: "Diese Kalenderseite ist nicht verfügbar.", filters: "Veranstaltungen nach Kalender filtern", topics: "Veranstaltungen nach Thema filtern", allTopics: "Alle Themen",
    all: "Alle Kalender", standalone: "Website-Termin", allDay: "Ganztägig", details: "Website zur Veranstaltung", groupRegistration: "Für die Gruppe anmelden", eventRegistration: "Für die Veranstaltung anmelden", aiImage: "KI-generiertes Bild", empty: "Für diese Auswahl sind keine Veranstaltungen vorhanden." },
  fr: { title: "Calendrier du site", unavailable: "Cette page de calendrier est indisponible.", filters: "Filtrer les événements par calendrier", topics: "Filtrer les événements par sujet", allTopics: "Tous les sujets",
    all: "Tous les calendriers", standalone: "Rendez-vous du site", allDay: "Toute la journée", details: "Site de l’événement", groupRegistration: "S’inscrire au groupe", eventRegistration: "S’inscrire à l’événement", aiImage: "Image générée par IA", empty: "Aucun événement ne correspond à cette sélection." },
  it: { title: "Calendario del sito", unavailable: "Questa pagina del calendario non è disponibile.", filters: "Filtra gli eventi per calendario", topics: "Filtra gli eventi per argomento", allTopics: "Tutti gli argomenti",
    all: "Tutti i calendari", standalone: "Appuntamento del sito", allDay: "Tutto il giorno", details: "Sito dell’evento", groupRegistration: "Iscriviti al gruppo", eventRegistration: "Iscriviti all’evento", aiImage: "Immagine generata con IA", empty: "Nessun evento corrisponde a questa selezione." },
};
type Language = keyof typeof copy;
const locales = Object.fromEntries(Object.keys(copy).map(language => [language, {
  date: new Intl.DateTimeFormat(language, { timeZone: "UTC", dateStyle: "full" }),
  time: new Intl.DateTimeFormat(language, { timeZone: "UTC", hour: "numeric", minute: "2-digit" }),
}])) as Record<Language, { date: Intl.DateTimeFormat; time: Intl.DateTimeFormat }>;

type Settings = {
  departmentId: string; title: string; calendarIds: string[]; topicKeys: string[];
  horizonDays: number; displayLimit: number; timeZone: string | null; clock: Date; showRegistrationLinks: boolean; showAppointmentImages: boolean;
};
type Choice = { id: string; name: string };
type CalendarFilters = { calendar?: string; topic?: string };
type CachedReference = WebsiteCalendarReference & {
  calendarId: string; startsAt: string; cursorStart: string; cursorOriginal: string;
  previewTitle: string | null; previewText: string | null;
};
type AgendaEntry =
  | { kind: "imported"; occurrence: WebsiteCalendarOccurrence }
  | { kind: "standalone"; occurrence: WebsiteCalendarManualOccurrence };
type AgendaTime = Pick<WebsiteCalendarOccurrence, "allDay" | "startsAt" | "endsAt" | "startsAtUtc" | "endsAtUtc" | "startDate" | "endDateExclusive">;
export type WebsiteCalendarNativeKind = "calendar-imported" | "calendar-manual";

export function websiteCalendarNativeTarget(entry: AgendaEntry) {
  return entry.kind === "imported"
    ? { kind: "calendar-imported" as const, id: entry.occurrence.appointmentId, occurrence: entry.occurrence.originalStart }
    : { kind: "calendar-manual" as const, id: entry.occurrence.id, occurrence: null };
}

type CalendarPage = {
  title: string; calendars: Choice[]; topics: WebsiteCalendarTopicChoice[]; occurrences: AgendaEntry[];
  registrationLinks: Map<string, RegistrationLinks>; standaloneRegistrationLinks: Map<string, RegistrationLinks>;
  images: Map<string, WebsiteCalendarImageMetadata>;
  siteId: string | null;
  slugs: Map<string, string>;
};

function visitorLanguage(header: string | undefined): Language {
  const preferences = header?.split(",").flatMap(preference => {
    const match = /^\s*([a-z]{2})(?:-[a-z0-9]+)*\s*(?:;\s*q=(0(?:\.\d{0,3})?|1(?:\.0{0,3})?))?\s*$/i.exec(preference);
    if (!match) return [];
    const language = match[1]!.toLowerCase();
    const quality = Number(match[2] ?? 1);
    return quality > 0 && Object.hasOwn(copy, language) ? [{ language: language as Language, quality }] : [];
  });
  return preferences?.sort((a, b) => b.quality - a.quality)[0]?.language ?? "en";
}

function escapeHtml(text: string) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}

function html(language: Language, title: string, content: string) {
  return `<!doctype html>
<html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
  :root{color-scheme:light dark;--canvas:#eff3fa;--sheet:#fcfdff;--text:#191f30;--subtle:#484f63;--line:#c9d3e4;--blue:#244681;--chosen:#dae7ff}
  @media(prefers-color-scheme:dark){:root{--canvas:#151c29;--sheet:#202939;--text:#edf2ff;--subtle:#b6c0d4;--line:#46536b;--blue:#b5cbff;--chosen:#303f60}}
  *{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--text);font:1rem/1.55 system-ui,sans-serif}
  main{width:min(100% - 2rem,64rem);margin-inline:auto;padding-block:clamp(2rem,7vw,5rem)}
  h1,h2,h3,p{overflow-wrap:anywhere}h1{margin:0;color:var(--text);font-size:clamp(2rem,7vw,4.25rem);line-height:1.08;letter-spacing:-.035em}
  header{border-top:.45rem solid var(--blue);padding:clamp(1rem,4vw,2.6rem) 0 1rem}a{color:var(--blue);text-underline-offset:.18em}
  a:focus-visible{outline:.15rem solid var(--blue);outline-offset:.2rem}nav{display:flex;flex-wrap:wrap;align-items:center;gap:.55rem;margin:0 0 2rem}
  nav a{padding:.4rem .72rem;border:1px solid var(--line);border-radius:.25rem;background:var(--sheet);overflow-wrap:anywhere}
  nav a[aria-current]{background:var(--chosen);border-color:var(--blue);font-weight:700}
  section{margin:1.8rem 0}section h2{font-size:clamp(1rem,4vw,1.25rem);margin:0 0 .4rem;color:var(--subtle);font-weight:700}
  article{display:grid;grid-template-columns:minmax(0,12.25rem) minmax(0,1fr);gap:1rem;background:var(--sheet);padding:clamp(.85rem,3vw,1.55rem);border:1px solid var(--line);margin:.35rem 0 .8rem}
  h3{font-size:clamp(1.2rem,4.5vw,1.65rem);line-height:1.2;margin:0 0 .22rem}.schedule{font-weight:700;color:var(--blue);margin:0}
  .calendar,.place,.subtitle,.empty{color:var(--subtle);margin:.25rem 0}.description{white-space:pre-wrap;margin:.65rem 0}.event-links{display:flex;gap:.5rem 1rem;flex-wrap:wrap;margin:.65rem 0 0}
  figure{margin:.85rem 0}figure img{display:block;width:100%;aspect-ratio:16/9;object-fit:cover;border-radius:.45rem}
  figcaption{color:var(--subtle);font-size:.9rem;margin:.3rem 0}
  @media(max-width:34rem){article{grid-template-columns:minmax(0,1fr);gap:.35rem}}
</style></head><body><main><header><h1>${escapeHtml(title)}</h1></header>${content}</main></body></html>`;
}

function renderTime(language: Language, occurrence: AgendaTime) {
  const { date, time } = locales[language];
  const makeTime = (clock: string, display: string) => `<time datetime="${escapeHtml(clock)}">${escapeHtml(display)}</time>`;
  if (occurrence.allDay) {
    const { startDate, endDateExclusive } = occurrence;
    const label = escapeHtml(copy[language].allDay);
    if (!startDate || !endDateExclusive) return label;
    const lastDay = addDays(startOfDay(endDateExclusive), -1);
    return lastDay > startOfDay(startDate)
      ? label + " · " + makeTime(lastDay.toISOString().slice(0, 10), date.format(lastDay)) : label;
  }

  const start = makeTime(occurrence.startsAtUtc ?? occurrence.startsAt, time.format(wallDate(occurrence.startsAt)));
  if (occurrence.endsAt === occurrence.startsAt && occurrence.endsAtUtc === occurrence.startsAtUtc) return start;
  const end = wallDate(occurrence.endsAt);
  const endLabel = (occurrence.startsAt.slice(0, 10) === occurrence.endsAt.slice(0, 10) ? "" : date.format(end) + " · ") + time.format(end);
  return start + " – " + makeTime(occurrence.endsAtUtc ?? occurrence.endsAt, endLabel);
}

export function websiteCalendarImageHref(pageId: string, occurrence: WebsiteCalendarReference) {
  return base + pageId + "/images/" + occurrence.appointmentId + "?originalStart=" + encodeURIComponent(occurrence.originalStart);
}

function renderPhoto(language: Language, pageId: string, occurrence: WebsiteCalendarOccurrence, image: WebsiteCalendarImageMetadata | undefined) {
  if (!image) return "";
  const href = websiteCalendarImageHref(pageId, occurrence);
  const caption = [image.credit, image.aiGenerated ? copy[language].aiImage : ""].filter(Boolean).join(" · ");
  return `<figure><img src="${escapeHtml(href)}" alt="${escapeHtml(image.altText)}" loading="lazy" decoding="async"
    style="object-position:${image.focalX}% ${image.focalY}%">${caption ? `<figcaption>${escapeHtml(caption)}</figcaption>` : ""}</figure>`;
}

function renderOccurrence(language: Language, entry: AgendaEntry, registration: RegistrationLinks | undefined, photo: string, detailHref: string | null) {
  const languageCopy = copy[language];
  const occurrence = entry.occurrence;
  const calendarName = entry.kind === "imported" ? entry.occurrence.calendarName : languageCopy.standalone;
  const subtitle = entry.kind === "imported" ? entry.occurrence.subtitle : "";
  const links = [
    { href: occurrence.url, label: languageCopy.details },
    { href: registration?.groupHref, label: languageCopy.groupRegistration },
    { href: registration?.eventHref, label: languageCopy.eventRegistration },
  ].flatMap(({ href, label }) => href
    ? [`<a href="${escapeHtml(href)}" rel="noreferrer noopener">${escapeHtml(label)}</a>`] : []).join("");
  const title = escapeHtml(occurrence.title);
  return `<article><div><p class="schedule">${renderTime(language, occurrence)}</p>
    <p class="calendar">${escapeHtml(calendarName)}</p></div>
    <div><h3>${detailHref ? `<a href="${escapeHtml(detailHref)}">${title}</a>` : title}</h3>
    ${photo}
    ${subtitle ? `<p class="subtitle">${escapeHtml(subtitle)}</p>` : ""}
    ${occurrence.place ? `<p class="place">${escapeHtml(occurrence.place)}</p>` : ""}
    ${occurrence.description ? `<p class="description">${escapeHtml(occurrence.description)}</p>` : ""}
    ${links ? `<p class="event-links">${links}</p>` : ""}</div></article>`;
}

function filterUrl(pageId: string, filters: CalendarFilters) {
  const parameters = new URLSearchParams();
  if (filters.calendar) parameters.set("calendar", filters.calendar);
  if (filters.topic) parameters.set("topic", filters.topic);
  return escapeHtml(base + pageId + (parameters.size ? "?" + parameters : ""));
}

function renderPage(language: Language, pageId: string, filters: CalendarFilters, page: CalendarPage) {
  const languageCopy = copy[language];
  const choices = page.calendars.map(calendar =>
    `<a href="${filterUrl(pageId, { ...filters, calendar: calendar.id })}"${filters.calendar === calendar.id ? ' aria-current="page"' : ""}>${escapeHtml(calendar.name)}</a>`,
  ).join("");
  const navigation = choices || filters.calendar
    ? `<nav aria-label="${escapeHtml(languageCopy.filters)}"><a href="${filterUrl(pageId, { topic: filters.topic })}"${filters.calendar ? "" : ' aria-current="page"'}>${escapeHtml(languageCopy.all)}</a>${choices}</nav>` : "";
  const topics = page.topics.map(topic =>
    `<a href="${filterUrl(pageId, { ...filters, topic: topic.key })}"${filters.topic === topic.key ? ' aria-current="page"' : ""}>${escapeHtml(topic.name)}</a>`,
  ).join("");
  const topicNavigation = topics || filters.topic
    ? `<nav aria-label="${escapeHtml(languageCopy.topics)}"><a href="${filterUrl(pageId, { calendar: filters.calendar })}"${filters.topic ? "" : ' aria-current="page"'}>${escapeHtml(languageCopy.allTopics)}</a>${topics}</nav>` : "";
  const byDay = new Map<string, AgendaEntry[]>();
  for (const entry of page.occurrences) {
    const day = entry.occurrence.startsAt.slice(0, 10);
    const sameDay = byDay.get(day);
    if (sameDay) sameDay.push(entry);
    else byDay.set(day, [entry]);
  }
  const sections = [...byDay].map(([day, entries]) => `<section aria-labelledby="day-${day}">
    <h2 id="day-${day}"><time datetime="${day}">${escapeHtml(locales[language].date.format(startOfDay(day)))}</time></h2>
    ${entries.map(entry => {
      const target = websiteCalendarNativeTarget(entry);
      const detailHref = page.siteId ? websiteNativeContentHref(page.siteId, pageId, target.kind, target.id, target.occurrence, page.slugs.get(target.kind + ":" + target.id)) : null;
      if (entry.kind === "standalone") return renderOccurrence(language, entry, page.standaloneRegistrationLinks.get(entry.occurrence.id), "", detailHref);
      const occurrence = entry.occurrence;
      return renderOccurrence(language, entry, page.registrationLinks.get(occurrenceKey(occurrence)),
        renderPhoto(language, pageId, occurrence, page.images.get(occurrence.appointmentId)), detailHref);
    }).join("")}</section>`).join("");
  return html(language, page.title, navigation + topicNavigation + (sections || `<p class="empty">${escapeHtml(languageCopy.empty)}</p>`));
}

function occurrenceKey(occurrence: WebsiteCalendarReference) {
  return occurrence.appointmentId + ":" + occurrence.originalStart;
}

async function readCachedLiveOccurrences(client: PoolClient, settings: Settings, calendarIds: string[], window: WebsiteCalendarWindow, topics?: readonly string[], search?: { q: string; offset: number; limit: number }) {
  const occurrences: WebsiteCalendarOccurrence[] = [];
  const limit = search?.limit ?? Math.min(settings.displayLimit, 100);
  let skipped = 0;
  let cursor: CachedReference | undefined;
  while (calendarIds.length && occurrences.length < limit) {
    const { rows }: { rows: CachedReference[] } = await client.query<CachedReference>(
      `SELECT cached.appointment_id AS "appointmentId",cached.calendar_id AS "calendarId",
              to_char(cached.original_start,'YYYY-MM-DD"T"HH24:MI:SS') AS "originalStart",
              to_char(cached.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "startsAt",
              cached.starts_at::text AS "cursorStart",cached.original_start::text AS "cursorOriginal",
              custom.preview_title AS "previewTitle",custom.preview_text AS "previewText"
         FROM church_calendar_website_occurrences cached
         LEFT JOIN church_calendar_website_customizations custom
           ON custom.department_id=cached.department_id AND custom.appointment_id=cached.appointment_id
          AND custom.original_start=cached.original_start
        WHERE cached.department_id=$1 AND cached.calendar_id=ANY($2::uuid[])
          AND custom.hidden IS DISTINCT FROM TRUE AND cached.starts_at < ($3::date + 1)::timestamp
          AND ($4::timestamp IS NULL OR (cached.starts_at,cached.appointment_id,cached.original_start)>($4::timestamp,$5::uuid,$6::timestamp))
        ORDER BY cached.starts_at,cached.appointment_id,cached.original_start
        LIMIT $7`,
      [settings.departmentId, calendarIds, window.through, cursor?.cursorStart ?? null, cursor?.appointmentId ?? null,
        cursor?.cursorOriginal ?? null, cacheBatchSize],
    );
    if (!rows.length) break;
    const live = await readWebsiteCalendarOccurrencesForReferences(client, settings.departmentId, calendarIds, window, rows);
    const visible = new Map(live.map(occurrence => [occurrenceKey(occurrence), occurrence]));
    const topicMatches = topics && await readWebsiteCalendarOccurrenceTopicKeys(client, settings.departmentId, live, topics);
    for (const cached of rows) {
      const occurrence = visible.get(occurrenceKey(cached));
      if (occurrence?.calendarId !== cached.calendarId || occurrence.startsAt !== cached.startsAt
        || (topics && !(topicMatches && topicMatches.get(occurrenceKey(occurrence))?.length))) continue;
      const title = cached.previewTitle ?? occurrence.title;
      if (search && !title.toLowerCase().includes(search.q) && !occurrence.startsAt.toLowerCase().includes(search.q)
        && occurrence.appointmentId !== search.q) continue;
      if (search && skipped < search.offset) { skipped++; continue; }
      occurrences.push({ ...occurrence, title, description: cached.previewText ?? occurrence.description });
      if (occurrences.length === limit) break;
    }
    if (rows.length < cacheBatchSize) break;
    cursor = rows.at(-1);
  }
  return occurrences;
}

async function readPublishedWebsiteCalendarSettings(client: PoolClient, pageId: string, departmentId?: string) {
  const { rows: [settings] } = await client.query<Settings>(
    `SELECT page.department_id AS "departmentId",page.title,page.calendar_ids AS "calendarIds",page.website_tag_keys AS "topicKeys",
            page.horizon_days AS "horizonDays",page.display_limit AS "displayLimit",site.time_zone AS "timeZone",now() AS clock,
            page.show_registration_links AS "showRegistrationLinks",page.show_appointment_images AS "showAppointmentImages"
       FROM church_calendar_website_settings page JOIN departments site ON site.id=page.department_id
      WHERE page.page_id=$1 AND ($2::uuid IS NULL OR page.department_id=$2) AND page.enabled AND 'church-calendar'=ANY(site.enabled_modules)`,
    [pageId, departmentId ?? null],
  );
  return settings;
}

async function readAgendaChoices(client: PoolClient, settings: Settings) {
  const allowed = new Set(settings.calendarIds);
  const calendars = (await listWebsitePublicCalendars(client, settings.departmentId)).filter(calendar => allowed.has(calendar.id));
  const topics = await readWebsiteCalendarTopicChoices(client, settings.departmentId, settings.topicKeys);
  return { title: settings.title, calendars, topics };
}

export async function readWebsiteCalendarAgendaChoices(client: PoolClient, pageId: string, departmentId: string) {
  const settings = await readPublishedWebsiteCalendarSettings(client, pageId, departmentId);
  return settings ? readAgendaChoices(client, settings) : null;
}

type AgendaRestrictions = { departmentId?: string; displayLimit?: number; requireApprovedFilters?: boolean;
  calendarIds?: readonly string[]; topicKeys?: readonly string[];
  horizon?: { amount: number; unit: "days" | "months" | "years" } | null;
};

function restrictedWindow(settings: Settings, horizon: AgendaRestrictions["horizon"]): WebsiteCalendarWindow {
  const window = websiteCalendarWindow(settings.horizonDays, settings.timeZone, settings.clock);
  if (!horizon) return window;
  const from = startOfDay(window.from);
  let exclusive: Date;
  if (horizon.unit === "days") exclusive = addDays(from, Math.min(horizon.amount, settings.horizonDays));
  else {
    const monthOffset = Math.min(horizon.unit === "years" ? horizon.amount * 12 : horizon.amount, 12);
    exclusive = new Date(from);
    const day = exclusive.getUTCDate();
    exclusive.setUTCDate(1);
    exclusive.setUTCMonth(exclusive.getUTCMonth() + monthOffset);
    const last = new Date(exclusive);
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    exclusive.setUTCDate(Math.min(day, last.getUTCDate()));
  }
  const through = addDays(exclusive, -1).toISOString().slice(0, 10);
  return { ...window, through: through < window.through ? through : window.through };
}

/** Share the exact current public agenda with callers that already own a repeatable-read transaction. */
export async function readWebsiteCalendarAgenda(
  client: PoolClient, pageId: string, filters: CalendarFilters = {},
  restrictions: AgendaRestrictions = {},
): Promise<CalendarPage | null> {
  const stored = await readPublishedWebsiteCalendarSettings(client, pageId, restrictions.departmentId);
  if (!stored) return null;
  const settings = restrictions.displayLimit === undefined
    ? stored : { ...stored, displayLimit: Math.min(stored.displayLimit, restrictions.displayLimit) };
  const { title, calendars, topics } = await readAgendaChoices(client, settings);
  const allowedCalendars = new Set(calendars.map(calendar => calendar.id));
  const allowedTopics = new Set(topics.map(topic => topic.key));
  const calendarSelection = restrictions.calendarIds;
  const topicSelection = restrictions.topicKeys;
  const selected = calendars.filter(calendar => (!filters.calendar || calendar.id === filters.calendar)
    && (calendarSelection === undefined || calendarSelection.includes(calendar.id))).map(calendar => calendar.id);
  const requestedTopics = topicSelection === undefined ? (filters.topic ? [filters.topic] : undefined)
    : topicSelection.filter(topic => !filters.topic || topic === filters.topic);
  const topicAllowed = (!filters.topic || allowedTopics.has(filters.topic))
    && (topicSelection === undefined || topicSelection.every(topic => allowedTopics.has(topic)));
  const calendarsAllowed = calendarSelection === undefined || calendarSelection.every(id => allowedCalendars.has(id));
  if (!calendarsAllowed || (restrictions.requireApprovedFilters && (!topicAllowed || (filters.calendar && !selected.length)))) return null;
  const window = restrictedWindow(settings, restrictions.horizon);
  const imported = topicAllowed ? await readCachedLiveOccurrences(client, settings, selected, window, requestedTopics) : [];
  const standalone = topicAllowed && !filters.calendar && calendarSelection === undefined
    ? await readPublishedWebsiteCalendarManualAppointments(client, settings.departmentId, window,
        { topicKeys: requestedTopics, limit: settings.displayLimit }) : [];
  const occurrences: AgendaEntry[] = [
    ...imported.map(occurrence => ({ kind: "imported" as const, occurrence })),
    ...standalone.map(occurrence => ({ kind: "standalone" as const, occurrence })),
  ];
  const entryKey = (entry: AgendaEntry) => entry.kind === "imported" ? occurrenceKey(entry.occurrence) : entry.occurrence.id;
  occurrences.sort((left, right) => left.occurrence.startsAt.localeCompare(right.occurrence.startsAt)
    || entryKey(left).localeCompare(entryKey(right)) || left.kind.localeCompare(right.kind));
  const visible = occurrences.slice(0, settings.displayLimit);
  const currentImported = visible.flatMap(entry => entry.kind === "imported" ? [entry.occurrence] : []);
  const currentStandalone = visible.flatMap(entry => entry.kind === "standalone" ? [entry.occurrence] : []);
  const registrationLinks = settings.showRegistrationLinks
    ? await readWebsiteCalendarRegistrationLinks(client, settings.departmentId, currentImported, settings.clock)
    : new Map<string, RegistrationLinks>();
  const standaloneRegistrationLinks = settings.showRegistrationLinks
    ? await readWebsiteCalendarDirectRegistrationLinks(client, settings.departmentId,
        currentStandalone.map(row => ({ key: row.id, groupId: row.groupId, eventId: row.eventId })), settings.clock)
    : new Map<string, RegistrationLinks>();
  const images = settings.showAppointmentImages
    ? await readWebsiteCalendarImageMetadata(client, settings.departmentId, currentImported.map(occurrence => occurrence.appointmentId))
    : new Map<string, WebsiteCalendarImageMetadata>();
  const siteId = await readWebsiteNativeContentSiteId(client, settings.departmentId);
  const slugs = siteId ? await readPublishedNativeSlugs(client, settings.departmentId, visible.map(websiteCalendarNativeTarget)) : new Map<string, string>();
  return { title, calendars, topics, occurrences: visible, registrationLinks, standaloneRegistrationLinks, images, siteId, slugs };
}


type WebsiteCalendarNativeDetail = {
  title: string; subtitle: string; description: string;
  image?: WebsiteCalendarImageMetadata & { href: string };
  facts: { label: string; value: string }[];
  links: { label: string; href: string }[];
};

const detailCopy = {
  en: { when: "Date and time", place: "Location", calendar: "Calendar" },
  de: { when: "Datum und Uhrzeit", place: "Ort", calendar: "Kalender" },
  fr: { when: "Date et heure", place: "Lieu", calendar: "Calendrier" },
  it: { when: "Data e ora", place: "Luogo", calendar: "Calendario" },
};

function nativeDetailTime(language: Language, occurrence: AgendaTime) {
  const { date, time } = locales[language];
  const firstDay = date.format(startOfDay(occurrence.startsAt));
  if (occurrence.allDay) {
    const lastDay = occurrence.endDateExclusive && addDays(startOfDay(occurrence.endDateExclusive), -1);
    const days = lastDay && lastDay > startOfDay(occurrence.startsAt)
      ? firstDay + " – " + date.format(lastDay) : firstDay;
    return days + " · " + copy[language].allDay;
  }
  const first = firstDay + " · " + time.format(wallDate(occurrence.startsAt));
  if (occurrence.startsAt === occurrence.endsAt && occurrence.startsAtUtc === occurrence.endsAtUtc) return first;
  const last = (occurrence.startsAt.slice(0, 10) === occurrence.endsAt.slice(0, 10)
    ? "" : date.format(startOfDay(occurrence.endsAt)) + " · ") + time.format(wallDate(occurrence.endsAt));
  return first + " – " + last;
}

async function readExactCachedOccurrence(client: PoolClient, settings: Settings, id: string, originalStart: string, window: WebsiteCalendarWindow) {
  const { rows: [cached] } = await client.query<Pick<CachedReference, "calendarId" | "startsAt" | "previewTitle" | "previewText">>(
    `SELECT cached.calendar_id AS "calendarId",to_char(cached.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS "startsAt",
            custom.preview_title AS "previewTitle",custom.preview_text AS "previewText"
       FROM church_calendar_website_occurrences cached
       LEFT JOIN church_calendar_website_customizations custom
         ON custom.department_id=cached.department_id AND custom.appointment_id=cached.appointment_id
        AND custom.original_start=cached.original_start
      WHERE cached.department_id=$1 AND cached.appointment_id=$2 AND cached.original_start=$3::timestamp
        AND cached.calendar_id=ANY($4::uuid[]) AND custom.hidden IS DISTINCT FROM TRUE`,
    [settings.departmentId, id, originalStart, settings.calendarIds],
  );
  if (!cached) return null;
  const [live] = await readWebsiteCalendarOccurrencesForReferences(client, settings.departmentId, [cached.calendarId],
    window, [{ appointmentId: id, originalStart }]);
  if (live?.calendarId !== cached.calendarId || live.startsAt !== cached.startsAt) return null;
  return { ...live, title: cached.previewTitle ?? live.title, description: cached.previewText ?? live.description };
}

/** Read an exact current public occurrence, independently of the agenda's number of displayed entries. */
export async function readWebsiteCalendarNativeDetail(
  client: PoolClient, departmentId: string, sourceId: string, kind: WebsiteCalendarNativeKind, id: string,
  occurrence: string | null, language: Language = "en",
): Promise<WebsiteCalendarNativeDetail | null> {
  if (!isServerModuleEnabled("church-calendar") || !uuid.test(departmentId) || !uuid.test(sourceId) || !uuid.test(id)
    || (kind !== "calendar-imported" && kind !== "calendar-manual") ||
    (kind === "calendar-imported" ? (!occurrence || cleanLocalDateTime(occurrence) !== occurrence) : occurrence !== null)) return null;
  const settings = await readPublishedWebsiteCalendarSettings(client, sourceId, departmentId);
  if (!settings) return null;
  const window = restrictedWindow(settings, null);
  let entry: AgendaEntry;
  let registration: RegistrationLinks | undefined;
  let image: WebsiteCalendarNativeDetail["image"];
  if (kind === "calendar-imported") {
    const imported = await readExactCachedOccurrence(client, settings, id, occurrence!, window);
    if (!imported) return null;
    entry = { kind: "imported", occurrence: imported };
    if (settings.showRegistrationLinks) registration = (await readWebsiteCalendarRegistrationLinks(
      client, departmentId, [imported], settings.clock)).get(occurrenceKey(imported));
    if (settings.showAppointmentImages) {
      const metadata = (await readWebsiteCalendarImageMetadata(client, departmentId, [id])).get(id);
      if (metadata) image = { ...metadata, href: websiteCalendarImageHref(sourceId, imported) };
    }
  } else {
    const [manual] = await readPublishedWebsiteCalendarManualAppointments(client, departmentId, window, { id, limit: 1 });
    if (!manual) return null;
    entry = { kind: "standalone", occurrence: manual };
    if (settings.showRegistrationLinks) registration = (await readWebsiteCalendarDirectRegistrationLinks(client, departmentId,
      [{ key: id, groupId: manual.groupId, eventId: manual.eventId }], settings.clock)).get(id);
  }
  const current = entry.occurrence;
  const labels = detailCopy[language];
  const calendar = entry.kind === "imported" ? entry.occurrence.calendarName : copy[language].standalone;
  const facts = [{ label: labels.when, value: nativeDetailTime(language, current) }, { label: labels.calendar, value: calendar }];
  if (current.place) facts.push({ label: labels.place, value: current.place });
  const links = [
    { href: current.url, label: copy[language].details },
    { href: registration?.groupHref, label: copy[language].groupRegistration },
    { href: registration?.eventHref, label: copy[language].eventRegistration },
  ].flatMap(link => link.href ? [{ label: link.label, href: link.href }] : []);
  return { title: current.title, subtitle: entry.kind === "imported" ? entry.occurrence.subtitle : "",
    description: current.description ?? "", facts, links, ...(image ? { image } : {}) };
}

type CalendarNativeChoice = { kind: WebsiteCalendarNativeKind; id: string; sourceId: string; title: string };

const nativeChoices = `
  SELECT 'calendar-imported'::text AS kind,appointment.id,settings.page_id AS "sourceId",appointment.title
    FROM church_calendar_website_settings settings
    JOIN departments site ON site.id=settings.department_id
    JOIN church_calendar_calendars calendar ON calendar.department_id=settings.department_id AND calendar.id=ANY(settings.calendar_ids)
    JOIN church_calendar_appointments appointment ON appointment.department_id=calendar.department_id AND appointment.calendar_id=calendar.id
   WHERE settings.department_id=$1 AND 'church-calendar'=ANY(site.enabled_modules)
     AND calendar.scope='community' AND calendar.archived_at IS NULL AND appointment.archived_at IS NULL AND NOT appointment.internal_only
     AND EXISTS(SELECT 1 FROM church_calendar_public_feeds feed
       WHERE feed.department_id=calendar.department_id AND feed.calendar_id=calendar.id AND feed.revoked_at IS NULL)
  UNION ALL
  SELECT 'calendar-manual'::text,manual.id,settings.page_id,manual.title
    FROM church_calendar_website_manual_appointments manual
    JOIN church_calendar_website_settings settings USING(department_id)
    JOIN departments site ON site.id=manual.department_id
   WHERE manual.department_id=$1 AND 'church-calendar'=ANY(site.enabled_modules)`;

async function calendarNativeChoicesAvailable(client: PoolClient) {
  if (!isServerModuleEnabled("church-calendar")) return false;
  const { rows: [state] } = await client.query<{ ready: boolean }>(
    "SELECT to_regclass('public.church_calendar_website_settings') IS NOT NULL AND to_regclass('public.church_calendar_website_manual_appointments') IS NOT NULL AS ready");
  return state?.ready === true;
}

/** List approved calendar series and authored Website appointment drafts for presentation administration. */
export async function listWebsiteCalendarNativeContent(client: PoolClient, departmentId: string, q: string, offset: number) {
  if (!uuid.test(departmentId) || !Number.isSafeInteger(offset) || offset < 0 || !await calendarNativeChoicesAvailable(client))
    return { items: [] as CalendarNativeChoice[], nextOffset: null };
  const { rows } = await client.query<CalendarNativeChoice>(`
    SELECT * FROM (${nativeChoices}) content
    WHERE strpos(lower(content.title),lower($2))>0 OR $2=''
    ORDER BY lower(content.title),content.kind,content.id LIMIT 51 OFFSET $3`, [departmentId, q, offset]);
  return { items: rows.slice(0, 50), nextOffset: rows.length > 50 ? offset + 50 : null };
}

/** Select exact native link targets, including each current public occurrence independently of the agenda limit. */
export async function listWebsiteCalendarNativeLinkTargets(client: PoolClient, departmentId: string, sourceId: string, q: string, offset: number) {
  if (!await calendarNativeChoicesAvailable(client)) return { items: [], nextOffset: null };
  const manualWhere = `FROM church_calendar_website_manual_appointments manual
    JOIN church_calendar_website_settings settings USING(department_id)
    JOIN departments site ON site.id=manual.department_id
    WHERE manual.department_id=$1 AND settings.page_id=$2 AND 'church-calendar'=ANY(site.enabled_modules)
      AND (strpos(lower(manual.title),lower($3))>0 OR strpos(lower(to_char(manual.starts_at,'YYYY-MM-DD"T"HH24:MI:SS')),lower($3))>0 OR manual.id::text=lower($3) OR $3='')`;
  const { rows: [total] } = await client.query<{ count: number }>(`SELECT count(*)::int AS count ${manualWhere}`, [departmentId, sourceId, q]);
  const manualCount = total?.count ?? 0;
  const { rows } = await client.query<{ id: string; title: string; detail: string }>(`SELECT manual.id,manual.title,
    to_char(manual.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS detail ${manualWhere}
    ORDER BY manual.starts_at,manual.id LIMIT 51 OFFSET $4`, [departmentId, sourceId, q, offset]);
  type Choice = { target: import("../website-pages/native-content-path.js").WebsiteNativeContentTarget; title: string; detail?: string };
  const items: Choice[] = rows.map(row => ({ target: { sourceId, kind: "calendar-manual", id: row.id, occurrence: null }, title: row.title, detail: row.detail }));
  if (items.length < 51) {
    const settings = await readPublishedWebsiteCalendarSettings(client, sourceId, departmentId);
    if (settings) {
      const occurrences = await readCachedLiveOccurrences(client, settings, settings.calendarIds, restrictedWindow(settings, null), undefined,
        { q: q.toLowerCase(), offset: Math.max(0, offset - manualCount), limit: 51 - items.length });
      items.push(...occurrences.map(occurrence => ({ target: { sourceId, kind: "calendar-imported" as const, id: occurrence.appointmentId, occurrence: occurrence.originalStart },
        title: occurrence.title, detail: occurrence.startsAt })));
    }
  }
  return { items: items.slice(0, 50), nextOffset: items.length > 50 ? offset + 50 : null };
}

export async function isWebsiteCalendarNativeContentSelectable(
  client: PoolClient, departmentId: string, kind: WebsiteCalendarNativeKind, id: string,
) {
  if (!uuid.test(departmentId) || !uuid.test(id) ||
    (kind !== "calendar-imported" && kind !== "calendar-manual") || !await calendarNativeChoicesAvailable(client)) return false;
  const { rowCount } = await client.query(`SELECT 1 FROM (${nativeChoices}) content
    WHERE content.kind=$2 AND content.id=$3 LIMIT 1`, [departmentId, kind, id]);
  return rowCount === 1;
}

async function readPage(pool: Pool, pageId: string, filters: CalendarFilters): Promise<CalendarPage | null> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const page = await readWebsiteCalendarAgenda(client, pageId, filters);
    await client.query("COMMIT");
    return page;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

export function registerPublicWebsiteCalendar(
  app: FastifyInstance, context: Pick<ModuleServerContext, "pool" | "isDatabaseReady" | "activation">,
) {
  app.get<{ Params: { pageId: string }; Querystring: CalendarFilters }>(base + ":pageId", async (request, reply) => {
    reply.type("text/html; charset=utf-8")
      .header("Content-Security-Policy", contentPolicy)
      .header("Cache-Control", "no-store")
      .header("Referrer-Policy", "no-referrer")
      .header("X-Content-Type-Options", "nosniff")
      .header("Vary", "Accept-Language");
    const language = visitorLanguage(request.headers["accept-language"]);
    const unavailable = () => reply.code(404).send(html(language, copy[language].title, `<p class="empty">${escapeHtml(copy[language].unavailable)}</p>`));
    const { pool, activation, isDatabaseReady } = context;
    const { pageId } = request.params;
    const { calendar, topic } = request.query;
    const topicKey = normalizeWebsiteCalendarTopicKey(topic);
    if (!pool || !isDatabaseReady() || !activation.isEnabled() || !uuid.test(pageId)
      || (calendar !== undefined && (typeof calendar !== "string" || !uuid.test(calendar)))
      || (topic !== undefined && !topicKey)) return unavailable();
    try {
      const id = pageId.toLowerCase();
      const filters = { calendar: calendar?.toLowerCase(), topic: topicKey ?? undefined };
      const page = await readPage(pool, id, filters);
      return page ? reply.send(renderPage(language, id, filters, page)) : unavailable();
    } catch (error) {
      request.log.error({ err: error }, "Could not read the public Website Calendar page.");
      return unavailable();
    }
  });
}
