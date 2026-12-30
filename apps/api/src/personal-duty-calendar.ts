import { dutyFeedStatusSql, identifiableAssignmentSql, staffingPrivacyLabels } from "./modules/churchtools-sync/visible-staffing.js";
import { eventStaffMailOrigin } from "./modules/notifications/event-staff-mail.js";
import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { foldIcsLine, hashFeedToken, icsEscape } from "./calendar-feed-format.js";

export const personalDutyFeedPath = "/api/public/events/my-duty-calendar.ics";
const subscriptionPath = "/api/events/my-duty-calendar/subscription";
type Context = {
  webOrigin?: string;
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};

const activeContact = `
  SELECT membership.department_id,membership.user_id,membership.contact_id
  FROM department_memberships membership
  JOIN contacts person ON person.department_id=membership.department_id AND person.id=membership.contact_id AND person.archived_at IS NULL
  JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.must_change_password AND NOT account.is_service_user AND NOT account.support_managed`;

export const activeDutyCalendarSubscriptionsSnapshotQuery = `
  SELECT subscription.department_id,subscription.user_id,subscription.contact_id,subscription.token_hash
  FROM personal_duty_calendar_subscriptions subscription
  JOIN (${activeContact}) eligible USING (department_id,user_id,contact_id)
  WHERE subscription.department_id=$1 ORDER BY subscription.user_id`;

type DutyEvent = {
  id: string | null;
  department_id: string;
  title: string;
  location: string;
  room: string | null;
  all_day: boolean;
  starts: string;
  ends: string | null;
  roles: { name: string; status: string; local: boolean }[];
};

