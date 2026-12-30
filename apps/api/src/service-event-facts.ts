import { randomUUID } from "node:crypto";
import { csvDocument } from "./csv-export.js";
import { loadServiceEventCalendarLinks } from "./modules/church-calendar/service-event-calendar-index.js";
import { isServerModuleEnabled } from "./modules/module-sdk.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { serviceEventBuiltInFactKeys, type ServiceEventBuiltInFact, type ServiceEventFactDefinition, type ServiceEventFacts, type ServiceEventFactsPeriod } from "@smart-church/contracts";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
const path = "/api/events/:id/recorded-facts";
const definitionsPath = "/api/events/recorded-fact-definitions";
const numericValue = /^-?(?:0|[1-9][0-9]{0,8})(?:\.[0-9]{1,3})?$/;
const calendarIdPattern = "[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}";
const definitionFields = 'id,label,kind,unit,options,archived_at AS "archivedAt",sort_order AS "sortOrder",'
  + 'encode(sha256(convert_to(jsonb_build_array(label,kind,unit,options,sort_order)::text,\'UTF8\')),\'hex\') AS revision';
const definitionOrder = 'sort_order ASC NULLS LAST,lower(label) COLLATE "C",id';
type DefinitionInput = Pick<ServiceEventFactDefinition, "label" | "kind"> & { unit?: string; options?: string[]; sortOrder?: unknown };
type DefinitionUpdate = DefinitionInput & { expectedRevision: string };
type FactsInput = Omit<ServiceEventFacts, "custom"> & { expectedRevision?: string; custom?: Record<string, string | null> };
const definitionBody = { type: "object", additionalProperties: false, required: ["label", "kind"], properties: {
  label: { type: "string", minLength: 1, maxLength: 80 },
  kind: { type: "string", enum: ["number", "select"] },
  unit: { type: "string", maxLength: 24 },
  sortOrder: { description: "Whole number from 0 to 10000 or null." },
  options: { type: "array", maxItems: 20, items: { type: "string", minLength: 1, maxLength: 80 } },
} } as const;
const definitionUpdateBody = { ...definitionBody, required: [...definitionBody.required, "expectedRevision"], properties: {
  ...definitionBody.properties, expectedRevision: { type: "string", pattern: "^[a-f0-9]{64}$" },
} } as const;
const params = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const count = { type: "integer", minimum: 0, maximum: 1_000_000 } as const;
const body = { type: "object", additionalProperties: false, properties: {
  expectedRevision: { type: "string", pattern: "^[a-f0-9]{64}$" },
  visitors: count, firstTimeVisitors: count,
  custom: { type: "object", maxProperties: 100, propertyNames: {
    pattern: "^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$",
  }, additionalProperties: { anyOf: [{ type: "null" }, { type: "string", minLength: 1, maxLength: 80 }] } },
  collection: { type: "object", additionalProperties: false, required: ["amount", "currency"], properties: {
    amount: { type: "string", pattern: "^(?:0|[1-9][0-9]{0,8})(?:\\.[0-9]{1,3})?$" },
    currency: { type: "string", pattern: "^[A-Z]{3}$" },
  } },
} } as const;
const factRevision = `encode(sha256(convert_to(jsonb_build_array(recorded_facts, fact_definition_ids, built_in_fact_keys)::text,'UTF8')),'hex')`;
const eventFacts = `SELECT ${factRevision} AS revision, recorded_facts AS facts, source_system, cancelled_at, fact_definition_ids, built_in_fact_keys
  FROM service_events WHERE department_id=$1 AND id=$2`;
type EventRow = {
  revision: string;
  facts: ServiceEventFacts | null;
  source_system: string | null;
  cancelled_at: Date | null;
  fact_definition_ids: string[] | null;
  built_in_fact_keys: ServiceEventBuiltInFact[] | null;
};

function factEntry(event: EventRow, facts: ServiceEventFacts = event.facts ?? {}) {
  return { facts, revision: event.revision, editable: !event.cancelled_at, factDefinitionIds: event.fact_definition_ids,
    builtInFactKeys: event.built_in_fact_keys, ...(event.source_system ? { importedEvent: true } : {}) };
}

export function validEventFactSortOrder(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 10_000);
}

