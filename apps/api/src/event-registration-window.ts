import { createHash } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { appointmentWallTime, canonicalTimeZone, resolveAppointmentWallTime } from "./calendar-time.js";
import { countRegisteredEventAttendees, eventWaitlistModes, promoteAutomaticEventWaitlist, type EventWaitlistMode } from "./event-registration-waitlist.js";

const zone = "COALESCE(zone.name,'UTC')";
export const registrationTimeZoneSql = zone;
export const registrationTimeZoneJoinSql = "JOIN departments department ON department.id=event.department_id LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone";
export const registrationStateSql = `CASE
  WHEN event.event_date < (statement_timestamp() AT TIME ZONE ${zone})::date
    OR event.registration_closes_at <= statement_timestamp() THEN 'closed'
  WHEN event.registration_opens_at > statement_timestamp() THEN 'scheduled'
  ELSE 'open' END`;

export type RegistrationState = "scheduled" | "open" | "closed";
export type PublicRegistrationWindow = {
  registration_state: RegistrationState;
  registration_waitlist_mode: EventWaitlistMode;
  registration_capacity: number | null;
  registered_count: number;
  registration_opens_at: Date | null;
  registration_closes_at: Date | null;
  registration_time_zone: string;
};

export function publicRegistrationWindow(row: PublicRegistrationWindow) {
  return {
    registrationState: row.registration_state === "open" && row.registration_waitlist_mode === "disabled"
      && row.registration_capacity !== null && row.registered_count >= row.registration_capacity ? "full" as const : row.registration_state,
    waitlistMode: row.registration_waitlist_mode,
    registrationTimeZone: row.registration_time_zone,
    ...(row.registration_opens_at ? { registrationOpensAt: row.registration_opens_at.toISOString() } : {}),
    ...(row.registration_closes_at ? { registrationClosesAt: row.registration_closes_at.toISOString() } : {}),
  };
}

// Use a fresh statement after the signup transaction has acquired the event row lock.
export async function readPublicRegistrationWindow(db: Pick<PoolClient, "query">, eventId: string) {
  const { rows: [window] } = await db.query<PublicRegistrationWindow>(
    `SELECT ${registrationStateSql} AS registration_state,
            event.registration_opens_at,event.registration_closes_at,${zone} AS registration_time_zone,
            event.registration_waitlist_mode,event.registration_capacity,
            CASE WHEN event.registration_waitlist_mode='disabled' AND event.registration_capacity IS NOT NULL
              THEN (SELECT count(*)::int FROM event_registrations WHERE event_id=event.id AND status='registered')
              ELSE 0 END AS registered_count
       FROM service_events event ${registrationTimeZoneJoinSql}
      WHERE event.id=$1`, [eventId],
  );
  return window;
}

type BoundsRow = { opens_at: Date | null; closes_at: Date | null; time_zone: string; waitlist_mode: EventWaitlistMode };
type Params = { id: string };
type WindowInput = { opensAt: string | null; closesAt: string | null; expectedVersion: string; waitlistMode?: EventWaitlistMode };
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

const params = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const nullableWallTime = { anyOf: [{ type: "null" }, { type: "string", pattern: "^(?!0000)[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$" }] } as const;
const windowBody = { type: "object", additionalProperties: false, required: ["opensAt", "closesAt", "expectedVersion"], properties: {
  opensAt: nullableWallTime, closesAt: nullableWallTime, expectedVersion: { type: "string", pattern: "^[0-9a-f]{64}$" },
  waitlistMode: { type: "string", enum: eventWaitlistModes },
} } as const;

async function readWindow(db: Pick<Pool, "query">, departmentId: string, eventId: string, lock = false) {
  const { rows: [window] } = await db.query<BoundsRow>(
    `SELECT event.registration_opens_at AS opens_at,event.registration_closes_at AS closes_at,${zone} AS time_zone,
            event.registration_waitlist_mode AS waitlist_mode
       FROM service_events event ${registrationTimeZoneJoinSql}
      WHERE event.department_id=$1 AND event.id=$2 AND event.source_system IS NULL AND event.cancelled_at IS NULL
      ${lock ? "FOR UPDATE OF event" : ""}`, [departmentId, eventId],
  );
  return window;
}

