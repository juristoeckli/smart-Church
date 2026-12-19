import { eventDescriptionPlainText, safeEventDescriptionLink } from "@smart-church/contracts";
import type { PoolClient } from "pg";
import {
  addDays, calendarOccurrenceExists, cleanLocalDateTime, localDateTime, occurrenceStarts, startOfDay, wallDate, type Recurrence,
} from "../../calendar-occurrences.js";
import { appointmentInstants, appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";

const batchSize = 200;
const maxExpandedOccurrences = 2000;
const wallFormat = 'YYYY-MM-DD"T"HH24:MI:SS';
const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export type WebsiteCalendarWindow = { from: string; through: string; timeZone: string };
export type WebsiteCalendarReference = { appointmentId: string; originalStart: string };
export type WebsiteCalendarOccurrence = WebsiteCalendarReference & {
  calendarId: string;
  calendarName: string;
  title: string;
  subtitle: string;
  place: string;
  description: string | null;
  url: string | null;
  allDay: boolean;
  startsAt: string;
  endsAt: string;
  startsAtUtc: string | null;
  endsAtUtc: string | null;
  startDate: string | null;
  endDateExclusive: string | null;
};

type CalendarChoice = { id: string; name: string };
type Series = {
  id: string; calendar_id: string; calendar_name: string;
  starts_at: string; ends_at: string; time_zone: string | null; all_day: boolean; recurrence: Recurrence | null;
  title: string; subtitle: string; description: string; place: string; url: string;
};
type Exception = {
  appointment_id: string; original_start: string; excluded: boolean;
  overrides: Record<string, unknown>;
};
type Extra = { appointment_id: string; starts_at: string; ends_at: string };

const eligibleCalendar = `
  calendar.department_id=$1 AND calendar.scope='community' AND calendar.archived_at IS NULL
  AND EXISTS (SELECT 1 FROM departments site WHERE site.id=$1 AND 'church-calendar'=ANY(site.enabled_modules))
  AND EXISTS (
    SELECT 1 FROM church_calendar_public_feeds feed
     WHERE feed.department_id=calendar.department_id AND feed.calendar_id=calendar.id AND feed.revoked_at IS NULL
  )`;

const eligibleSeries = `
  SELECT appointment.id,calendar.id AS calendar_id,calendar.name AS calendar_name,
         to_char(appointment.starts_at,'${wallFormat}') AS starts_at,to_char(appointment.ends_at,'${wallFormat}') AS ends_at,
         appointment.time_zone,appointment.all_day,appointment.recurrence,
         appointment.title,appointment.subtitle,appointment.description,appointment.place,appointment.url
    FROM church_calendar_appointments appointment
    JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
   WHERE ${eligibleCalendar} AND calendar.id=ANY($2::uuid[])
     AND appointment.archived_at IS NULL AND NOT appointment.internal_only`;

// Dates use a wider authored-clock window before time-zone conversion. Move and
// end overrides can bring an occurrence into the window even when its seed is outside it.
const exceptionAffectsWindow = `
  (
    (exception.original_start < $4::timestamp AND exception.original_start + (appointment.ends_at-appointment.starts_at) >= $3::timestamp)
    OR (
      left(btrim(exception.overrides->>'startsAt'),10) <= to_char($4::timestamp,'YYYY-MM-DD')
      AND (
        left(btrim(exception.overrides->>'startsAt'),10) >= to_char($3::timestamp-(appointment.ends_at-appointment.starts_at),'YYYY-MM-DD')
        OR left(btrim(exception.overrides->>'endsAt'),10) >= to_char($3::timestamp,'YYYY-MM-DD')
      )
    )
    OR (
      exception.original_start < $4::timestamp
      AND left(btrim(exception.overrides->>'endsAt'),10) >= to_char($3::timestamp,'YYYY-MM-DD')
    )
  )`;
const extraOverlapsWindow = "extra.starts_at < $4::timestamp AND extra.ends_at >= $3::timestamp";
const exceptionExcluded = "(exception.cancelled OR COALESCE(exception.overrides->'internalOnly'='true'::jsonb,false))";
const exceptionFields = `
  exception.appointment_id,to_char(exception.original_start,'${wallFormat}') AS original_start,
  ${exceptionExcluded} AS excluded,
  CASE WHEN ${exceptionExcluded} THEN '{}'::jsonb ELSE jsonb_build_object(
    'startsAt',exception.overrides->'startsAt','endsAt',exception.overrides->'endsAt','allDay',exception.overrides->'allDay',
    'title',exception.overrides->'title','subtitle',exception.overrides->'subtitle','description',exception.overrides->'description',
    'place',exception.overrides->'place','url',exception.overrides->'url'
  ) END AS overrides`;
const extraFields = `
  extra.appointment_id,to_char(extra.starts_at,'${wallFormat}') AS starts_at,to_char(extra.ends_at,'${wallFormat}') AS ends_at`;

export async function listWebsitePublicCalendars(client: PoolClient, departmentId: string): Promise<CalendarChoice[]> {
  const { rows } = await client.query<CalendarChoice>(`
    SELECT calendar.id,calendar.name FROM church_calendar_calendars calendar
     WHERE ${eligibleCalendar} ORDER BY calendar.sort_order,lower(calendar.name),calendar.id`, [departmentId]);
  return rows;
}

function readWindow({ from, through, timeZone }: WebsiteCalendarWindow) {
  const fromTime = cleanLocalDateTime(`${from}T00:00:00`);
  const throughTime = cleanLocalDateTime(`${through}T00:00:00`);
  const displayZone = canonicalTimeZone(timeZone);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(through)
      || !fromTime || !throughTime || !displayZone || fromTime > throughTime
      || wallDate(throughTime).getTime() - wallDate(fromTime).getTime() >= 366 * 86_400_000) {
    throw new RangeError("Website Calendar requires a valid display zone and a window of at most 366 days.");
  }
  const afterThrough = localDateTime(addDays(wallDate(throughTime), 1));
  const instants = appointmentInstants(fromTime, afterThrough, displayZone);
  if (!instants) throw new RangeError("Website Calendar cannot resolve the display window.");
  return {
    from, through, displayZone, utcFrom: instants.startsAtUtc, utcThrough: instants.endsAtUtc,
    paddedFrom: localDateTime(addDays(wallDate(fromTime), -2)),
    paddedThrough: localDateTime(addDays(wallDate(afterThrough), 2)),
  };
}

