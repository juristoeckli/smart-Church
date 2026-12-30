import { dutyFeedStatusSql, identifiableAssignmentSql, staffingPrivacyLabels } from "./modules/churchtools-sync/visible-staffing.js";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool } from "pg";

type Context = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
};

type UpcomingDutyEvent = {
  id: string;
  title: string;
  eventDate: string;
  isAllDay: boolean;
  startTime: string;
  endTime: string | null;
  location: string;
  positions: Array<{ name: string; responseStatus: "pending" | "accepted" | "assigned" }>;
};

const eventLimit = 6;

export function registerUpcomingDuties(app: FastifyInstance, context: Context) {
  app.get("/api/events/my-upcoming-duties", async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.available()) return reply.code(503).send({ error: "Upcoming volunteer duties are unavailable." });
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.headers.authorization) {
      return reply.code(403).send({ error: "A personal sign-in is required to view upcoming duties." });
    }
    const departmentId = await context.resolveScope(request, reply);
    if (!departmentId) return reply;

    const { rows } = await context.pool.query<UpcomingDutyEvent>(`
      WITH member AS (
        SELECT membership.contact_id, statement_timestamp() AT TIME ZONE COALESCE(zone.name,'UTC') AS local_now
        FROM department_memberships membership
        JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
        JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
          AND NOT (account.must_change_password AND account.can_change_password)
        JOIN departments department ON department.id=membership.department_id
        LEFT JOIN pg_timezone_names zone ON zone.name=department.time_zone
        WHERE membership.department_id=$1 AND membership.user_id=$2
      )
      SELECT event.id,event.title,event.event_date::text AS "eventDate",event.is_all_day AS "isAllDay",
        to_char(event.start_time,'HH24:MI') AS "startTime",to_char(event.end_time,'HH24:MI') AS "endTime",
        event.location,duties.positions
      FROM member CROSS JOIN service_events event
      JOIN LATERAL (
        SELECT jsonb_agg(jsonb_build_object('name',assigned.name,'responseStatus',assigned.status) ORDER BY assigned.ordinal) AS positions
        FROM (
          SELECT btrim(slot.item->>'name') AS name,slot.ordinal,
            ${dutyFeedStatusSql("slot.item")} AS status
          FROM jsonb_array_elements(CASE WHEN jsonb_typeof(event.positions)='array' THEN event.positions ELSE '[]'::jsonb END)
            WITH ORDINALITY slot(item,ordinal)
          LEFT JOIN event_position_responses response ON response.event_id=event.id AND response.position_index=slot.ordinal-1
            AND response.contact_id=member.contact_id
          WHERE lower(slot.item->>'contactId')=member.contact_id::text
            AND ${identifiableAssignmentSql("slot.item", "$4", "$5")}
        ) assigned
        WHERE assigned.name<>'' AND assigned.status IN ('pending','accepted','assigned')
      ) duties ON duties.positions IS NOT NULL
      WHERE event.department_id=$1 AND event.cancelled_at IS NULL
        AND event.event_date>=member.local_now::date-1
        AND CASE WHEN event.is_all_day THEN event.event_date>=member.local_now::date
          ELSE event.event_date + CASE WHEN event.end_time < event.start_time THEN 1 ELSE 0 END
            + COALESCE(event.end_time,event.start_time)>=member.local_now END
      ORDER BY event.event_date,event.is_all_day DESC,event.start_time,event.id
      LIMIT $3`, [departmentId, user.id, eventLimit + 1, ...staffingPrivacyLabels]);

    return {
      events: rows.slice(0, eventLimit).map(({ endTime, ...event }) => ({ ...event, ...(endTime ? { endTime } : {}) })),
      hasMore: rows.length > eventLimit,
    };
  });
}