function windowResult(row: BoundsRow, departmentId: string, eventId: string) {
  const timeZone = canonicalTimeZone(row.time_zone) ?? "UTC";
  return {
    opensAt: row.opens_at ? appointmentWallTime(row.opens_at.getTime(), timeZone).slice(0, 16) : null,
    closesAt: row.closes_at ? appointmentWallTime(row.closes_at.getTime(), timeZone).slice(0, 16) : null,
    timeZone,
    waitlistMode: row.waitlist_mode,
    version: createHash("sha256").update(JSON.stringify([departmentId, eventId, row.opens_at, row.closes_at, row.time_zone, row.waitlist_mode])).digest("hex"),
  };
}

function resolveBound(value: string | null, timeZone: string) {
  if (value === null) return null;
  const resolved = resolveAppointmentWallTime(value + ":00", timeZone);
  if (!resolved || resolved.shifted) return undefined;
  const date = new Date(resolved.instant);
  return date.getUTCFullYear() < 1 || date.getUTCFullYear() > 9999 ? undefined : date;
}

export function registerEventRegistrationWindowRoutes(app: FastifyInstance, {
  pool, available, resolveScope, validateMutation, lockDepartmentForWrite,
}: Dependencies) {
  const path = "/api/events/:id/registration-window";

  app.get<{ Params: Params }>(path, { schema: { params } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId) return reply;
    const window = await readWindow(pool, departmentId, request.params.id);
    if (!window) return reply.code(404).send({ error: "Event not found." });
    return windowResult(window, departmentId, request.params.id);
  });

  app.put<{ Params: Params; Body: WindowInput }>(path, { schema: { params, body: windowBody } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
    const departmentId = await resolveScope(request, reply);
    if (!departmentId || !validateMutation(request, reply)) return reply;
    const eventId = request.params.id;
    const client = await pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      const window = await readWindow(client, departmentId, eventId, true);
      if (!window) return reply.code(404).send({ error: "Event not found." });
      if (!await lockDepartmentForWrite(client, departmentId)) return reply.code(423).send({ error: "This location is read-only." });
      const current = windowResult(window, departmentId, eventId);
      if (request.body.expectedVersion !== current.version) {
        return reply.code(409).send({ error: "The registration window changed. Reload it before saving." });
      }
      // Keep exact saved instants when a displayed value is unchanged, including a repeated local time.
      const opensAt = request.body.opensAt === current.opensAt ? window.opens_at : resolveBound(request.body.opensAt, current.timeZone);
      const closesAt = request.body.closesAt === current.closesAt ? window.closes_at : resolveBound(request.body.closesAt, current.timeZone);
      if (opensAt === undefined || closesAt === undefined) {
        return reply.code(400).send({ error: "Enter valid dates and times in the event location's time zone." });
      }
      if (opensAt && closesAt && opensAt >= closesAt) {
        return reply.code(400).send({ error: "Registration must close after it opens." });
      }
      const waitlistMode = request.body.waitlistMode ?? window.waitlist_mode;
      if (opensAt !== window.opens_at || closesAt !== window.closes_at || waitlistMode !== window.waitlist_mode) {
        await client.query(
          `UPDATE service_events SET registration_opens_at=$3,registration_closes_at=$4,registration_waitlist_mode=$5
            WHERE department_id=$1 AND id=$2`,
          [departmentId, eventId, opensAt, closesAt, waitlistMode],
        );
        if (waitlistMode === "automatic" && window.waitlist_mode !== "automatic") {
          await promoteAutomaticEventWaitlist(client, eventId);
        }
      }
      const registeredCount = await countRegisteredEventAttendees(client, eventId);
      await client.query("COMMIT");
      committed = true;
      return {
        ...windowResult({ ...window, opens_at: opensAt, closes_at: closesAt, waitlist_mode: waitlistMode }, departmentId, eventId),
        registeredCount,
      };
    } finally {
      try {
        if (!committed) await client.query("ROLLBACK");
      } finally {
        client.release();
      }
    }
  });
}