type Window = ReturnType<typeof readWindow>;

function textOverride(overrides: Record<string, unknown>, field: string, fallback: string) {
  return typeof overrides[field] === "string" ? overrides[field] : fallback;
}

function occurrenceKey(appointmentId: string, originalStart: string) {
  return `${appointmentId}:${originalStart}`;
}

function projectOccurrence(
  series: Series, originalStart: string, duration: number, window: Window, exception?: Exception, extra?: Extra,
): WebsiteCalendarOccurrence | null {
  if (exception?.excluded) return null;
  const overrides = exception?.overrides ?? {};
  const authoredStart = cleanLocalDateTime(overrides.startsAt) ?? originalStart;
  const authoredEnd = cleanLocalDateTime(overrides.endsAt) ?? extra?.ends_at ?? localDateTime(new Date(wallDate(originalStart).getTime() + duration));
  if (authoredEnd < authoredStart) return null;
  const allDay = typeof overrides.allDay === "boolean" ? overrides.allDay : series.all_day;
  const seriesZone = canonicalTimeZone(series.time_zone) ?? window.displayZone;
  const timed = allDay ? null : appointmentInstants(authoredStart, authoredEnd, seriesZone);
  if (!allDay && !timed) return null;
  let startDate: string | null = null;
  let endDateExclusive: string | null = null;
  if (allDay) {
    const day = startOfDay(authoredStart);
    const endDay = startOfDay(authoredEnd);
    const rounded = wallDate(authoredEnd) > endDay ? addDays(endDay, 1) : endDay;
    endDateExclusive = localDateTime(rounded > day ? rounded : addDays(day, 1)).slice(0, 10);
    startDate = authoredStart.slice(0, 10);
    if (startDate > window.through || endDateExclusive <= window.from) return null;
  }
  if (timed && (timed.startsAtUtc >= window.utcThrough
      || (timed.startsAtUtc < window.utcFrom && timed.endsAtUtc <= window.utcFrom))) return null;

  const url = publicHttpsUrl(textOverride(overrides, "url", series.url));
  const description = eventDescriptionPlainText(textOverride(overrides, "description", series.description));
  return {
    appointmentId: series.id, originalStart, calendarId: series.calendar_id, calendarName: series.calendar_name,
    title: textOverride(overrides, "title", series.title), subtitle: textOverride(overrides, "subtitle", series.subtitle),
    place: textOverride(overrides, "place", series.place), description: description || null,
    url, allDay,
    startsAt: timed ? appointmentWallTime(Date.parse(timed.startsAtUtc), window.displayZone) : authoredStart,
    endsAt: timed ? appointmentWallTime(Date.parse(timed.endsAtUtc), window.displayZone) : authoredEnd,
    startsAtUtc: timed?.startsAtUtc ?? null, endsAtUtc: timed?.endsAtUtc ?? null, startDate, endDateExclusive,
  };
}

