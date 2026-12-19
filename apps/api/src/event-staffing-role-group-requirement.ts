import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { StoredServicePosition } from "./event-multi-event-staffing.js";

type Position = Pick<StoredServicePosition, "staffingRoleId" | "contactId" | "name"> & { guestAssigneeName?: string | null };
type Query = Pick<PoolClient, "query">;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const groupMembershipJoins = `FROM service_staffing_role_candidate_groups link
  JOIN church_groups candidate_group ON candidate_group.id=link.group_id AND candidate_group.department_id=link.department_id
    AND COALESCE(to_jsonb(candidate_group)->>'status','active')='active'
  JOIN group_members membership ON membership.group_id=link.group_id AND membership.status='active'`;

const selfClaimMemberships = `${groupMembershipJoins}
  JOIN service_staffing_roles role ON role.department_id=link.department_id AND role.id=link.staffing_role_id
    AND role.archived_at IS NULL AND role.allow_self_claim
  JOIN contacts person ON person.department_id=link.department_id AND person.id=membership.contact_id AND person.archived_at IS NULL
  WHERE link.department_id=$1 AND membership.contact_id=$2 AND link.self_claim_allowed`;

export async function readSelfClaimStaffingRoles(db: Query, departmentId: string, contactId: string): Promise<Map<string, string>> {
  const { rows } = await db.query<{ id: string; category: string }>(
    `SELECT DISTINCT role.id,role.category ${selfClaimMemberships}`, [departmentId, contactId],
  );
  return new Map(rows.map(role => [role.id, role.category]));
}

export async function canSelfClaimStaffingRole(db: Query, departmentId: string, staffingRoleId: string, contactId: string, lock = false) {
  if (lock) {
    const role = await db.query(`SELECT id FROM service_staffing_roles WHERE department_id=$1 AND id=$2
      AND archived_at IS NULL AND allow_self_claim FOR SHARE`, [departmentId, staffingRoleId]);
    if (!role.rowCount) return false;
  }
  const eligible = await db.query(`SELECT 1 ${selfClaimMemberships}
    AND link.staffing_role_id=$3 ORDER BY candidate_group.id LIMIT 1
    ${lock ? "FOR SHARE OF candidate_group,link,membership,person" : ""}`, [departmentId, contactId, staffingRoleId]);
  return Boolean(eligible.rowCount);
}

export function staffingGroupMembershipSql(department: string, role: string, contact: string, viewer?: string) {
  const visibility = viewer ? ` AND smart_church_group_visible(link.group_id,link.department_id,${viewer})` : "";
  return `EXISTS (SELECT 1 ${groupMembershipJoins}
    WHERE link.department_id=${department} AND link.staffing_role_id=${role} AND membership.contact_id=${contact}${visibility})`;
}

function assignmentKey(position: Position) {
  return JSON.stringify([position.staffingRoleId?.toLowerCase(), position.contactId?.toLowerCase() ?? null, position.guestAssigneeName?.trim() ?? null]);
}

export function newCatalogStaffingAssignments(previous: readonly Position[], proposed: readonly Position[]) {
  const retained = new Map<string, number>();
  for (const position of previous) {
    if (!position.staffingRoleId || (!position.contactId && !position.guestAssigneeName)) continue;
    const key = assignmentKey(position);
    retained.set(key, (retained.get(key) ?? 0) + 1);
  }
  return proposed.filter(position => {
    if (!position.staffingRoleId || (!position.contactId && !position.guestAssigneeName)) return false;
    const key = assignmentKey(position);
    const available = retained.get(key) ?? 0;
    if (!available) return true;
    retained.set(key, available - 1);
    return false;
  });
}

