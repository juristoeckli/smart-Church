import type { ServicePosition } from "@smart-church/contracts";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { isSourceManagedServicePosition, type StoredServicePosition } from "./event-multi-event-staffing.js";
import { canViewStaffingPosition, staffingCategoryKey } from "./event-staffing-categories.js";
import { canSelfClaimStaffingRole } from "./event-staffing-role-group-requirement.js";
import { appendDutyRequestHistory } from "./event-staffing-request-history.js";
import { queueStaffingRoleWatchChanges } from "./event-staffing-role-watch-changes.js";
import { staffingAssignmentAvailability } from "./event-staffing-suggestions.js";

type ClaimPosition = StoredServicePosition & { churchToolsStaffingRef?: string; sourceAssignmentId?: string };
type ClaimEvent = {
  event_date: string; positions: ClaimPosition[] | null; source_system: string | null; cancelled_at: Date | null; upcoming: boolean;
};
type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
  validateQualifications: (client: PoolClient, departmentId: string, position: ServicePosition, eventDate: string) => Promise<string | null>;
};
const uuid = { type: "string", format: "uuid" } as const;
const uuidPattern = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export function upcomingDutyClaimSql(event: string, departmentId: string) {
  return `(CASE WHEN ${event}.is_all_day THEN ${event}.event_date::timestamp
      ELSE ${event}.event_date+${event}.start_time END) AT TIME ZONE
      COALESCE((SELECT zone.name FROM departments site JOIN pg_timezone_names zone ON zone.name=site.time_zone
        WHERE site.id=${departmentId}),'UTC') > clock_timestamp()`;
}

export function isClaimableDutyVacancy(position?: ClaimPosition): position is ClaimPosition & { staffingRoleId: string } {
  return Boolean(position?.staffingRoleId && uuidPattern.test(position.staffingRoleId) && position.name?.trim()
    && !position.contactId && !position.guestAssigneeName && !position.churchToolsStaffingRef && !position.sourceAssignmentId
    && !isSourceManagedServicePosition(position));
}

async function canSeeClaimCategories(client: PoolClient, departmentId: string, position: ClaimPosition, roleCategory: string) {
  const names = [...new Set([staffingCategoryKey(position.category), staffingCategoryKey(roleCategory)])];
  const { rows } = await client.query<{ key: string; memberVisible: boolean }>(`
    SELECT category_key AS key,member_visible AS "memberVisible" FROM service_staffing_categories
    WHERE department_id=$1 AND category_key=ANY($2::text[]) ORDER BY category_key FOR SHARE`, [departmentId, names]);
  const categories = new Map(rows.map(row => [row.key, row]));
  return canViewStaffingPosition(categories, position) && canViewStaffingPosition(categories, { category: roleCategory });
}

