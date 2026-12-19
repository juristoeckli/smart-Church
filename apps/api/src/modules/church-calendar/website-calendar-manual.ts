import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { cleanLocalDateTime } from "../../calendar-occurrences.js";
import { appointmentInstants, appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import type { ModuleServerContext } from "../module-sdk.js";
import { beginWebsiteAudit } from "../website-pages/website-audit-context.js";
import { publicHttpsUrl, type WebsiteCalendarWindow } from "./website-calendar-occurrences.js";
import { normalizeWebsiteCalendarTopicKey, readWebsiteCalendarTopicChoices } from "./website-calendar-topics.js";

const base = "/api/modules/church-calendar/website-calendar/manual-appointments";
const table = "church_calendar_website_manual_appointments";
const wallFormat = 'YYYY-MM-DD"T"HH24:MI:SS';
const maxRevision = 2_147_483_647;
const pageSize = 50;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const timed = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2})?$/;
const day = /^\d{4}-\d{2}-\d{2}$/;
const controls = /\p{Cc}/u;
const summaryControls = /[^\P{Cc}\t\n]/u;
const missing = { error: "Website appointment was not found." };
const invalid = { error: "Enter valid Website appointment details and dates." };
const invalidTopics = { error: "Choose approved Website Calendar topics." };
const invalidLinks = { error: "Choose registration references from this location." };
const denied = { error: "Site administrator access is required to manage Website Calendar appointments." };
const disabled = { error: "Calendar is disabled for this location." };
const stale = { error: "This Website appointment changed. Reload before saving." };
const unavailable = { error: "Website Calendar is temporarily unavailable." };

type Input = {
  title?: string; description?: string | null; place?: string; url?: string | null;
  allDay: boolean; startsAt: string; endsAt: string;
  topicKeys?: string[]; groupId?: string | null; eventId?: string | null;
};
type Appointment = Required<Input> & { id: string; revision: number; publishedAt: Date | null };
export type WebsiteCalendarManualOccurrence = Omit<Appointment, "revision" | "publishedAt"> & {
  startsAtUtc: string | null; endsAtUtc: string | null; startDate: string | null; endDateExclusive: string | null;
};

type Revision = { expectedRevision: number };
type Target = { Params: { id: string } };
type Authority = { moduleEnabled: boolean; timeZone: string | null };
type Operation = (client: PoolClient, departmentId: string, timeZone: string) => Promise<Result>;
type Result = { status: number; body?: unknown };
const pass = (body?: unknown, status = 200): Result => ({ status, body });

const projection = (p = "") => `${p}id,${p}revision,${p}title,${p}description,${p}place,${p}url,${p}all_day AS "allDay",
  to_char(${p}starts_at,'${wallFormat}') AS "startsAt",to_char(${p}ends_at,'${wallFormat}') AS "endsAt",
  ${p}topic_keys AS "topicKeys",${p}group_id AS "groupId",${p}event_id AS "eventId",${p}published_at AS "publishedAt"`;
const columns = projection();

function optionalHttpsUrl(value: string | null | undefined) {
  if (!value?.trim()) return null;
  const link = publicHttpsUrl(value.trim());
  return link && link.length <= 2000 ? link : null;
}

function cleanWallDate(value: string, allDay: boolean) {
  const pattern = allDay ? day : timed;
  if (!pattern.test(value) || value.startsWith("0000-")) return null;
  return cleanLocalDateTime(allDay ? value + "T00:00:00" : value);
}

function presentation(row: Appointment) {
  return row.allDay
    ? { ...row, startsAt: row.startsAt.slice(0, 10), endsAt: row.endsAt.slice(0, 10) }
    : row;
}

