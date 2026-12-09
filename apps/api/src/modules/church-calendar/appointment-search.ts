import { calendarAppointmentLinkPath } from "@smart-church/contracts";
import type { Pool } from "pg";
import { addDays, cleanLocalDateTime, localDateTime, calendarOccurrenceExists, occurrenceStarts, startOfDay, type Recurrence } from "../../calendar-occurrences.js";
import { appointmentWallTime, canonicalTimeZone, resolveAppointmentWallTime } from "../../calendar-time.js";
import { calendarAppointmentAudienceSql } from "./appointment-audience.js";

type Search = {
  departmentId: string;
  userId: string;
  canViewGroupCalendars: boolean;
  query: string;
  exactId?: string | null;
  now?: number;
};
type Series = { id: string; revision: string; starts_at: string; recurrence: Recurrence | null; additional_starts: Array<{ original: string; extra: boolean }> };
type Occurrence = {
  id: string; original: string; start: string | null; title: string; subtitle: string; place: string;
  calendar_name: string; time_zone: string | null; all_day: boolean;
};
type SearchResult = { id: string; title: string; detail: string; appointmentPath: string };
const candidateLimit = 40;
const addedDateLimit = 200;
const resultLimit = 6;
const midnight = "T00:00:00";
const lastSecond = "T23:59:59";
const utcDay = 86_400_000;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function appointmentSearchFields(alias: string) {
  return ["title", "subtitle", "place"].map(field => `${alias}.${field} ILIKE $5 ESCAPE '!'`).join(" OR ");
}

function effectiveField(field: string) {
  return `CASE WHEN jsonb_typeof(exception.overrides->'${field}')='string'
       THEN exception.overrides->>'${field}' ELSE appointment.${field} END`;
}

const effectiveStart = `left(replace(btrim(exception.overrides->>'startsAt'),' ','T'),19)`;
const whenMoved = `${effectiveStart} BETWEEN to_char($6::timestamp,'YYYY-MM-DD"T"HH24:MI:SS') AND to_char($7::timestamp,'YYYY-MM-DD"T"HH24:MI:SS')`;
const overrideFields = ["title", "subtitle", "place"].map(field => `(${effectiveField(field)}) ILIKE $5 ESCAPE '!'`).join(" OR ");

function calendarPeriod(date: Date, frequency: Recurrence["frequency"]) {
  const first = new Date(date);
  if (frequency === "weekly") return addDays(first, -((first.getUTCDay() + 6) % 7));
  if (frequency === "monthly" || frequency === "monthly_weekday" || frequency === "yearly") first.setUTCDate(1);
  return first;
}

function nextPeriod(date: Date, frequency: Recurrence["frequency"], interval: number) {
  if (frequency === "daily" || frequency === "weekly") return addDays(date, interval * (frequency === "weekly" ? 7 : 1));
  const next = new Date(date);
  if (frequency === "yearly") next.setUTCFullYear(next.getUTCFullYear() + interval);
  else next.setUTCMonth(next.getUTCMonth() + interval);
  return next;
}

function countedStarts(series: Series, through: string) {
  const rule = series.recurrence!;
  const count = Math.min(rule.count!, 500);
  const interval = Math.min(365, Math.max(1, Math.floor(Number(rule.interval) || 1)));
  const limit = rule.endsOn && rule.endsOn < through.slice(0, 10) ? rule.endsOn : through.slice(0, 10);
  const lastDay = startOfDay(limit);
  const dates: string[] = [];
  const matchSeries = { ...series, recurrence: { ...rule, count: undefined } };
  const first = calendarPeriod(startOfDay(series.starts_at), rule.frequency);
  for (let period = first; dates.length < count && period <= lastDay; period = nextPeriod(period, rule.frequency, interval)) {
    // Skip ineligible periods while reusing the Calendar matcher for weekday and date rules.
    const end = localDateTime(addDays(nextPeriod(period, rule.frequency === "yearly" ? "monthly" : rule.frequency, 1), -1)).slice(0, 10);
    const matches = occurrenceStarts(matchSeries, localDateTime(period), (end > limit ? limit : end) + lastSecond, count - dates.length);
    dates.push(...matches.map(localDateTime));
  }
  return dates;
}