export function registerDutyClaimRoutes(app: FastifyInstance, deps: Dependencies) {
  app.post<{
    Params: { id: string; positionIndex: string };
    Body: { expectedPositionName: string; staffingRoleId: string };
  }>("/api/events/:id/positions/:positionIndex/claim", {
    schema: {
      params: { type: "object", additionalProperties: false, required: ["id", "positionIndex"],
        properties: { id: uuid, positionIndex: { type: "string", pattern: "^([0-9]|[1-3][0-9])$" } } },
      body: { type: "object", additionalProperties: false, required: ["expectedPositionName", "staffingRoleId"],
        properties: { expectedPositionName: { type: "string", minLength: 1, maxLength: 80 }, staffingRoleId: uuid } },
    },
  }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.pool || !deps.available()) return reply.code(503).send({ error: "The staffing roster is unavailable." });
    const user = request.authenticatedUser;
    if (!user || user.isServiceUser || request.headers.authorization) {
      return reply.code(403).send({ error: "A personal sign-in is required to claim a duty." });
    }
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const positionIndex = Number(request.params.positionIndex);
    const eventId = request.params.id;
    const stale = () => reply.code(409).send({ error: "This duty is no longer open for claim. Refresh the event and try again." });
    const unavailable = () => reply.code(404).send({ error: "This duty could not be found." });
    const client = await deps.pool.connect();
    let committed = false;
    try {
      await client.query("BEGIN");
      await client.query("SET LOCAL lock_timeout = '5s'");
      if (!await deps.lockDepartmentForWrite(client, departmentId)) {
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [event] } = await client.query<ClaimEvent>(`
        SELECT event.event_date::text,event.positions,event.source_system,event.cancelled_at,
          ${upcomingDutyClaimSql("event", "$1")} AS upcoming
        FROM service_events event WHERE event.department_id=$1 AND event.id=$2 FOR UPDATE OF event`, [departmentId, eventId]);
      if (!event) return unavailable();
      const positions = event.positions ?? [];
      const position = positions[positionIndex];
      if (!position?.staffingRoleId || !uuidPattern.test(position.staffingRoleId)) return stale();
      const { rows: [role] } = await client.query<{ id: string; category: string }>(`
        SELECT id,category FROM service_staffing_roles WHERE department_id=$1 AND id=$2 FOR SHARE`, [departmentId, position.staffingRoleId]);
      if (!role) return stale();
      const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
      // Lock membership before trusting the manager exemption used for category visibility.
      // Lock the contact exclusively so different events claimed by the same person recheck availability in turn.
      const { rows: [member] } = await client.query<{ contact_id: string; can_manage: boolean }>(`
        SELECT membership.contact_id,($3::boolean AND (membership.role='site_admin'
          OR 'events_manage'=ANY(membership.permissions))) AS can_manage
        FROM department_memberships membership
        JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id AND person.archived_at IS NULL
        JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
          AND NOT (account.must_change_password AND account.can_change_password)
        WHERE membership.department_id=$1 AND membership.user_id=$2
        FOR SHARE OF membership,account FOR NO KEY UPDATE OF person`, [departmentId, user.id, canManage]);
      if (!member) return reply.code(403).send({ error: "An active person record linked to your account is required to claim a duty." });
      if (!member.can_manage && !await canSeeClaimCategories(client, departmentId, position, role.category)) return unavailable();
      if (event.source_system || event.cancelled_at || !event.upcoming || !isClaimableDutyVacancy(position)
        || position.name !== request.body.expectedPositionName || role.id !== request.body.staffingRoleId.toLowerCase()) return stale();
      if (!await canSelfClaimStaffingRole(client, departmentId, role.id, member.contact_id, true)) {
        return reply.code(403).send({ error: "Your account is not eligible to claim this duty." });
      }
      if (positions.some(assignment => assignment.contactId?.toLowerCase() === member.contact_id)) {
        return reply.code(409).send({ error: "You are already assigned to this event." });
      }
      if (position.qualificationIds?.length) {
        await client.query(`SELECT qualification_id FROM contact_service_qualifications WHERE department_id=$1 AND contact_id=$2
          AND qualification_id=ANY($3::uuid[]) ORDER BY qualification_id FOR SHARE`, [departmentId, member.contact_id, position.qualificationIds]);
      }
      const nextPosition = { ...position, contactId: member.contact_id };
      const qualificationError = await deps.validateQualifications(client, departmentId, nextPosition, event.event_date);
      if (qualificationError) return reply.code(409).send({ error: qualificationError });
      const availability = await staffingAssignmentAvailability(client, departmentId, eventId, member.contact_id);
      if (!availability || availability.absent || availability.overlap) {
        return reply.code(409).send({ error: "You are unavailable at this event time." });
      }
      const changed = await client.query(`UPDATE service_events AS event
        SET positions=jsonb_set(positions,ARRAY[$3::text],$4::jsonb,false),updated_at=now()
        WHERE event.department_id=$1 AND event.id=$2 AND ${upcomingDutyClaimSql("event", "$1")}`,
      [departmentId, eventId, positionIndex, JSON.stringify(nextPosition)]);
      if (!changed.rowCount) return stale();
      // The locked roster was vacant. Replace any response left behind by an older roster writer.
      await client.query(`INSERT INTO event_position_responses
        (event_id,position_index,contact_id,status,responded_at,updated_at)
        VALUES($1,$2,$3,'accepted',now(),now()) ON CONFLICT (event_id,position_index) DO UPDATE
        SET contact_id=EXCLUDED.contact_id,status=EXCLUDED.status,responded_at=EXCLUDED.responded_at,
          updated_at=EXCLUDED.updated_at,last_confirmed_reminder_email_sent_at=NULL,last_unanswered_reminder_email_sent_at=NULL`,
      [eventId, positionIndex, member.contact_id]);
      await appendDutyRequestHistory(client, departmentId, eventId,
        [{ contactId: member.contact_id, positionIndex, positionName: position.name, status: "accepted" }], "volunteer");
      await queueStaffingRoleWatchChanges(client, departmentId, eventId, { positions: [position] }, {
        positions: [nextPosition], responses: new Map([[0, { contactId: member.contact_id, status: "accepted" }]]),
      });
      await client.query("COMMIT");
      committed = true;
      return reply.code(201).send({ status: "accepted" });
    } catch (error) {
      if (error && typeof error === "object" && "code" in error
        && ["40001", "40P01", "55P03"].includes(String(error.code))) return stale();
      throw error;
    } finally {
      if (!committed) await client.query("ROLLBACK").catch(() => {});
      client.release();
    }
  });
}