export async function validateStaffingGroupAssignments(db: Query, departmentId: string, proposed: readonly Position[], lock: boolean) {
  const positions = newCatalogStaffingAssignments([], proposed);
  if (!positions.length) return null;
  const roleIds = [...new Set(positions.map(position => position.staffingRoleId!.toLowerCase()))];
  const { rows } = await db.query<{ id: string; only_assign_from_groups: boolean }>(
    "SELECT id,only_assign_from_groups FROM service_staffing_roles WHERE department_id=$1 AND id=ANY($2::uuid[]) ORDER BY id"
      + (lock ? " FOR SHARE" : ""), [departmentId, roleIds],
  );
  const restrictedRoles = new Set(rows.filter(role => role.only_assign_from_groups).map(role => role.id));
  const constrained = positions.filter(position => restrictedRoles.has(position.staffingRoleId!.toLowerCase()));
  if (!constrained.length) return null;
  const requested = constrained.flatMap(position => position.contactId
    ? [{ role_id: position.staffingRoleId!.toLowerCase(), contact_id: position.contactId.toLowerCase() }] : []);
  const matched = requested.length ? await db.query<{ role_id: string; contact_id: string }>(
    `SELECT link.staffing_role_id AS role_id,membership.contact_id ${groupMembershipJoins}
      JOIN contacts person ON person.id=membership.contact_id AND person.department_id=link.department_id AND person.archived_at IS NULL
      JOIN jsonb_to_recordset($2::jsonb) expected(role_id uuid,contact_id uuid)
        ON expected.role_id=link.staffing_role_id AND expected.contact_id=membership.contact_id
      WHERE link.department_id=$1 ORDER BY link.staffing_role_id,link.group_id,membership.contact_id
      ${lock ? "FOR SHARE OF link,candidate_group,membership,person" : ""}`, [departmentId, JSON.stringify(requested)],
  ) : { rows: [] };
  const eligible = new Set(matched.rows.map(row => `${row.role_id}:${row.contact_id}`));
  const unavailable = constrained.find(position => !position.contactId
    || !eligible.has(`${position.staffingRoleId!.toLowerCase()}:${position.contactId.toLowerCase()}`));
  return unavailable ? `Choose an active volunteer from a linked candidate group for ${unavailable.name}.` : null;
}

export function registerStaffingRoleCandidateLookup(app: FastifyInstance, deps: {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply) => Promise<string | null>;
  canManage: (request: FastifyRequest) => boolean;
  delegatedStaffingContact: string;
  sourceManaged: (position: StoredServicePosition) => boolean;
}) {
  app.get<{ Querystring: { roleIds: string; eventId?: string } }>("/api/events/staffing-role-candidates", { schema: {
    querystring: { type: "object", required: ["roleIds"], additionalProperties: false,
      properties: { roleIds: { type: "string", maxLength: 1479 }, eventId: { type: "string", format: "uuid" } } },
  } }, async (request, reply) => {
    reply.header("Cache-Control", "private, no-store");
    if (!deps.pool || !deps.available()) return reply.code(503).send({ error: "The schedule database is unavailable." });
    const departmentId = await deps.resolveScope(request, reply);
    if (!departmentId) return reply;
    if (!request.authenticatedUser || request.headers.authorization || request.authenticatedUser.isServiceUser) {
      return reply.code(403).send({ error: "A browser session is required to view staffing candidates." });
    }
    const roleIds = request.query.roleIds.toLowerCase().split(",");
    if (!roleIds.every(id => uuid.test(id)) || roleIds.length > 40 || new Set(roleIds).size !== roleIds.length) {
      return reply.code(400).send({ error: "Choose up to 40 different catalog roles." });
    }
    const canManage = deps.canManage(request);
    const eventId = request.query.eventId;
    if (!eventId && !canManage) return reply.code(403).send({ error: "Choose an event that you manage staffing for." });
    if (eventId) {
      const { rows: [event] } = await deps.pool.query<{ positions: StoredServicePosition[] }>(
        `SELECT event.positions FROM service_events event WHERE event.department_id=$1 AND event.id=$2
          AND event.source_system IS NULL AND event.cancelled_at IS NULL
          AND ($4::boolean OR (event.delegate_staffing AND EXISTS (${deps.delegatedStaffingContact})))`,
        [departmentId, eventId, request.authenticatedUser.id, canManage],
      );
      const positions = Array.isArray(event?.positions) ? event.positions : [];
      const availableRoles = new Set(positions.filter(position => !deps.sourceManaged(position))
        .map(position => position.staffingRoleId?.toLowerCase()));
      if (!event || (!canManage && roleIds.some(roleId => !availableRoles.has(roleId)))) {
        return reply.code(404).send({ error: "One or more staffing roles are unavailable for this event." });
      }
    }
    const { rows } = await deps.pool.query<{ roleId: string; eligibleContactIds: string[] }>(
      `SELECT role.id AS "roleId",ARRAY(
        SELECT DISTINCT membership.contact_id ${groupMembershipJoins}
        JOIN contacts person ON person.id=membership.contact_id AND person.department_id=link.department_id AND person.archived_at IS NULL
        WHERE link.department_id=role.department_id AND link.staffing_role_id=role.id
          AND smart_church_group_visible(link.group_id,link.department_id,$3) ORDER BY membership.contact_id
      ) AS "eligibleContactIds" FROM service_staffing_roles role
      WHERE role.department_id=$1 AND role.id=ANY($2::uuid[]) AND role.only_assign_from_groups ORDER BY role.id`, [departmentId, roleIds, request.authenticatedUser.id],
    );
    return { roles: rows };
  });
}