function normalizeInput(input: Input, timeZone: string): Required<Input> | null {
  const title = (input.title ?? "").trim(), place = (input.place ?? "").trim();
  const description = (input.description ?? "").replace(/\r\n?/g, "\n").trim();
  const startsAt = cleanWallDate(input.startsAt, input.allDay), endsAt = cleanWallDate(input.endsAt, input.allDay);
  const url = optionalHttpsUrl(input.url);
  if (!startsAt || !endsAt || startsAt >= endsAt || controls.test(title) || controls.test(place)
    || summaryControls.test(description) || (input.url?.trim() && !url)) return null;

  // New timed entries use the site's civil clock. Reject missing spring-forward values,
  // and match Calendar's later-instant policy for repeated fall-back times.
  if (!input.allDay) {
    const instants = appointmentInstants(startsAt, endsAt, timeZone);
    if (!instants || instants.shifted || instants.startsAtUtc >= instants.endsAtUtc) return null;
  }
  const topicKeys: string[] = [];
  for (const raw of input.topicKeys ?? []) {
    const key = normalizeWebsiteCalendarTopicKey(raw);
    if (!key || topicKeys.includes(key)) return null;
    topicKeys.push(key);
  }
  return { title, description, place, url, allDay: input.allDay, startsAt, endsAt, topicKeys,
    groupId: input.groupId?.toLowerCase() ?? null, eventId: input.eventId?.toLowerCase() ?? null };
}

export async function readPublishedWebsiteCalendarManualAppointments(
  client: PoolClient, departmentId: string, window: WebsiteCalendarWindow, options: { topicKey?: string | null; topicKeys?: readonly string[]; limit: number; id?: string },
): Promise<WebsiteCalendarManualOccurrence[]> {
  const topics = options.topicKeys ?? (options.topicKey == null ? null : [options.topicKey]);
  if (!Number.isInteger(options.limit) || options.limit <= 0
    || (topics !== null && topics.some(topic => normalizeWebsiteCalendarTopicKey(topic) !== topic))) return [];
  const { rows } = await client.query<Appointment & {
    active_topics: string[]; active_group: string | null; active_event: string | null;
  }>(`
    SELECT ${projection("manual.")},
      CASE WHEN linked_group.id IS NULL THEN NULL ELSE manual.group_id END AS active_group,
      CASE WHEN linked_event.id IS NULL THEN NULL ELSE manual.event_id END AS active_event,
      ARRAY(
      SELECT approved.key FROM unnest(manual.topic_keys) WITH ORDINALITY AS approved(key,position)
      JOIN church_calendar_tag_definitions definition ON definition.department_id=manual.department_id AND definition.tag_key=approved.key
      WHERE approved.key=ANY(settings.website_tag_keys) ORDER BY approved.position
    ) AS active_topics
    FROM ${table} manual
    JOIN church_calendar_website_settings settings USING(department_id)
    JOIN departments site ON site.id=manual.department_id
    LEFT JOIN church_groups linked_group ON linked_group.id=manual.group_id
      AND linked_group.department_id=manual.department_id AND linked_group.source_system IS NULL
    LEFT JOIN service_events linked_event ON linked_event.id=manual.event_id
      AND linked_event.department_id=manual.department_id AND linked_event.source_system IS NULL
    WHERE manual.department_id=$1 AND settings.enabled AND 'church-calendar'=ANY(site.enabled_modules)
      AND manual.published_at<=transaction_timestamp()
      AND ($6::uuid IS NULL OR manual.id=$6)
      AND manual.starts_at<$3::date+interval '1 day' AND manual.ends_at>$2::date
      AND ($4::text[] IS NULL OR EXISTS (SELECT 1 FROM church_calendar_tag_definitions definition
        WHERE definition.department_id=manual.department_id AND definition.tag_key=ANY($4::text[])
          AND definition.tag_key=ANY(manual.topic_keys) AND definition.tag_key=ANY(settings.website_tag_keys)))
    ORDER BY manual.starts_at,manual.id LIMIT $5`,
  [departmentId, window.from, window.through, topics, Math.min(options.limit, 100), options.id ?? null]);
  return rows.flatMap(row => {
    const instants = row.allDay ? null : appointmentInstants(row.startsAt, row.endsAt, window.timeZone);
    if (!row.allDay && !instants) return [];
    return [{
      id: row.id, title: row.title, description: row.description || null, place: row.place, url: optionalHttpsUrl(row.url),
      allDay: row.allDay,
      startsAt: instants ? appointmentWallTime(Date.parse(instants.startsAtUtc), window.timeZone) : row.startsAt,
      endsAt: instants ? appointmentWallTime(Date.parse(instants.endsAtUtc), window.timeZone) : row.endsAt,
      startsAtUtc: instants?.startsAtUtc ?? null, endsAtUtc: instants?.endsAtUtc ?? null,
      startDate: row.allDay ? row.startsAt.slice(0, 10) : null,
      endDateExclusive: row.allDay ? row.endsAt.slice(0, 10) : null,
      topicKeys: row.active_topics, groupId: row.active_group, eventId: row.active_event,
    }];
  });
}

