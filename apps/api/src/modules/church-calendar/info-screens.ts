import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canonicalTimeZone } from "../../calendar-time.js";
import { isResourceBookingManager } from "../../resource-booking-policy.js";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { calendarAppointmentAudienceSql, calendarOwningGroupVisibleSql, hasGroupVisibility } from "./appointment-audience.js";
import { calendarInfoScreenSettingsProperties, parseCalendarInfoScreenName, parseCalendarInfoScreenSettings, type CalendarInfoScreenSettings } from "./info-screen-settings.js";

type ScreenInput = CalendarInfoScreenSettings & { name: string };
type ScreenRow = { id: string; name: string; settings: unknown };
type Choice = { id: string; name: string };

const base = "/api/modules/church-calendar/info-screens";
const writeConfig = { realtimeBroadcast: false } as const;
const params = { type: "object", additionalProperties: false, required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const properties = { name: { type: "string", minLength: 1, maxLength: 120 }, ...calendarInfoScreenSettingsProperties } as const;
const body = { type: "object", additionalProperties: false, required: Object.keys(properties), properties } as const;

export async function loadCalendarInfoScreen(db: Pool, departmentId: string, id: string) {
  const { rows: [screen] } = await db.query<ScreenRow & { time_zone: string }>(
    `SELECT screen.id,screen.name,screen.settings,department.time_zone
       FROM church_calendar_info_screens screen JOIN departments department ON department.id=screen.department_id
      WHERE screen.department_id=$1 AND screen.id=$2`, [departmentId, id],
  );
  if (!screen) return null;
  const settings = parseCalendarInfoScreenSettings(screen.settings);
  return settings ? { id: screen.id, name: screen.name, settings, locationTimeZone: canonicalTimeZone(screen.time_zone) ?? "UTC" } : null;
}

async function visibleResources(db: Pick<PoolClient, "query">, request: FastifyRequest, departmentId: string) {
  const enabled = isServerModuleEnabled("resource-scheduler");
  if (!enabled) return [];
  const { rows } = await db.query<Choice>(
    `SELECT id,name FROM bookable_resources resource
      WHERE department_id=$1 AND active
        AND can_view_bookable_resource(resource.department_id,resource.visibility_group_id,$2,$3)
      ORDER BY name,id`,
    [departmentId, request.authenticatedUser!.id, isResourceBookingManager(request, enabled)],
  );
  return rows;
}

export function registerCalendarInfoScreens(app: FastifyInstance, context: ModuleServerContext) {
  async function scope(request: FastifyRequest, reply: FastifyReply) {
    if (!request.authenticatedUser) { void reply.code(401).send({ error: "Sign in to open Calendar info screens." }); return null; }
    if (!context.pool || !context.isDatabaseReady()) { void reply.code(503).send({ error: "Calendar storage is unavailable." }); return null; }
    reply.header("Cache-Control", "private, no-store");
    return context.resolveDepartmentId(request, reply);
  }

  app.get(base, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const viewerId = request.authenticatedUser!.id;
    const [owned, resources, calendars] = await Promise.all([
      context.pool!.query<ScreenRow>(
        "SELECT id,name,settings FROM church_calendar_info_screens WHERE department_id=$1 AND owner_user_id=$2 ORDER BY lower(name),id",
        [departmentId, viewerId],
      ),
      visibleResources(context.pool!, request, departmentId),
      context.pool!.query<{ id: string }>(`SELECT calendar.id FROM church_calendar_calendars calendar
        WHERE calendar.department_id=$1 AND ${calendarOwningGroupVisibleSql("$2")}`, [departmentId, viewerId]),
    ]);
    const visibleCalendars = new Set(calendars.rows.map(calendar => calendar.id));
    const screens = owned.rows.flatMap(({ id, name, settings }) => {
      const parsed = parseCalendarInfoScreenSettings(settings);
      return parsed ? [{ id, name, ...parsed, calendarIds: parsed.calendarIds.filter(calendarId => visibleCalendars.has(calendarId)) }] : [];
    });
    return { screens, resources };
  });

  app.get<{ Params: { id: string } }>(base + "/:id", { schema: { params } }, async (request, reply) => {
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const screen = await loadCalendarInfoScreen(context.pool!, departmentId, request.params.id);
    if (!screen) return reply.code(404).send({ error: "Calendar info screen not found." });
    return { id: screen.id, name: screen.name, days: screen.settings.days, zoom: screen.settings.zoom, locationTimeZone: screen.locationTimeZone };
  });

  async function write(request: FastifyRequest, reply: FastifyReply,
    mutate: (client: PoolClient, departmentId: string, ownerId: string) => Promise<unknown>) {
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await scope(request, reply);
    if (!departmentId) return reply;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only." });
      }
      const ownerId = request.authenticatedUser!.id;
      const membership = await client.query(
        "SELECT 1 FROM department_memberships WHERE department_id=$1 AND user_id=$2 FOR KEY SHARE", [departmentId, ownerId],
      );
      if (!membership.rowCount) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Location membership is required to manage Calendar info screens." });
      }
      const result = await mutate(client, departmentId, ownerId);
      await client.query(reply.statusCode >= 400 ? "ROLLBACK" : "COMMIT");
      return reply.send(result);
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async function save(input: ScreenInput, request: FastifyRequest, reply: FastifyReply, client: PoolClient, departmentId: string, ownerId: string, id?: string) {
    if (id) {
      const owned = await client.query(
        "SELECT 1 FROM church_calendar_info_screens WHERE department_id=$1 AND owner_user_id=$2 AND id=$3 FOR UPDATE", [departmentId, ownerId, id],
      );
      if (!owned.rowCount) { reply.code(404); return { error: "Calendar info screen not found." }; }
    }
    const { name: title, ...rawSettings } = input;
    const name = parseCalendarInfoScreenName(title);
    const settings = parseCalendarInfoScreenSettings(rawSettings);
    if (!name || !settings) {
      reply.code(400);
      return { error: "Enter a headline and choose valid Calendar info screen settings." };
    }
    const allowedCalendars = await client.query(
      `SELECT id FROM church_calendar_calendars calendar
        WHERE calendar.department_id=$1 AND calendar.archived_at IS NULL AND calendar.id=ANY($4::uuid[])
          AND ${calendarAppointmentAudienceSql("$1", "$2", "$3")}`,
      [departmentId, ownerId, hasGroupVisibility(request), settings.calendarIds],
    );
    if (allowedCalendars.rowCount !== settings.calendarIds.length) {
      reply.code(400);
      return { error: "Choose only calendars you can view in this location." };
    }
    if (settings.resourceIds.length) {
      const available = new Set((await visibleResources(client, request, departmentId)).map((resource) => resource.id));
      if (!settings.resourceIds.every((resource) => available.has(resource))) {
        reply.code(400);
        return { error: "Choose only resources you can view in this location." };
      }
    }
    const screenId = id ?? randomUUID();
    const values = [screenId, departmentId, ownerId, name, JSON.stringify(settings)];
    await client.query(id
      ? `UPDATE church_calendar_info_screens SET name=$4,settings=$5::jsonb,updated_at=now()
          WHERE id=$1 AND department_id=$2 AND owner_user_id=$3`
      : `INSERT INTO church_calendar_info_screens (id,department_id,owner_user_id,name,settings)
          VALUES($1,$2,$3,$4,$5::jsonb)`, values);
    reply.code(id ? 200 : 201);
    return { id: screenId, name, ...settings };
  }

  app.post<{ Body: ScreenInput }>(base, { config: writeConfig, schema: { body } }, (request, reply) =>
    write(request, reply, (client, departmentId, ownerId) => save(request.body, request, reply, client, departmentId, ownerId)));
  app.put<{ Params: { id: string }; Body: ScreenInput }>(base + "/:id", { config: writeConfig, schema: { params, body } }, (request, reply) =>
    write(request, reply, (client, departmentId, ownerId) => save(request.body, request, reply, client, departmentId, ownerId, request.params.id)));
  app.delete<{ Params: { id: string } }>(base + "/:id", { config: writeConfig, schema: { params } }, (request, reply) =>
    write(request, reply, async (client, departmentId, ownerId) => {
      const result = await client.query(
        "DELETE FROM church_calendar_info_screens WHERE department_id=$1 AND owner_user_id=$2 AND id=$3",
        [departmentId, ownerId, request.params.id],
      );
      if (!result.rowCount) { reply.code(404); return { error: "Calendar info screen not found." }; }
      reply.code(204);
      return undefined;
    }));
}