const credentialParameters = new Set([
  "auth", "authorization", "authorizationcode", "authcode", "code", "credential", "credentials",
  "key", "apikey", "accesskey", "privatekey", "clientsecret", "password", "passwd", "pwd",
  "secret", "session", "sessionid", "sig", "signature", "token", "jwt", "bearer", "samlresponse",
]);

function credentialParameter(name: string) {
  const normalized = name.toLowerCase().replace(/[^a-z0-9]/g, "");
  return credentialParameters.has(normalized) || /(?:token|secret|password|signature)$/.test(normalized);
}

export function publicHttpsUrl(value: string) {
  const safe = safeEventDescriptionLink(value);
  if (!safe?.startsWith("https://")) return null;
  const url = new URL(safe);
  if ([...url.searchParams.keys()].some(credentialParameter)) return null;
  // OAuth and hash-router pages can carry an entire query after the fragment marker.
  let fragment: string;
  try {
    fragment = decodeURIComponent(url.hash.slice(1));
  } catch {
    return null;
  }
  if (fragment.split(/[?&;/]/).some(part => part.includes("=") && credentialParameter(part.split("=", 1)[0]!))) return null;
  return safe;
}

function groupByAppointment<T extends { appointment_id: string }>(rows: readonly T[]) {
  const groups = new Map<string, T[]>();
  for (const row of rows) {
    const existing = groups.get(row.appointment_id);
    if (existing) existing.push(row);
    else groups.set(row.appointment_id, [row]);
  }
  return groups;
}

function sortOccurrences(rows: WebsiteCalendarOccurrence[]) {
  return rows.sort((left, right) => left.startsAt.localeCompare(right.startsAt)
    || (left.startsAtUtc ?? "").localeCompare(right.startsAtUtc ?? "")
    || left.appointmentId.localeCompare(right.appointmentId) || left.originalStart.localeCompare(right.originalStart));
}

/** The caller owns the transaction and should use one repeatable snapshot for an authoritative refresh. */
export async function readWebsiteCalendarOccurrences(
  client: PoolClient, departmentId: string, approvedIds: readonly string[], input: WebsiteCalendarWindow,
): Promise<{ complete: boolean; occurrences: WebsiteCalendarOccurrence[] }> {
  const window = readWindow(input);
  const occurrences: WebsiteCalendarOccurrence[] = [];
  let complete = true;
  let next: string | null = null;
  while (approvedIds.length) {
    const { rows: page }: { rows: Series[] } = await client.query<Series>(`
      ${eligibleSeries} AND ($5::uuid IS NULL OR appointment.id>$5)
       AND (
         (appointment.starts_at < $4::timestamp AND (
           (appointment.recurrence IS NULL AND appointment.ends_at >= $3::timestamp) OR
           (appointment.recurrence IS NOT NULL
             AND (appointment.recurrence->>'endsOn' IS NULL
               OR appointment.recurrence->>'endsOn'>=to_char($3::timestamp-(appointment.ends_at-appointment.starts_at),'YYYY-MM-DD')))
         ))
         OR EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
                     WHERE exception.appointment_id=appointment.id AND NOT ${exceptionExcluded} AND ${exceptionAffectsWindow})
         OR EXISTS (SELECT 1 FROM church_calendar_extra_dates extra WHERE extra.appointment_id=appointment.id AND ${extraOverlapsWindow})
       )
       ORDER BY appointment.id LIMIT $6`,
    [departmentId, approvedIds, window.paddedFrom, window.paddedThrough, next, batchSize]);
    if (!page.length) break;

    const params = [departmentId, page.map(row => row.id), window.paddedFrom, window.paddedThrough];
    const exceptions = await client.query<Exception>(`
      SELECT ${exceptionFields}
        FROM church_calendar_appointment_exceptions exception JOIN church_calendar_appointments appointment ON appointment.id=exception.appointment_id
       WHERE appointment.department_id=$1 AND appointment.id=ANY($2::uuid[])
         AND (${exceptionAffectsWindow} OR EXISTS (
           SELECT 1 FROM church_calendar_extra_dates extra
            WHERE extra.appointment_id=appointment.id AND extra.starts_at=exception.original_start AND ${extraOverlapsWindow}
         ))`, params);
    const extras = await client.query<Extra>(`
      SELECT ${extraFields}
        FROM church_calendar_extra_dates extra JOIN church_calendar_appointments appointment ON appointment.id=extra.appointment_id
       WHERE appointment.department_id=$1 AND appointment.id=ANY($2::uuid[])
         AND ((${extraOverlapsWindow}) OR EXISTS (
           SELECT 1 FROM church_calendar_appointment_exceptions exception
            WHERE exception.appointment_id=appointment.id AND exception.original_start=extra.starts_at
              AND NOT ${exceptionExcluded} AND ${exceptionAffectsWindow}
         ))`, params);
    const exceptionsBySeries = groupByAppointment(exceptions.rows);
    const extrasBySeries = groupByAppointment(extras.rows);
    for (const series of page) {
      const duration = wallDate(series.ends_at).getTime() - wallDate(series.starts_at).getTime();
      const earliest = localDateTime(new Date(wallDate(window.paddedFrom).getTime() - duration));
      const starts = occurrenceStarts(series, earliest, window.paddedThrough, maxExpandedOccurrences + 1);
      if (starts.length > maxExpandedOccurrences) complete = false;
      const byStart = new Map((exceptionsBySeries.get(series.id) ?? []).map(entry => [entry.original_start, entry]));
      const extraByStart = new Map((extrasBySeries.get(series.id) ?? []).map(entry => [entry.starts_at, entry]));
      const originals = new Set([...starts.slice(0, maxExpandedOccurrences).map(localDateTime), ...extraByStart.keys()]);
      for (const entry of byStart.values()) {
        if (!entry.excluded && !originals.has(entry.original_start) && calendarOccurrenceExists(series, entry.original_start)) {
          originals.add(entry.original_start);
        }
      }
      for (const original of originals) {
        const value = projectOccurrence(series, original, duration, window, byStart.get(original), extraByStart.get(original));
        if (value) occurrences.push(value);
      }
    }
    next = page[page.length - 1]!.id;
    if (page.length < batchSize) break;
  }
  return { complete, occurrences: sortOccurrences(occurrences) };
}