function originalStarts(series: Series, from: string, to: string, exact: boolean) {
  const rule = series.recurrence;
  const fallbackStart = series.starts_at.slice(0, 10) + midnight;
  const fallbackEnd = localDateTime(addDays(startOfDay(fallbackStart), 180)).slice(0, 10) + lastSecond;
  const seeds = series.additional_starts.flatMap(({ original, extra }) => {
    const start = cleanLocalDateTime(original);
    return start ? [{ start, extra }] : [];
  });
  if (rule?.count && rule.frequency !== "manual") {
    const through = [to, ...(exact ? [fallbackEnd] : []), ...seeds.map(seed => seed.start)].sort().at(-1)!;
    const counted = new Set(countedStarts(series, through));
    return new Set([...seeds.filter(seed => seed.extra || counted.has(seed.start)).map(seed => seed.start),
      ...[...counted].filter(original => exact || (original >= from && original <= to))]);
  }
  const dates = occurrenceStarts(series, from, to);
  if (exact) {
    dates.push(...occurrenceStarts(series, fallbackStart, fallbackEnd));
    const endsOn = rule?.endsOn;
    if (endsOn && endsOn < from.slice(0, 10)) {
      dates.push(...occurrenceStarts(series, localDateTime(addDays(startOfDay(endsOn), -180)), endsOn + lastSecond));
    }
  }
  return new Set([...dates.map(localDateTime),
    ...seeds.filter(seed => seed.extra || calendarOccurrenceExists(series, seed.start)).map(seed => seed.start)]);
}

function rankMatches(rows: Occurrence[], departmentId: string, now: number, exact: boolean): SearchResult[] {
  const currentTimes = new Map<string | null, { zone: string; local: string; instant: number }>();
  const matches = new Map<string, { row: Occurrence; start: string; zone: string; localRank: number }>();
  const compare = (left: number, right: number, current: number) =>
    Number(left < current) - Number(right < current) || (left >= current ? left - right : right - left);
  for (const row of rows) {
    const start = cleanLocalDateTime(row.start) ?? row.original;
    let current = currentTimes.get(row.time_zone);
    if (!current) {
      const zone = canonicalTimeZone(row.time_zone) ?? "UTC";
      const local = appointmentWallTime(now, zone);
      current = { zone, local, instant: Date.parse(local + "Z") };
      currentTimes.set(row.time_zone, current);
    }
    const localRank = row.all_day && start.slice(0, 10) === current.local.slice(0, 10)
      ? current.instant : Date.parse(start + "Z");
    if (!Number.isFinite(localRank)) continue;
    if (!exact && (localRank < current.instant - 61 * utcDay || localRank > current.instant + 181 * utcDay)) continue;
    const previous = matches.get(row.id);
    if (!previous || compare(localRank, previous.localRank, current.instant) < 0
      || (localRank === previous.localRank && row.original < previous.row.original)) {
      matches.set(row.id, { row, start, zone: current.zone, localRank });
    }
  }
  return [...matches.values()].flatMap(({ row, start, zone, localRank }) => {
    const current = currentTimes.get(row.time_zone)!;
    const rankAt = row.all_day && localRank === current.instant ? now
      : resolveAppointmentWallTime(start, zone)?.instant ?? Date.parse(start + "Z");
    const displayStart = row.all_day ? start.slice(0, 10) : appointmentWallTime(rankAt, zone);
    const appointmentPath = calendarAppointmentLinkPath({
      departmentId, appointmentId: row.id, originalStartAt: row.original, date: displayStart.slice(0, 10),
    });
    if (!appointmentPath) return [];
    const dateLabel = displayStart.slice(0, 16).replace("T", " ");
    return [{ id: row.id, title: row.title, detail: [row.subtitle, dateLabel, row.calendar_name, row.place].filter(Boolean).join(" Â· "),
      appointmentPath, rankAt }];
  }).sort((left, right) => compare(left.rankAt, right.rankAt, now)
    || left.title.localeCompare(right.title) || left.id.localeCompare(right.id))
    .slice(0, resultLimit).map(({ rankAt: _rankAt, ...result }) => result);
}