async function authority(client: PoolClient, departmentId: string, userId: string, write: boolean) {
  const { rows: [result] } = await client.query<Authority>(`
    SELECT 'church-calendar'=ANY(site.enabled_modules) AS "moduleEnabled",site.time_zone AS "timeZone"
    FROM departments site
    JOIN department_memberships member ON member.department_id=site.id AND member.user_id=$2
    JOIN app_users account ON account.id=member.user_id
    WHERE site.id=$1 AND member.role='site_admin' AND account.is_enabled AND NOT account.is_service_user
      AND NOT (account.must_change_password AND account.can_change_password)
    ${write ? "FOR SHARE OF site,member,account" : ""}`, [departmentId, userId]);
  return result;
}

async function approvedTopics(client: PoolClient, departmentId: string) {
  const { rows: [settings] } = await client.query<{ keys: string[] }>(
    "SELECT website_tag_keys AS keys FROM church_calendar_website_settings WHERE department_id=$1", [departmentId],
  );
  return readWebsiteCalendarTopicChoices(client, departmentId, settings?.keys ?? []);
}

type RegistrationReference = { id: string; department_id: string; source_system: string | null };
async function referenceAllowed(
  client: PoolClient, departmentId: string, kind: "group" | "event", id: string | null, previous: string | null,
) {
  if (!id) return true;
  const source = kind === "group" ? "church_groups" : "service_events";
  const { rows: [row] } = await client.query<RegistrationReference>(
    `SELECT id,department_id,source_system FROM ${source} WHERE id=$1`, [id],
  );
  if (!row) return id === previous;
  return row.department_id === departmentId && (row.source_system === null || id === previous);
}

async function readAppointment(client: PoolClient, departmentId: string, id: string) {
  const { rows: [entry] } = await client.query<Appointment>(
    `SELECT ${columns} FROM ${table} WHERE department_id=$1 AND id=$2`, [departmentId, id],
  );
  return entry;
}

async function insertAppointment(client: PoolClient, departmentId: string, input: Required<Input>) {
  const { rows: [entry] } = await client.query<Appointment>(`
    INSERT INTO ${table}(department_id,id,revision,title,description,place,url,all_day,starts_at,ends_at,topic_keys,group_id,event_id)
    VALUES($1,$2,1,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING ${columns}`,
  [departmentId, randomUUID(), input.title, input.description, input.place, input.url, input.allDay, input.startsAt,
    input.endsAt, input.topicKeys, input.groupId, input.eventId]);
  return presentation(entry);
}

async function saveAppointment(
  client: PoolClient, departmentId: string, timeZone: string, input: Input, previous?: Appointment,
) {
  const desired = normalizeInput(input, timeZone);
  if (!desired) return pass(invalid, 400);
  const retained = new Set(previous?.topicKeys ?? []);
  if (desired.topicKeys.some(key => !retained.has(key))) {
    const approved = new Set((await approvedTopics(client, departmentId)).map(choice => choice.key));
    if (desired.topicKeys.some(key => !retained.has(key) && !approved.has(key))) return pass(invalidTopics, 400);
  }
  const groupOk = await referenceAllowed(client, departmentId, "group", desired.groupId, previous?.groupId ?? null);
  const eventOk = await referenceAllowed(client, departmentId, "event", desired.eventId, previous?.eventId ?? null);
  if (!groupOk || !eventOk) return pass(invalidLinks, 400);
  if (!previous) return pass(await insertAppointment(client, departmentId, desired), 201);

  const { id, revision, publishedAt, ...stored } = previous;
  if (Object.entries(desired).every(([key, value]) => JSON.stringify(value) === JSON.stringify(stored[key as keyof Input]))) {
    return pass(presentation(previous));
  }
  if (revision >= maxRevision) return pass(stale, 409);
  const { rows: [entry] } = await client.query<Appointment>(`
    UPDATE ${table} SET title=$4,description=$5,place=$6,url=$7,all_day=$8,starts_at=$9,ends_at=$10,
      topic_keys=$11,group_id=$12,event_id=$13,published_at=NULL,revision=revision+1
    WHERE department_id=$1 AND id=$2 AND revision=$3 RETURNING ${columns}`,
  [departmentId, id, revision, desired.title, desired.description, desired.place, desired.url, desired.allDay,
    desired.startsAt, desired.endsAt, desired.topicKeys, desired.groupId, desired.eventId]);
  return entry ? pass(presentation(entry)) : pass(stale, 409);
}