/** Recheck cached identities directly before serving their public data. */
export async function readWebsiteCalendarOccurrencesForReferences(
  client: PoolClient, departmentId: string, approvedIds: readonly string[], input: WebsiteCalendarWindow,
  references: readonly WebsiteCalendarReference[],
): Promise<WebsiteCalendarOccurrence[]> {
  const window = readWindow(input);
  if (!approvedIds.length || !references.length) return [];
  const occurrences: WebsiteCalendarOccurrence[] = [];
  const unique = new Map<string, WebsiteCalendarReference>();
  for (const { appointmentId, originalStart } of references) {
    const original = cleanLocalDateTime(originalStart);
    const id = appointmentId.toLowerCase();
    if (original && uuidPattern.test(id)) unique.set(occurrenceKey(id, original), { appointmentId: id, originalStart: original });
  }
  const normalized = [...unique.values()];
  for (let position = 0; position < normalized.length; position += batchSize) {
    const batch = normalized.slice(position, position + batchSize);
    const seriesRows = await client.query<Series>(`${eligibleSeries} AND appointment.id=ANY($3::uuid[])`,
    [departmentId, approvedIds, batch.map(entry => entry.appointmentId)]);
    const seriesById = new Map(seriesRows.rows.map(series => [series.id, series]));
    const values = batch.filter(entry => seriesById.has(entry.appointmentId));
    if (!values.length) continue;
    const params = [values.map(entry => entry.appointmentId), values.map(entry => entry.originalStart)];
    const joinReferences = "JOIN unnest($1::uuid[],$2::timestamp[]) AS selected(id,original) ON selected.id=";
    const exceptions = await client.query<Exception>(`
      SELECT ${exceptionFields} FROM church_calendar_appointment_exceptions exception
      ${joinReferences}exception.appointment_id AND selected.original=exception.original_start`, params);
    const extras = await client.query<Extra>(`
      SELECT ${extraFields} FROM church_calendar_extra_dates extra
      ${joinReferences}extra.appointment_id AND selected.original=extra.starts_at`, params);
    const byKey = new Map(exceptions.rows.map(entry => [occurrenceKey(entry.appointment_id, entry.original_start), entry]));
    const extraByKey = new Map(extras.rows.map(entry => [occurrenceKey(entry.appointment_id, entry.starts_at), entry]));
    for (const { appointmentId, originalStart } of values) {
      const key = occurrenceKey(appointmentId, originalStart);
      const series = seriesById.get(appointmentId)!;
      const extra = extraByKey.get(key);
      const exception = byKey.get(key);
      if (exception?.excluded || (!extra && !calendarOccurrenceExists(series, originalStart))) continue;
      const duration = wallDate(series.ends_at).getTime() - wallDate(series.starts_at).getTime();
      const value = projectOccurrence(series, originalStart, duration, window, exception, extra);
      if (value) occurrences.push(value);
    }
  }
  return sortOccurrences(occurrences);
}