function normalizeDefinition(input: DefinitionInput) {
  const label = input.label.trim();
  const unit = input.unit?.trim() || null;
  const options = (input.options ?? []).map(option => option.trim());
  const { kind, sortOrder } = input;
  if (sortOrder !== undefined && !validEventFactSortOrder(sortOrder)) {
    return { error: "Enter a whole-number sort order from 0 to 10000, or leave it blank." } as const;
  }
  if (!label || (kind === "number" && options.length) || (kind === "select" && (unit || options.length < 2
    || options.some(option => !option) || new Set(options.map(option => option.toLowerCase())).size !== options.length))) {
    return { error: "Enter a label and valid, distinct options for select facts, or a unit for a numeric fact." } as const;
  }
  return { label, unit, options, kind, sortOrder };
}

async function definitionHistoryConflict(client: PoolClient, departmentId: string, previous: ServiceEventFactDefinition,
  next: { kind: ServiceEventFactDefinition["kind"]; unit: string | null; options: string[] }) {
  const meaningChanged = previous.kind !== next.kind || previous.unit !== next.unit;
  const removedOptions = previous.options.filter(option => !next.options.includes(option));
  if (!meaningChanged && !removedOptions.length) return null;
  const historyQuery = "SELECT 1 FROM service_events WHERE department_id=$1 AND ";
  const used = meaningChanged
    ? await client.query(historyQuery + "(recorded_facts->'custom') ? $2::text LIMIT 1", [departmentId, previous.id])
    : await client.query(historyQuery + "recorded_facts->'custom'->>$2::text = ANY($3::text[]) LIMIT 1", [departmentId, previous.id, removedOptions]);
  if (!used.rowCount) return null;
  return meaningChanged ? "This fact already has recorded values. Archive it and create a new fact to change its type or unit."
    : "One or more of those options are already recorded. Keep those options, or archive this fact and create a new one.";
}