type Change = "publish" | "withdraw" | "duplicate" | "delete";
async function changeAppointment(client: PoolClient, departmentId: string, previous: Appointment, action: Change) {
  const { id, revision, publishedAt, ...source } = previous;
  if (action === "duplicate") {
    // Duplicating a draft keeps same-site inputs but must never copy a now-foreign reference.
    const groupOk = await referenceAllowed(client, departmentId, "group", source.groupId, source.groupId);
    const eventOk = await referenceAllowed(client, departmentId, "event", source.eventId, source.eventId);
    return pass(await insertAppointment(client, departmentId, {
      ...source, groupId: groupOk ? source.groupId : null, eventId: eventOk ? source.eventId : null,
    }), 201);
  }
  const args = [departmentId, id, revision];
  if (action === "delete") {
    const result = await client.query(`DELETE FROM ${table} WHERE department_id=$1 AND id=$2 AND revision=$3`, args);
    return result.rowCount ? pass(undefined, 204) : pass(stale, 409);
  }
  const publish = action === "publish";
  if (publish && !source.title) return pass({ error: "Enter a title before publishing this Website appointment." }, 400);
  if (Boolean(publishedAt) === publish) return pass(presentation(previous));
  if (revision >= maxRevision) return pass(stale, 409);
  const { rows: [entry] } = await client.query<Appointment>(`
    UPDATE ${table} SET revision=revision+1,published_at=CASE WHEN $4 THEN statement_timestamp() ELSE NULL END
    WHERE department_id=$1 AND id=$2 AND revision=$3 RETURNING ${columns}`,
  [...args, publish]);
  return entry ? pass(presentation(entry)) : pass(stale, 409);
}

const revisionField = { type: "integer", minimum: 1, maximum: maxRevision } as const;
const nullableUuid = { anyOf: [{ type: "string", format: "uuid" }, { type: "null" }] } as const;
const nullableText = (maxLength: number) => ({ anyOf: [{ type: "string", maxLength }, { type: "null" }] });
const appointmentFields = {
  title: { type: "string", maxLength: 160 }, description: nullableText(2000), place: { type: "string", maxLength: 200 },
  url: nullableText(2000), allDay: { enum: [true, false] },
  startsAt: { type: "string", maxLength: 19 }, endsAt: { type: "string", maxLength: 19 },
  topicKeys: { type: "array", maxItems: 100, items: { type: "string", maxLength: 80 } }, groupId: nullableUuid, eventId: nullableUuid,
};
const required = ["allDay", "startsAt", "endsAt"];
const revisionBody = { type: "object", additionalProperties: false, required: ["expectedRevision"],
  properties: { expectedRevision: revisionField } };
const mutationConfig = { realtimeBroadcast: false } as const;
const target = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const searchRule = { type: "string", maxLength: 120 };