export function registerPersonalDutyCalendar(app: FastifyInstance, context: Context) {
  async function location(request: FastifyRequest, reply: FastifyReply) {
    reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer");
    if (!context.pool || !context.available()) {
      reply.code(503).send({ error: "Duty calendar subscriptions are unavailable." });
      return null;
    }
    return context.resolveScope(request, reply);
  }

  app.get(subscriptionPath, async (request, reply) => {
    const departmentId = await location(request, reply);
    if (!departmentId) return reply;
    const { rows: [flags] } = await context.pool!.query<{ active: boolean; canSubscribe: boolean }>(
      `WITH eligible AS (${activeContact} WHERE membership.department_id=$1 AND membership.user_id=$2)
       SELECT EXISTS(SELECT 1 FROM eligible) AS "canSubscribe",
         EXISTS(SELECT 1 FROM eligible JOIN personal_duty_calendar_subscriptions subscription
           USING (department_id,user_id,contact_id)) AS active`,
      [departmentId, request.authenticatedUser!.id],
    );
    return flags;
  });

  async function changeSubscription(request: FastifyRequest, reply: FastifyReply, enable: boolean) {
    const departmentId = await location(request, reply);
    if (!departmentId || !context.validateMutation(request, reply)) return reply;
    const userId = request.authenticatedUser!.id;
    const token = enable ? randomBytes(32).toString("base64url") : null;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(409).send({ error: "This location is read-only on this installation." });
      }
      if (token) {
        const result = await client.query(
          `INSERT INTO personal_duty_calendar_subscriptions(department_id,user_id,contact_id,token_hash)
           SELECT membership.department_id,membership.user_id,membership.contact_id,$3
           FROM (${activeContact} WHERE membership.department_id=$1 AND membership.user_id=$2 FOR SHARE OF membership,person,account) membership
           ON CONFLICT (department_id,user_id) DO UPDATE SET contact_id=EXCLUDED.contact_id,token_hash=EXCLUDED.token_hash`,
          [departmentId, userId, hashFeedToken(token)],
        );
        if (!result.rowCount) {
          await client.query("ROLLBACK");
          return reply.code(404).send({ error: "Link your account to an active People record before creating a duty calendar link." });
        }
      } else {
        await client.query("DELETE FROM personal_duty_calendar_subscriptions WHERE department_id=$1 AND user_id=$2", [departmentId, userId]);
      }
      await client.query("COMMIT");
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    return token ? reply.code(201).send({ url: `${personalDutyFeedPath}?key=${token}` }) : { revoked: true };
  }

  app.post(subscriptionPath, (request, reply) => changeSubscription(request, reply, true));
  app.delete(subscriptionPath, (request, reply) => changeSubscription(request, reply, false));

  app.get<{ Querystring: { key: string } }>(personalDutyFeedPath, {
    schema: { querystring: { type: "object", additionalProperties: false, required: ["key"],
      properties: { key: { type: "string", pattern: "^[A-Za-z0-9_-]{43}$" } } } },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store").header("Referrer-Policy", "no-referrer").header("X-Robots-Tag", "noindex, nofollow");
    if (!context.pool || !context.available()) return reply.code(503).send({ error: "Duty calendar subscriptions are unavailable." });
    const { rows } = await context.pool.query<DutyEvent>(
      `WITH eligible AS (${activeContact})
       SELECT subscription.department_id,duty.* FROM personal_duty_calendar_subscriptions subscription
       JOIN eligible USING (department_id,user_id,contact_id)
       JOIN departments department ON department.id=subscription.department_id
       LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
       CROSS JOIN LATERAL (SELECT COALESCE(zone.name,'UTC') AS name) tz
       LEFT JOIN LATERAL (
         SELECT event.id,event.title,event.location,event.room,event.is_all_day AS all_day,roles.entries AS roles,
           CASE WHEN event.is_all_day THEN to_char(event.event_date,'YYYYMMDD')
             ELSE to_char((event.event_date+event.start_time) AT TIME ZONE tz.name AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS"Z"') END AS starts,
           CASE WHEN event.is_all_day THEN to_char(event.event_date+1,'YYYYMMDD')
             ELSE to_char((event.event_date + CASE WHEN event.end_time < event.start_time THEN 1 ELSE 0 END + event.end_time) AT TIME ZONE tz.name AT TIME ZONE 'UTC','YYYYMMDD"T"HH24MISS"Z"') END AS ends
         FROM service_events event
         JOIN LATERAL (
           SELECT jsonb_agg(jsonb_build_object('name',assignment.name,'status',assignment.status,'local',assignment.local_duty) ORDER BY assignment.ordinal) AS entries
           FROM (
             SELECT position.item->>'name' AS name, position.ordinal,
               event.source_system IS NULL AND COALESCE(position.item->>'churchToolsManaged','false')='false' AS local_duty,
               ${dutyFeedStatusSql("position.item")} AS status
             FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
               WITH ORDINALITY position(item,ordinal)
             LEFT JOIN event_position_responses response ON response.event_id=event.id
               AND response.position_index=position.ordinal-1 AND response.contact_id=subscription.contact_id
             WHERE lower(position.item->>'contactId')=subscription.contact_id::text
               AND NULLIF(trim(position.item->>'name'),'') IS NOT NULL
               AND ${identifiableAssignmentSql("position.item", "$2", "$3")}
           ) assignment WHERE assignment.status IN ('pending','accepted','assigned')
         ) roles ON roles.entries IS NOT NULL
         WHERE event.department_id=subscription.department_id AND event.cancelled_at IS NULL
           AND event.event_date BETWEEN (now() AT TIME ZONE tz.name)::date-1 AND (now() AT TIME ZONE tz.name)::date+366
           AND (event.event_date >= (now() AT TIME ZONE tz.name)::date OR
             (NOT event.is_all_day AND event.end_time < event.start_time
              AND (event.event_date + 1 + event.end_time) AT TIME ZONE tz.name > now()))
         ORDER BY event.event_date,event.start_time,event.id
         LIMIT 2000
       ) duty ON true
       WHERE subscription.token_hash=$1
       ORDER BY duty.starts,duty.id`,
      [hashFeedToken(request.query.key), ...staffingPrivacyLabels],
    );
    if (!rows.length) return reply.code(404).send({ error: "Duty calendar feed not found." });

    const origin = eventStaffMailOrigin(context.webOrigin ?? process.env.SMART_CHURCH_WEB_ORIGIN);
    const lines = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Smart-Church//My Duties//EN", "CALSCALE:GREGORIAN", "X-WR-CALNAME:My volunteer duties"];
    const stamp = new Date().toISOString().slice(0, 19).replace(/[-:]/g, "") + "Z";
    for (const event of rows) {
      if (!event.id) continue;
      const dateType = event.all_day ? ";VALUE=DATE" : "";
      const place = event.room ? `${event.location} · ${event.room}` : event.location;
      const roleDetails = event.roles.map(({ name, status }) => `${name} — ${status === "accepted" ? "Confirmed" : status === "assigned" ? "Assigned" : "Awaiting response"}`).join("\n");
      lines.push("BEGIN:VEVENT", `UID:duty-${event.id}@smart-church`, `DTSTAMP:${stamp}`,
        `DTSTART${dateType}:${event.starts}`);
      if (event.ends) lines.push(`DTEND${dateType}:${event.ends}`);
      if (origin) {
        const pending = event.roles.some(role => role.local && role.status === "pending");
        lines.push("URL:" + origin + "/#services-events/" + event.department_id + "/" + event.id + (pending ? "/duties" : ""));
      }
      lines.push(`SUMMARY:${icsEscape(event.title)}`, `LOCATION:${icsEscape(place)}`,
        `DESCRIPTION:${icsEscape(roleDetails)}`, `STATUS:${event.roles.some(({ status }) => status === "accepted") ? "CONFIRMED" : "TENTATIVE"}`, "END:VEVENT");
    }
    lines.push("END:VCALENDAR");
    return reply.type("text/calendar; charset=utf-8").header("Content-Disposition", 'inline; filename="my-volunteer-duties.ics"')
      .send(lines.map(foldIcsLine).join("\r\n") + "\r\n");
  });
}
