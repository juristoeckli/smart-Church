import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { appointmentWallTime, canonicalTimeZone } from "../../calendar-time.js";
import { calendarBookingWindow, cleanLocalDateTime } from "../../calendar-occurrences.js";
import { recordResourceBookingDecision, recordResourceBookingReopened } from "../../resource-booking-notices.js";
import { isResourceBookingManager, lockResourceBookingKey } from "../../resource-booking-policy.js";
import { isServerModuleEnabled, type ModuleServerContext } from "../module-sdk.js";
import { loadCalendarOccurrence, type CalendarPermission } from "./booking-descriptions.js";

type OpenStatus = "requested" | "approved";
type Decision = "approved" | "declined" | "cancelled";
type Params = { id: string; originalStart: string; bookingId: string };
type Body = { expectedStatus: OpenStatus; status: Decision; previousStart: string; previousEnd: string;
  startsAt: string; endsAt: string; leadInMinutes: number; cleanupMinutes: number };

export function registerCalendarBookingDecisions(app: FastifyInstance, context: ModuleServerContext, canManageCalendar: CalendarPermission) {
  const instant = { type: "string", format: "date-time" };
  const minutes = { type: "integer", minimum: 0 };
  for (const action of ["time", "status"] as const) app.put<{ Params: Params; Body: Body }>(
    "/api/modules/church-calendar/appointments/:id/occurrences/:originalStart/resource-bookings/:bookingId/" + action, {
    schema: {
      params: {
        type: "object", additionalProperties: false, required: ["id", "originalStart", "bookingId"],
        properties: { id: { type: "string", format: "uuid" }, bookingId: { type: "string", format: "uuid" }, originalStart: { type: "string", maxLength: 25 } },
      },
      body: action === "time" ? {
        type: "object", additionalProperties: false,
        required: ["expectedStatus", "startsAt", "endsAt", "previousStart", "previousEnd", "leadInMinutes", "cleanupMinutes"],
        properties: { expectedStatus: { enum: ["requested", "approved"] }, startsAt: instant, endsAt: instant,
          previousStart: instant, previousEnd: instant, leadInMinutes: minutes, cleanupMinutes: minutes },
      } : {
        type: "object", additionalProperties: false, required: ["status", "expectedStatus"],
        properties: { status: { enum: ["approved", "declined", "cancelled"] }, expectedStatus: { enum: ["requested", "approved"] } },
      },
    },
  }, async (request, reply) => {
    if (!context.pool || !context.isDatabaseReady()) return reply.code(503).send({ error: "Calendar storage is unavailable." });
    if (!context.validateMutation(request, reply)) return reply;
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return reply;
    if (!isServerModuleEnabled("resource-scheduler") || !isResourceBookingManager(request)) {
      return reply.code(403).send({ error: "Resource management access is required to change reservation status." });
    }
    const { id, bookingId } = request.params;
    const original = cleanLocalDateTime(request.params.originalStart);
    if (!original) return reply.code(400).send({ error: "Choose a valid saved Calendar occurrence." });
    const { status, expectedStatus } = request.body;
    if (action === "status" && status !== "cancelled" && expectedStatus !== "requested") {
      return reply.code(400).send({ error: "Only a pending resource request can be approved or declined." });
    }
    reply.header("Cache-Control", "private, no-store");
    const client = await context.pool.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only on this installation." });
      }
      const appointment = await loadCalendarOccurrence(client, departmentId, id, original, request.authenticatedUser!.id, true);
      if (!appointment || !canManageCalendar(request, appointment.scope, appointment.owner_user_id)) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "The linked reservation is not available for this occurrence." });
      }
      let seriesId: string | undefined;
      let seriesZone: string | undefined;
      if (action === "time") {
        const link = await client.query<{series_id: string}>(
          "SELECT series_id FROM resource_booking_series_occurrences WHERE resource_booking_id=$1 AND department_id=$2", [bookingId, departmentId]);
        seriesId = link.rows[0]?.series_id;
        if (seriesId) {
          await client.query("SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))", [departmentId, seriesId]);
          const series = await client.query<{time_zone: string; full_day: boolean}>(
            `SELECT time_zone,all_day_date IS NOT NULL AS full_day FROM resource_booking_series
              WHERE id=$1 AND department_id=$2 AND recurrence->>'frequency'='once'
                AND NOT EXISTS (SELECT 1 FROM resource_booking_series_occurrences WHERE series_id=$1 AND resource_booking_id<>$3)
              FOR UPDATE`, [seriesId, departmentId, bookingId]);
          if (!series.rowCount) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "A shared series must be reviewed in Resources." });
          }
          if (series.rows[0].full_day) {
            const zone = canonicalTimeZone(series.rows[0].time_zone);
            if (!zone) {
              await client.query("ROLLBACK");
              return reply.code(409).send({ error: "Review the full-day booking time zone in Resources before rescheduling." });
            }
            seriesZone = zone;
          }
        }
      }
      // Serialize decisions and other edits before checking exact linkage.
      const { rows: [locked] } = await client.query<{ resource_id: string }>(
        "SELECT resource_id FROM resource_bookings WHERE id=$1 AND department_id=$2 FOR UPDATE", [bookingId, departmentId],
      );
      if (locked) await lockResourceBookingKey(client, departmentId, locked.resource_id);
      const { rows: [booking] } = await client.query<{
        status: string; starts_at: Date; ends_at: Date; active: boolean; in_future: boolean; requires_approval: boolean; quantity: number;
      }>(
        `SELECT booking.status,booking.starts_at,booking.ends_at,resource.active,resource.requires_approval,booking.quantity,booking.ends_at>now() AS in_future
           FROM resource_bookings booking
           JOIN church_calendar_resource_links link ON link.resource_booking_id=booking.id
           JOIN bookable_resources resource ON resource.id=booking.resource_id AND resource.department_id=booking.department_id
          WHERE booking.id=$1 AND booking.department_id=$2 AND link.appointment_id=$3 AND link.occurrence_start=$4::timestamp
            AND NOT booking.is_intake_request AND booking.source_system IS NULL
            AND NOT EXISTS (SELECT 1 FROM church_calendar_resource_links other WHERE other.resource_booking_id=booking.id
              AND (other.appointment_id<>link.appointment_id OR other.occurrence_start IS DISTINCT FROM link.occurrence_start))
          FOR SHARE OF resource`, [bookingId, departmentId, id, original],
      );
      if (!booking) {
        await client.query("ROLLBACK");
        return reply.code(404).send({ error: "The linked reservation is not available for this occurrence." });
      }
      if (booking.status !== expectedStatus || !booking.in_future) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The reservation status changed or its booking window ended. Refresh Calendar." });
      }
      if (action === "time") {
        const input = request.body;
        const window = appointment.window;
        if (!window || !booking.active || Date.parse(input.startsAt) !== Date.parse(window.startsAtUtc)
          || Date.parse(input.endsAt) !== Date.parse(window.endsAtUtc)
          || Date.parse(input.previousStart) !== +booking.starts_at || Date.parse(input.previousEnd) !== +booking.ends_at
          || (+booking.starts_at === Date.parse(input.startsAt) && +booking.ends_at === Date.parse(input.endsAt))) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "The appointment or booking changed. Refresh the calendar and review both times." });
        }
        const needsApproval = expectedStatus === "approved" && booking.requires_approval;
        const nextStatus = needsApproval ? "requested" : expectedStatus;
        const fullDay = seriesZone ? appointmentWallTime(Date.parse(window.startsAtUtc), seriesZone).slice(0,10) : null;
        if (seriesZone && fullDay) {
          const bounds = calendarBookingWindow(fullDay + "T00:00:00", fullDay + "T00:00:00", true, seriesZone);
          if (!bounds || bounds.startsAtUtc !== window.startsAtUtc || bounds.endsAtUtc !== window.endsAtUtc) {
            await client.query("ROLLBACK");
            return reply.code(409).send({ error: "A full-day booking needs a matching full-day appointment." });
          }
        }
        const changed = await client.query(
          `UPDATE resource_bookings SET starts_at=$3,ends_at=$4,status=$7,updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
            WHERE id=$1 AND department_id=$2 AND starts_at>now() AND $3::timestamptz>now()
              AND $3::timestamptz<=now()+interval '366 days' AND lead_in_minutes=$5 AND cleanup_minutes=$6
              AND (SELECT series_id FROM resource_booking_series_occurrences WHERE resource_booking_id=$1) IS NOT DISTINCT FROM $8::uuid`,
          [bookingId, departmentId, window.startsAtUtc, window.endsAtUtc, input.leadInMinutes, input.cleanupMinutes, nextStatus, seriesId ?? null]);
        if (!changed.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(409).send({ error: "Review the booking buffers, series membership and future dates before rescheduling." });
        }
        if (seriesId) {
          await client.query("UPDATE resource_booking_series SET starts_at=$3,ends_at=$4,all_day_date=$5 WHERE id=$1 AND department_id=$2",
            [seriesId, departmentId, window.startsAtUtc, window.endsAtUtc, fullDay]);
          await client.query("UPDATE resource_booking_series_occurrences SET occurrence_starts_at=$3 WHERE resource_booking_id=$1 AND department_id=$2",
            [bookingId, departmentId, window.startsAtUtc]);
          await client.query("DELETE FROM resource_booking_series_occurrence_overrides WHERE resource_booking_id=$1 AND series_id=$2", [bookingId, seriesId]);
        }
        if (needsApproval) await recordResourceBookingReopened(client, departmentId, bookingId, request.authenticatedUser!.id);
        await client.query(
          `INSERT INTO resource_scheduler_audit(id,department_id,actor_user_id,action,booking_id,details,series_id)
           VALUES($1,$2,$3,'booking_rescheduled',$4,$5::jsonb,$6)`,
          [randomUUID(), departmentId, request.authenticatedUser!.id, bookingId, JSON.stringify({
            scope: "calendar-occurrence", previous: { startsAt: booking.starts_at, endsAt: booking.ends_at, quantity: booking.quantity, status: expectedStatus },
            next: { startsAt: window.startsAtUtc, endsAt: window.endsAtUtc, quantity: booking.quantity, status: nextStatus },
          }), seriesId ?? null]);
        await client.query("COMMIT");
        context.realtime.publish("module:resource-scheduler:changed", departmentId, {});
        context.realtime.publish("module:church-calendar:changed", departmentId, { action: "resource-booking-rescheduled" });
        return { status: nextStatus };
      }
      if (status === "approved" && (!booking.active || !appointment.window
        || booking.starts_at.getTime() !== Date.parse(appointment.window.startsAtUtc)
        || booking.ends_at.getTime() !== Date.parse(appointment.window.endsAtUtc))) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "The reservation time no longer matches this occurrence or the resource is inactive. Review the booking before approving." });
      }
      await client.query(
        `UPDATE resource_bookings SET status=$3,updated_at=GREATEST(clock_timestamp(),updated_at+interval '1 microsecond')
          WHERE id=$1 AND department_id=$2`, [bookingId, departmentId, status],
      );
      const actor = request.authenticatedUser!.id;
      await client.query(
        `INSERT INTO resource_scheduler_audit(id,department_id,actor_user_id,action,booking_id,details)
         VALUES($1,$2,$3,$4,$5,jsonb_build_object('status',$6::text,'previousStatus',$7::text,'scope','calendar-occurrence'))`,
        [randomUUID(), departmentId, actor, "booking_" + status, bookingId, status, expectedStatus],
      );
      await recordResourceBookingDecision(client, departmentId, bookingId, actor, status);
      await client.query("COMMIT");
      context.realtime.publish("module:resource-scheduler:changed", departmentId, {});
      context.realtime.publish("module:church-calendar:changed", departmentId, { action: "resource-booking-status-updated" });
      return { status };
    } catch (error) {
      await client.query("ROLLBACK");
      if (error && typeof error === "object" && "code" in error && error.code === "23P01") {
        return reply.code(409).send({ error: "This change conflicts with another booking or exceeds the configured quantity." });
      }
      throw error;
    } finally { client.release(); }
  });
}