export function registerWebsiteCalendarManualAppointments(app: FastifyInstance, context: ModuleServerContext) {
  async function operate(request: FastifyRequest, reply: FastifyReply, write: boolean, run: Operation) {
    reply.header("Cache-Control", "private, no-store");
    const { pool, activation, isDatabaseReady, resolveDepartmentId, validateMutation } = context;
    if (!pool || !activation.isEnabled() || !isDatabaseReady()) return reply.code(503).send(unavailable);
    const departmentId = await resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.activeDepartmentRole !== "site_admin") return reply.code(403).send(denied);
    if (write && !validateMutation(request, reply)) return reply;

    const client = await pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      let result: Result;
      if (write && !await context.lockDepartmentForWrite(client, departmentId)) {
        result = pass({ error: "This location is read-only." }, 423);
      } else {
        if (write) await client.query("SELECT pg_advisory_xact_lock(hashtextextended('website-calendar:' || $1::text,0))", [departmentId]);
        const site = await authority(client, departmentId, user.id, write);
        if (!site) result = pass(denied, 403);
        else if (!site.moduleEnabled) result = pass(disabled, 404);
        else {
          if (write) await beginWebsiteAudit(client, departmentId, user.id);
          result = await run(client, departmentId, canonicalTimeZone(site.timeZone) ?? "UTC");
        }
      }
      await client.query(result.status >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.code(result.status).send(result.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  function scoped(id: string, expectedRevision: number | undefined, run: (client: PoolClient, departmentId: string, timeZone: string, entry: Appointment) => Promise<Result>): Operation {
    return async (client, departmentId, timeZone) => {
      const entry = await readAppointment(client, departmentId, id);
      if (!entry) return pass(missing, 404);
      if (expectedRevision !== undefined && entry.revision !== expectedRevision) return pass(stale, 409);
      return run(client, departmentId, timeZone, entry);
    };
  }

  app.get<{ Querystring: { q?: string; offset?: number } }>(base, {
    schema: { querystring: { type: "object", properties: { q: searchRule, offset: { type: "integer", minimum: 0, maximum: 100_000 } } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId, timeZone) => {
    const q = request.query.q?.trim() ?? "", offset = request.query.offset ?? 0;
    const { rows } = await client.query<Appointment>(`
      SELECT ${columns} FROM ${table} WHERE department_id=$1
        AND (strpos(lower(title),lower($2))>0 OR strpos(lower(place),lower($2))>0)
      ORDER BY starts_at DESC,id LIMIT $3 OFFSET $4`, [departmentId, q, pageSize + 1, offset]);
    return pass({ appointments: rows.slice(0, pageSize).map(presentation),
      nextOffset: rows.length > pageSize ? offset + pageSize : null, timeZone });
  }));

  app.get<{ Querystring: { q?: string } }>(base + "/choices", {
    schema: { querystring: { type: "object", properties: { q: searchRule } } },
  }, (request, reply) => operate(request, reply, false, async (client, departmentId) => {
    const q = request.query.q?.trim() ?? "";
    const topics = await approvedTopics(client, departmentId);
    const groups = await client.query<{ id: string; name: string }>(`
      SELECT id,name FROM church_groups WHERE department_id=$1 AND source_system IS NULL AND status='active'
        AND (visibility IS NULL OR visibility='public') AND public_signup_enabled AND public_signup_token IS NOT NULL
        AND strpos(lower(name),lower($2))>0 ORDER BY lower(name),id LIMIT 30`, [departmentId, q]);
    const events = await client.query<{ id: string; name: string }>(`
      SELECT id,title AS name FROM service_events WHERE department_id=$1 AND source_system IS NULL AND cancelled_at IS NULL
        AND registration_enabled AND registration_token IS NOT NULL AND strpos(lower(title),lower($2))>0
        ORDER BY event_date DESC,lower(title),id LIMIT 30`, [departmentId, q]);
    return pass({ topics, groups: groups.rows, events: events.rows });
  }));

  app.get<Target>(base + "/:id", { schema: { params: target } }, (request, reply) =>
    operate(request, reply, false, scoped(request.params.id, undefined, async (_client, _site, _timeZone, entry) => pass(presentation(entry)))));
  app.post<{ Body: Input }>(base, { config: mutationConfig, schema: { body: {
    type: "object", additionalProperties: false, required, properties: appointmentFields,
  } } }, (request, reply) => operate(request, reply, true, (client, departmentId, timeZone) =>
    saveAppointment(client, departmentId, timeZone, request.body)));
  app.put<Target & { Body: Input & Revision }>(base + "/:id", { config: mutationConfig, schema: { params: target, body: {
    type: "object", additionalProperties: false, required: [...required, "expectedRevision"],
    properties: { ...appointmentFields, expectedRevision: revisionField },
  } } }, (request, reply) => operate(request, reply, true, scoped(request.params.id, request.body.expectedRevision,
    (client, departmentId, timeZone, entry) => saveAppointment(client, departmentId, timeZone, request.body, entry))));
  app.delete<Target & { Body: Revision }>(base + "/:id", { config: mutationConfig, schema: { params: target, body: revisionBody } },
    (request, reply) => operate(request, reply, true, scoped(request.params.id, request.body.expectedRevision,
      (client, departmentId, _timeZone, entry) => changeAppointment(client, departmentId, entry, "delete"))));
  for (const action of ["publish", "withdraw", "duplicate"] as const) {
    app.post<Target & { Body: Revision }>(base + "/:id/" + action, { config: mutationConfig, schema: { params: target, body: revisionBody } },
      (request, reply) => operate(request, reply, true, scoped(request.params.id, request.body.expectedRevision,
        (client, departmentId, _timeZone, entry) => changeAppointment(client, departmentId, entry, action))));
  }
}