export async function searchCalendarAppointments(db: Pick<Pool, "query">, {
  departmentId, userId, canViewGroupCalendars, query, exactId = null, now = Date.now(),
}: Search): Promise<SearchResult[]> {
  const search = query.trim().slice(0, 100);
  if ((!exactId && search.length < 2) || (exactId && (exactId.length !== 36 || !uuid.test(exactId)))) return [];
  const day = new Date(now);
  const from = addDays(day, -62).toISOString().slice(0, 10) + midnight;
  const to = addDays(day, 182).toISOString().slice(0, 10) + lastSecond;
  const pattern = "%" + search.replace(/[!_%]/g, "!$&") + "%";
  const audience = calendarAppointmentAudienceSql("$1", "$2", "$3");
  const series = await db.query<Series>(
    `WITH candidates AS MATERIALIZED (
       SELECT appointment.id,appointment.xmin::text AS revision,appointment.starts_at,appointment.recurrence
         FROM church_calendar_appointments appointment
         JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=appointment.department_id
        WHERE appointment.department_id=$1 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
          AND ${audience}
          AND ($4::uuid IS NOT NULL AND appointment.id=$4 OR $4::uuid IS NULL
           AND ((appointment.starts_at <= $7::timestamp
                 AND (appointment.starts_at >= $6::timestamp OR
                     (appointment.recurrence IS NOT NULL AND COALESCE(appointment.recurrence->>'endsOn','9999-12-31') >= to_char($6::timestamp,'YYYY-MM-DD'))))
               OR EXISTS (SELECT 1 FROM church_calendar_extra_dates extra
                          WHERE extra.appointment_id=appointment.id AND extra.starts_at BETWEEN $6::timestamp AND $7::timestamp)
               OR EXISTS (SELECT 1 FROM church_calendar_appointment_exceptions exception
                          WHERE exception.appointment_id=appointment.id AND NOT exception.cancelled AND (${whenMoved})))
           AND (${appointmentSearchFields("appointment")} OR EXISTS (
             SELECT 1 FROM church_calendar_appointment_exceptions exception
              WHERE exception.appointment_id=appointment.id AND NOT exception.cancelled
                AND (exception.original_start BETWEEN $6::timestamp AND $7::timestamp OR (${whenMoved}))
                AND (${overrideFields}))))
        ORDER BY (appointment.starts_at BETWEEN $6::timestamp AND $7::timestamp) DESC,
                 appointment.starts_at DESC,appointment.id
        LIMIT ${candidateLimit}
     )
     SELECT candidate.id,candidate.revision,candidate.recurrence,to_char(candidate.starts_at,'YYYY-MM-DD"T"HH24:MI:SS') AS starts_at,
       COALESCE((SELECT jsonb_agg(jsonb_build_object('original',to_char(additions.original,'YYYY-MM-DD"T"HH24:MI:SS'),'extra',additions.extra))
         FROM (
           SELECT starts.original,bool_or(starts.extra) AS extra FROM (
             SELECT extra.starts_at AS original,true AS extra FROM church_calendar_extra_dates extra
              WHERE extra.appointment_id=candidate.id AND ($4 IS NOT NULL OR extra.starts_at BETWEEN $6::timestamp AND $7::timestamp)
             UNION ALL
             SELECT exception.original_start,EXISTS (
               SELECT 1 FROM church_calendar_extra_dates extra WHERE extra.appointment_id=candidate.id AND extra.starts_at=exception.original_start
             ) FROM church_calendar_appointment_exceptions exception
              WHERE exception.appointment_id=candidate.id AND NOT exception.cancelled AND ($4 IS NOT NULL OR ${whenMoved})
                AND exception.overrides ? 'startsAt'
           ) starts GROUP BY starts.original
           ORDER BY (starts.original BETWEEN $6::timestamp AND $7::timestamp) DESC,starts.original DESC LIMIT ${addedDateLimit}
         ) additions),'[]'::jsonb) AS additional_starts
       FROM candidates candidate`, [departmentId, userId, canViewGroupCalendars, exactId, pattern, from, to],
  );
  const candidates = series.rows.flatMap(row => [...originalStarts(row, from, to, Boolean(exactId))].map(original => ({
    id: row.id, revision: row.revision, original,
  })));
  if (!candidates.length) return [];
  const matches = await db.query<Occurrence>(
    `SELECT appointment.id,to_char(candidate.original,'YYYY-MM-DD"T"HH24:MI:SS') AS original,${effectiveStart} AS start,
            ${effectiveField("title")} AS title,${effectiveField("subtitle")} AS subtitle,${effectiveField("place")} AS place,
            calendar.name AS calendar_name,COALESCE(appointment.time_zone,department.time_zone) AS time_zone,
            CASE WHEN jsonb_typeof(exception.overrides->'allDay')='boolean' THEN (exception.overrides->>'allDay')::boolean ELSE appointment.all_day END AS all_day
       FROM jsonb_to_recordset($4::jsonb) AS candidate(id uuid,revision text,original timestamp)
       JOIN church_calendar_appointments appointment ON appointment.id=candidate.id AND appointment.xmin::text=candidate.revision
       JOIN departments department ON department.id=appointment.department_id
       JOIN church_calendar_calendars calendar ON calendar.id=appointment.calendar_id AND calendar.department_id=department.id
       LEFT JOIN church_calendar_appointment_exceptions exception
         ON exception.appointment_id=appointment.id AND exception.original_start=candidate.original
      WHERE appointment.department_id=$1 AND appointment.archived_at IS NULL AND calendar.archived_at IS NULL
        AND ${audience}
        AND NOT COALESCE(exception.cancelled,false)
        AND ($6::boolean OR (${overrideFields}))`, [departmentId, userId, canViewGroupCalendars, JSON.stringify(candidates), pattern, Boolean(exactId)],
  );
  return rankMatches(matches.rows, departmentId, now, Boolean(exactId));
}