export function registerServiceEventFactsRoutes(app: FastifyInstance, { pool, available, resolveScope, validateMutation, lockDepartmentForWrite }: Dependencies) {
  async function calendarEventIds(departmentId: string, actorId: string | undefined, selectedCalendars: string[], from: string, to: string) {
    let linkedEventIds: string[] | null = null;
    if (selectedCalendars.length) {
      if (!actorId || !isServerModuleEnabled("church-calendar")) return undefined;
      const { rows: [schema] } = await pool!.query<{ ready: boolean }>(
        `SELECT EXISTS(SELECT 1 FROM departments WHERE id=$1 AND 'church-calendar'=ANY(enabled_modules))
            AND to_regclass('church_calendar_event_generations') IS NOT NULL
            AND to_regclass('church_calendar_appointments') IS NOT NULL
            AND to_regclass('church_calendar_calendars') IS NOT NULL
            AND to_regclass('church_calendar_appointment_exceptions') IS NOT NULL
            AND to_regclass('church_calendar_extra_dates') IS NOT NULL AS ready`, [departmentId],
      );
      if (!schema.ready) return undefined;
      // Event managers have group calendar visibility. Personal calendars still require ownership.
      const links = await loadServiceEventCalendarLinks(pool!, departmentId, null, actorId, true, false, {
        calendarIds: selectedCalendars, from, to,
      });
      linkedEventIds = [...new Set(links.map(({ eventId }) => eventId))];
    }
    return linkedEventIds;
  }

  async function scope(request: FastifyRequest, reply: FastifyReply) {
    if (!pool || !available()) {
      reply.code(503).send({ error: "Event facts are unavailable." });
      return null;
    }
    reply.header("Cache-Control", "private, no-store");
    return resolveScope(request, reply);
  }

  app.get(definitionsPath, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const { rows } = await pool!.query<ServiceEventFactDefinition>(
      "SELECT " + definitionFields + " FROM service_event_fact_definitions WHERE department_id=$1 ORDER BY (archived_at IS NOT NULL)," + definitionOrder,
      [departmentId]);
    return { definitions: rows };
  });

  app.post<{ Body: DefinitionInput }>(definitionsPath, { schema: { body: definitionBody } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const fact = normalizeDefinition(request.body);
    if (fact.error) return reply.code(400).send({ error: fact.error });
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [created] } = await client.query<ServiceEventFactDefinition>(
        "INSERT INTO service_event_fact_definitions(id,department_id,label,kind,unit,options,sort_order) VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING " + definitionFields,
        [randomUUID(), departmentId, fact.label, fact.kind, fact.unit, fact.options, fact.sortOrder ?? null]);
      await client.query("COMMIT");
      return reply.code(201).send(created);
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "An active fact already uses that label." });
      throw error;
    } finally { client.release(); }
  });

  app.put<{ Params: { id: string }; Body: DefinitionUpdate }>(definitionsPath + "/:id", { schema: { params, body: definitionUpdateBody } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const fact = normalizeDefinition(request.body);
    if (fact.error) return reply.code(400).send({ error: fact.error });
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      // Hold the row against entry saves, which use FOR SHARE before recording a value.
      const { rows: [previous] } = await client.query<ServiceEventFactDefinition>(
        "SELECT " + definitionFields + " FROM service_event_fact_definitions WHERE department_id=$1 AND id=$2 FOR UPDATE",
        [departmentId, request.params.id]);
      if (!previous) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "Event fact definition could not be found." });
      }
      const conflict = previous.archivedAt ? "Archived fact definitions are read-only."
        : previous.revision !== request.body.expectedRevision ? "The fact definition changed. Reload it before editing."
        : await definitionHistoryConflict(client, departmentId, previous, fact);
      if (conflict) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: conflict });
      }
      const { rows: [updated] } = await client.query<ServiceEventFactDefinition>(
        "UPDATE service_event_fact_definitions SET label=$3,kind=$4,unit=$5,options=$6,sort_order=$7 WHERE department_id=$1 AND id=$2 RETURNING " + definitionFields,
        [departmentId, request.params.id, fact.label, fact.kind, fact.unit, fact.options,
          fact.sortOrder === undefined ? previous.sortOrder : fact.sortOrder]);
      await client.query("COMMIT");
      return updated;
    } catch (error) {
      await client.query("ROLLBACK");
      if ((error as { code?: string }).code === "23505") return reply.code(409).send({ error: "An active fact already uses that label." });
      throw error;
    } finally { client.release(); }
  });

  app.post<{ Params: { id: string } }>(definitionsPath + "/:id/archive", { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [definition] } = await client.query<ServiceEventFactDefinition>(
        "UPDATE service_event_fact_definitions SET archived_at=COALESCE(archived_at,now()) WHERE department_id=$1 AND id=$2 RETURNING " + definitionFields,
        [departmentId, request.params.id]);
      await client.query("COMMIT");
      return definition ?? reply.code(404).send({ error: "Event fact definition could not be found." });
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });

  app.get<{ Params: { id: string } }>(path, { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const { rows: [event] } = await pool!.query<EventRow>(eventFacts, [departmentId, request.params.id]);
    if (!event) return reply.code(404).send({ error: "Event could not be found." });
    return factEntry(event);
  });

  app.put<{ Params: { id: string }; Body: FactsInput }>(path, { schema: { params, body } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const { expectedRevision, custom: changes = {}, ...submitted } = request.body;

    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [event] } = await client.query<EventRow>(eventFacts + " FOR UPDATE", [departmentId, request.params.id]);
      if (!event || event.cancelled_at) {
        await client.query("ROLLBACK");
        return !event ? reply.code(404).send({ error: "Event could not be found." })
          : reply.code(409).send({ error: "Facts cannot be changed on cancelled events." });
      }
      if (expectedRevision !== undefined && expectedRevision !== event.revision) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ code: "facts_changed", current: factEntry(event),
          error: "The recorded facts changed. Review the latest values before saving." });
      }
      const activeBuiltIns: readonly ServiceEventBuiltInFact[] = event.built_in_fact_keys ?? serviceEventBuiltInFactKeys;
      const selectedDefinitions = event.fact_definition_ids;
      if (serviceEventBuiltInFactKeys.some(key => submitted[key] !== undefined && !activeBuiltIns.includes(key))
        || (selectedDefinitions && Object.keys(changes).some(id => !selectedDefinitions.includes(id)))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The selected facts changed. Reload the event and try again." });
      }
      const fixed: Omit<ServiceEventFacts, "custom"> = { ...submitted };
      const saved = event.facts;
      if (!activeBuiltIns.includes("visitors") && saved?.visitors !== undefined) fixed.visitors = saved.visitors;
      if (!activeBuiltIns.includes("firstTimeVisitors") && saved?.firstTimeVisitors !== undefined) fixed.firstTimeVisitors = saved.firstTimeVisitors;
      if (!activeBuiltIns.includes("collection") && saved?.collection !== undefined) fixed.collection = saved.collection;
      if (fixed.visitors !== undefined && fixed.firstTimeVisitors !== undefined && fixed.firstTimeVisitors > fixed.visitors) {
        await client.query("ROLLBACK");
        return reply.code(400).send({ error: "First-time visitors cannot exceed total visitors." });
      }
      const custom = { ...saved?.custom };
      if (Object.keys(changes).length) {
        const { rows } = await client.query<ServiceEventFactDefinition>(
          "SELECT " + definitionFields + " FROM service_event_fact_definitions WHERE department_id=$1 AND archived_at IS NULL AND id=ANY($2::uuid[]) FOR SHARE",
          [departmentId, Object.keys(changes)]);
        const activeDefinitions = new Map(rows.map((definition) => [definition.id, definition]));
        for (const [id, value] of Object.entries(changes)) {
          const definition = activeDefinitions.get(id);
          if (!definition || (value !== null && !(definition.kind === "number" ? numericValue.test(value) : definition.options.includes(value)))) {
            await client.query("ROLLBACK");
            return reply.code(400).send({ error: "A custom fact or its value is no longer valid for this location." });
          }
          if (value === null) delete custom[id];
          else custom[id] = value;
        }
      }
      const facts: ServiceEventFacts = Object.keys(custom).length ? { ...fixed, custom } : fixed;
      const { rows: [updated] } = await client.query<{ revision: string }>(
        `UPDATE service_events SET recorded_facts=$3::jsonb WHERE department_id=$1 AND id=$2 RETURNING ${factRevision} AS revision`,
        [departmentId, request.params.id, Object.keys(facts).length ? JSON.stringify(facts) : null]);
      await client.query("COMMIT");
      return factEntry({ ...event, revision: updated.revision }, facts);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally { client.release(); }
  });

  type Attendance = { adults: number; children: number };
  const countSchema = { type: "integer", minimum: 0, maximum: 100000 };
  const countsSchema = { type: "object", additionalProperties: false, required: ["adults", "children"],
    properties: { adults: countSchema, children: countSchema } };
  app.put<{ Params: { id: string }; Body: Attendance & { expected?: Attendance | null } }>("/api/events/:id/attendance", {
    schema: {
      params: { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } },
      body: { ...countsSchema, properties: { ...countsSchema.properties, expected: { ...countsSchema, nullable: true } } },
    },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const { adults, children, expected } = request.body;
    const editable = `id=$1 AND department_id=$2 AND cancelled_at IS NULL
      AND (source_system IS NULL OR source_system NOT IN ('churchtools','elvanto'))`;
    const target = [request.params.id, departmentId];
    const result = await pool!.query(
      `UPDATE service_events SET attendance_adults=$3, attendance_children=$4, attendance_recorded_at=now(), updated_at=now()
       WHERE ${editable} AND ($5::boolean OR (attendance_recorded_at IS NULL AND $6::int IS NULL)
         OR (attendance_recorded_at IS NOT NULL AND attendance_adults=$6 AND attendance_children=$7))
       RETURNING attendance_adults AS "attendanceAdults", attendance_children AS "attendanceChildren",
         attendance_recorded_at AS "attendanceRecordedAt"`,
      [...target, adults, children, expected === undefined, expected?.adults ?? null, expected?.children ?? null]);
    if (result.rowCount) return result.rows[0];
    const current = await pool!.query(
      `SELECT attendance_adults AS adults, attendance_children AS children, attendance_recorded_at AS recorded
       FROM service_events WHERE ${editable}`, target);
    if (!current.rowCount) return reply.code(404).send({ error: "This gathering is unavailable or read-only." });
    const row = current.rows[0];
    return reply.code(409).send({ error: "Attendance changed.", current: row.recorded ? { adults: row.adults, children: row.children } : null });
  });

  app.get<{ Querystring: { eventIds: string } }>("/api/events/recorded-facts-review", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["eventIds"], properties: {
      eventIds: { type: "string", maxLength: 3699, pattern: `^${calendarIdPattern}(?:,${calendarIdPattern}){0,99}$` },
    } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const result = await pool!.query(
      `SELECT id, recorded_facts->'visitors' AS visitors,
         CASE WHEN attendance_recorded_at IS NOT NULL THEN attendance_adults + attendance_children END AS attendance,
         CASE WHEN attendance_recorded_at IS NOT NULL THEN attendance_adults END AS adults,
         CASE WHEN attendance_recorded_at IS NOT NULL THEN attendance_children END AS children
       FROM service_events
       WHERE department_id=$1 AND cancelled_at IS NULL AND id=ANY($2::uuid[])
       ORDER BY event_date,id`, [departmentId, request.query.eventIds.split(",")]);
    return reply.header("Cache-Control", "no-store").send({ events: result.rows });
  });

  app.get<{ Querystring: { from: string; to: string; calendarId?: string; calendarIds?: string; eventIds?: string; includeEmpty?: boolean; includeAttendance?: boolean } }>("/api/events/recorded-facts-export", {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["from", "to"], properties: {
      from: { type: "string", format: "date" }, to: { type: "string", format: "date" },
      calendarId: { type: "string", format: "uuid" },
      calendarIds: { type: "string", maxLength: 739, pattern: `^${calendarIdPattern}(?:,${calendarIdPattern}){0,19}$` },
      eventIds: { type: "string", maxLength: 3699, pattern: `^${calendarIdPattern}(?:,${calendarIdPattern}){0,99}$` },
      includeEmpty: { type: "boolean" }, includeAttendance: { type: "boolean" },
    } } },
  }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const { from, to, calendarId, calendarIds, eventIds, includeEmpty = false, includeAttendance = false } = request.query;
    if (from > to) return reply.code(400).send({ error: "The end date must be on or after the start date." });
    if (calendarId && calendarIds) return reply.code(400).send({ error: "Use either calendarId or calendarIds." });
    const selectedCalendars = calendarIds ? [...new Set(calendarIds.toLowerCase().split(","))] : calendarId ? [calendarId] : [];
    const linkedEventIds = await calendarEventIds(departmentId, request.authenticatedUser?.id, selectedCalendars, from, to);
    if (linkedEventIds === undefined) return reply.code(404).send({ error: "Calendar filtering is unavailable." });
    const [events, definitions] = await Promise.all([
      pool!.query<{ id: string; date: string; title: string; facts: ServiceEventFacts; adults: number | null; children: number | null }>(
        `SELECT id,event_date::text AS date,title,COALESCE(recorded_facts,'{}'::jsonb) AS facts,
          CASE WHEN attendance_recorded_at IS NOT NULL THEN attendance_adults END AS adults,
          CASE WHEN attendance_recorded_at IS NOT NULL THEN attendance_children END AS children
          FROM service_events event
          WHERE department_id=$1 AND cancelled_at IS NULL AND event_date BETWEEN $2::date AND $3::date
            AND ($4::boolean OR (recorded_facts IS NOT NULL AND recorded_facts<>'{}'::jsonb))
            AND ($5::uuid[] IS NULL OR event.id=ANY($5))
            AND ($6::uuid[] IS NULL OR event.id=ANY($6))
          ORDER BY event_date,id LIMIT 10001`, [departmentId, from, to, includeEmpty, linkedEventIds, eventIds?.split(",") ?? null]),
      pool!.query<ServiceEventFactDefinition>(
        "SELECT " + definitionFields + " FROM service_event_fact_definitions WHERE department_id=$1 ORDER BY " + definitionOrder, [departmentId]),
    ]);
    if (events.rows.length > 10000) return reply.code(422).send({ error: "Choose a shorter date range to export up to 10,000 events." });
    if (eventIds) reply.header("X-Event-Selection", "marked");
    return reply.type("text/csv; charset=utf-8")
      .header("Content-Disposition", `attachment; filename="event-facts-${from}-to-${to}.csv"`)
      .send(csvDocument(
        ["Event ID", "Date", "Event", "Visitors", "First-time visitors", "Collection", "Currency",
          ...definitions.rows.map(field => field.unit ? field.label + " (" + field.unit + ")" : field.label),
          ...(includeAttendance ? ["Attendance adults", "Attendance children", "Attendance total"] : [])],
        events.rows.map(({ id, date, title, facts, adults, children }) => [id, date, title, facts.visitors, facts.firstTimeVisitors,
          facts.collection?.amount, facts.collection?.currency, ...definitions.rows.map(field => {
            const value = facts.custom?.[field.id];
            return field.kind === "number" && value && numericValue.test(value) ? Number(value) : value;
          }), ...(includeAttendance ? [adults, children, adults == null || children == null ? null : adults + children] : [])]),
      ));
  });

  app.get<{ Querystring: { period: string; calendarIds?: string } }>("/api/events/recorded-facts-summary", { schema: {
    querystring: { type: "object", required: ["period"], properties: {
      calendarIds: { type: "string", maxLength: 739, pattern: `^${calendarIdPattern}(?:,${calendarIdPattern}){0,19}$` },
      period: { type: "string", pattern: "^(?:19[1-9][0-9]|2[0-9]{3})-(?:0[1-9]|1[0-2])$" },
    } },
  } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const selectedCalendars = [...new Set(request.query.calendarIds?.toLowerCase().split(",") ?? [])];
    const [year, month] = request.query.period.split("-").map(Number);
    const from = new Date(Date.UTC(year - 1, month - 1, 1)).toISOString().slice(0, 10);
    const to = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    const linkedEventIds = await calendarEventIds(departmentId, request.authenticatedUser?.id, selectedCalendars, from, to);
    if (linkedEventIds === undefined) return reply.code(404).send({ error: "Calendar filtering is unavailable." });
    const { rows } = await pool!.query<ServiceEventFactsPeriod>(`WITH periods AS (
      SELECT $2::date start_date UNION ALL SELECT ($2::date - interval '1 year')::date
    ), facts AS (
      SELECT p.start_date, e.recorded_facts f, e.id event_id, e.attendance_recorded_at recorded,
        e.attendance_adults adults, e.attendance_children children
      FROM periods p LEFT JOIN service_events e
        ON e.department_id=$1 AND e.cancelled_at IS NULL
        AND ($3::uuid[] IS NULL OR e.id=ANY($3))
        AND e.event_date>=p.start_date AND e.event_date<p.start_date + interval '1 month'
    ), collections AS (
      SELECT start_date, f->'collection'->>'currency' currency,
        SUM((f->'collection'->>'amount')::numeric)::text amount
      FROM facts WHERE f ? 'collection' GROUP BY start_date, currency
    ), custom_values AS (
      SELECT f.start_date,d.id,d.kind,value
      FROM facts f CROSS JOIN LATERAL jsonb_each_text(f.f->'custom') AS entry(key,value)
      JOIN service_event_fact_definitions d ON d.department_id=$1 AND d.id::text=entry.key
    ), custom_select_counts AS (
      SELECT start_date,id,value,count(*)::text amount FROM custom_values WHERE kind='select'
      GROUP BY start_date,id,value
    ), custom_summaries AS (
      SELECT start_date,id,json_build_object('id',id,'total',SUM(value::numeric)::text) result
      FROM custom_values WHERE kind='number' GROUP BY start_date,id
      UNION ALL
      SELECT start_date,id,json_build_object('id',id,'counts',json_agg(json_build_object('value',value,'count',amount) ORDER BY value))
      FROM custom_select_counts GROUP BY start_date,id
    )
    SELECT to_char(start_date,'YYYY-MM') period, SUM((f->>'visitors')::bigint)::text visitors,
      SUM((f->>'firstTimeVisitors')::bigint)::text AS "firstTimeVisitors",
      json_build_object('events', COUNT(event_id), 'recorded', COUNT(recorded),
        'adults', (SUM(adults) FILTER (WHERE recorded IS NOT NULL))::text,
        'children', (SUM(children) FILTER (WHERE recorded IS NOT NULL))::text,
        'total', (SUM(adults::bigint + children) FILTER (WHERE recorded IS NOT NULL))::text) attendance,
      COALESCE((SELECT json_agg(json_build_object('amount',amount,'currency',currency) ORDER BY currency)
        FROM collections c WHERE c.start_date=facts.start_date), '[]'::json) collections,
      COALESCE((SELECT json_agg(result ORDER BY id) FROM custom_summaries c WHERE c.start_date=facts.start_date), '[]'::json) custom
    FROM facts GROUP BY start_date ORDER BY start_date DESC`, [departmentId, request.query.period + "-01", linkedEventIds]);
    return { periods: rows };
  });
}
