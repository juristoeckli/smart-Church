import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import { canViewStaffingPosition, readStaffingCategoryMap } from "./event-staffing-categories.js";
import { roleCandidateTagCoverage } from "./event-staffing-candidate-tags.js";
import { staffingRoleDescriptionLimit, staffingRoleSortOrderLimit, validStaffingRoleDescription } from "./event-staffing-role-details.js";
import { validStaffingCalendarTitleAddition } from "./event-staffing-calendar-title.js";

type Dependencies = {
  pool: Pool | null;
  available: () => boolean;
  resolveScope: (request: FastifyRequest, reply: FastifyReply, manage: boolean) => Promise<string | null>;
  validateMutation: (request: FastifyRequest, reply: FastifyReply) => boolean;
  lockDepartmentForWrite: (client: PoolClient, departmentId: string) => Promise<boolean>;
};
type RoleInput = { name: string; category?: string; description?: string; sortOrder?: number | null; calendarTitleAddition?: string; eventChatAllowed?: boolean; archived?: boolean; candidateGroupIds?: string[]; dutyReminderEmailEnabled?: boolean; selfDeclineAllowed?: boolean; liveRunSheetAllowed?: boolean; onlyAssignFromGroups?: boolean; sendServiceRequestEmails?: boolean; volunteerSwapAllowed?: boolean; allowSelfClaim?: boolean; selfClaimGroupIds?: string[]; allowCommentOnConfirmation?: boolean };

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const path = "/api/events/staffing-roles";
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } } as const;
const roleProperties = {
  name: { type: "string", minLength: 1, maxLength: 80 },
  category: { type: "string", maxLength: 80 },
  description: { type: "string", maxLength: staffingRoleDescriptionLimit },
  sortOrder: { type: ["integer", "null"], minimum: 0, maximum: staffingRoleSortOrderLimit },
  calendarTitleAddition: { type: "string", maxLength: 120 },
  eventChatAllowed: { type: "boolean" },
  dutyReminderEmailEnabled: { type: "boolean" },
  sendServiceRequestEmails: {},
  selfDeclineAllowed: { type: "boolean" },
  volunteerSwapAllowed: {},
  liveRunSheetAllowed: { type: "boolean" },
  onlyAssignFromGroups: {},
  allowSelfClaim: {},
  allowCommentOnConfirmation: {},
  candidateGroupIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } },
  selfClaimGroupIds: { type: "array", maxItems: 20, uniqueItems: true, items: { type: "string", format: "uuid" } },
} as const;
const roleBody = { type: "object", additionalProperties: false, required: ["name"], properties: roleProperties } as const;
const roleColumns = `id,name,NULLIF(category,'') AS category,NULLIF(description,'') AS description,sort_order AS "sortOrder",event_chat_allowed AS "eventChatAllowed",duty_reminder_email_enabled AS "dutyReminderEmailEnabled",send_service_request_emails AS "sendServiceRequestEmails",self_decline_allowed AS "selfDeclineAllowed",volunteer_swap_allowed AS "volunteerSwapAllowed",live_run_sheet_allowed AS "liveRunSheetAllowed",only_assign_from_groups AS "onlyAssignFromGroups",allow_self_claim AS "allowSelfClaim",allow_comment_on_confirmation AS "allowCommentOnConfirmation",archived_at AS "archivedAt"`;
const managerRoleColumns = `${roleColumns},NULLIF(calendar_title_addition,'') AS "calendarTitleAddition"`;

export async function serviceStaffingRolesBelongToDepartment(
  db: Pick<PoolClient, "query">,
  departmentId: string,
  positions: readonly { staffingRoleId?: string }[] | undefined,
) {
  const ids = new Set<string>();
  for (const position of positions ?? []) {
    const id = position.staffingRoleId;
    if (id === undefined) continue;
    if (typeof id !== "string" || !uuid.test(id)) return false;
    ids.add(id.toLowerCase());
  }
  if (!ids.size) return true;
  const { rows } = await db.query(`SELECT id FROM service_staffing_roles WHERE department_id=$1 AND id=ANY($2::uuid[])`, [departmentId, [...ids]]);
  return rows.length === ids.size;
}

export function registerEventStaffingRoleRoutes(app: FastifyInstance, deps: Dependencies) {
  const { pool } = deps;
  async function scope(request: FastifyRequest, reply: FastifyReply, manage: boolean) {
    reply.header("Cache-Control", "private, no-store");
    if (!pool || !deps.available()) {
      reply.code(503).send({ error: "Staffing roles are unavailable." });
      return null;
    }
    return deps.resolveScope(request, reply, manage);
  }

  app.get(path, async (request, reply) => {
    const departmentId = await scope(request, reply, false);
    if (!departmentId) return reply;
    const canManage = request.activeDepartmentRole === "site_admin" || (request.activeDepartmentPermissions ?? []).includes("events_manage");
    const { rows } = await pool!.query(`SELECT ${roleColumns},CASE WHEN $2::boolean THEN NULLIF(calendar_title_addition,'') END AS "calendarTitleAddition",
        ARRAY(SELECT link.group_id FROM service_staffing_role_candidate_groups link
          WHERE $2::boolean AND $3::uuid IS NOT NULL AND link.department_id=role.department_id AND link.staffing_role_id=role.id
            AND smart_church_group_visible(link.group_id,link.department_id,$3) ORDER BY link.group_id) AS "candidateGroupIds",
        ARRAY(SELECT link.group_id FROM service_staffing_role_candidate_groups link
          WHERE $2::boolean AND $3::uuid IS NOT NULL AND link.department_id=role.department_id AND link.staffing_role_id=role.id AND link.self_claim_allowed
            AND smart_church_group_visible(link.group_id,link.department_id,$3) ORDER BY link.group_id) AS "selfClaimGroupIds"
      FROM service_staffing_roles role WHERE department_id=$1 ORDER BY archived_at IS NOT NULL,lower(category),sort_order NULLS LAST,lower(name),id`, [departmentId, canManage, request.authenticatedUser?.id ?? null]);
    const categories = canManage ? null : await readStaffingCategoryMap(pool!, departmentId);
    const tagCoverage = canManage ? await roleCandidateTagCoverage(pool!, departmentId, request) : undefined;
    return { roles: rows.filter(role => !categories || canViewStaffingPosition(categories, role))
      .map(({ category, description, sortOrder, calendarTitleAddition, ...row }) => ({ ...row,
        ...(category ? { category } : {}), ...(description ? { description } : {}), ...(sortOrder !== null ? { sortOrder } : {}),
        ...(calendarTitleAddition ? { calendarTitleAddition } : {}),
        ...(tagCoverage?.has(row.id) ? { candidateTagMatchedContactIds: [...tagCoverage.get(row.id)!] } : {}) })) };
  });

  async function save(request: FastifyRequest, reply: FastifyReply, id?: string, input?: RoleInput) {
    const departmentId = await scope(request, reply, true);
    if (!departmentId || !deps.validateMutation(request, reply)) return reply;
    const userId = request.authenticatedUser?.id;
    if (!userId) return reply.code(403).send({ error: "Sign in to manage staffing roles." });
    const name = input?.name.trim();
    const groupIds = input?.candidateGroupIds?.map((groupId) => groupId.toLowerCase());
    const selfClaimGroupIds = input?.selfClaimGroupIds?.map(groupId => groupId.toLowerCase());
    if (input && !name) return reply.code(400).send({ error: "Enter a staffing role name." });
    if (input?.allowCommentOnConfirmation !== undefined && typeof input.allowCommentOnConfirmation !== "boolean") {
      return reply.code(400).send({ error: "Specify whether volunteers may add a confirmation comment." });
    }
    if (input?.allowSelfClaim !== undefined && typeof input.allowSelfClaim !== "boolean") {
      return reply.code(400).send({ error: "Specify whether eligible group members may claim open duties." });
    }
    if (input?.sendServiceRequestEmails !== undefined && typeof input.sendServiceRequestEmails !== "boolean") {
      return reply.code(400).send({ error: "Specify whether to send duty request emails for this role." });
    }
    if (input?.volunteerSwapAllowed !== undefined && typeof input.volunteerSwapAllowed !== "boolean") {
      return reply.code(400).send({ error: "Specify whether volunteers may exchange assignments for this role." });
    }
    if (input?.onlyAssignFromGroups !== undefined && typeof input.onlyAssignFromGroups !== "boolean") {
      return reply.code(400).send({ error: "Specify whether only linked group members can serve this role." });
    }
    if (input?.description !== undefined && !validStaffingRoleDescription(input.description)) return reply.code(400).send({ error: "Enter a role description without control characters." });
    if (input?.calendarTitleAddition !== undefined && !validStaffingCalendarTitleAddition(input.calendarTitleAddition)) return reply.code(400).send({ error: "Use only supported placeholders in the calendar title addition." });
    if (groupIds && new Set(groupIds).size !== groupIds.length) return reply.code(400).send({ error: "Select each candidate group only once." });
    if (selfClaimGroupIds && new Set(selfClaimGroupIds).size !== selfClaimGroupIds.length) {
      return reply.code(400).send({ error: "Select each self-claim group only once." });
    }
    const db = await pool!.connect();
    try {
      await db.query("BEGIN");
      if (!await deps.lockDepartmentForWrite(db, departmentId)) {
        await db.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      if (id && groupIds && !(await db.query("SELECT id FROM service_staffing_roles WHERE department_id=$1 AND id=$2 FOR UPDATE", [departmentId, id])).rowCount) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "Staffing role not found." });
      }
      if (groupIds?.length) {
        const groups = await db.query(`SELECT candidate.id FROM church_groups candidate
          WHERE candidate.department_id=$1 AND candidate.id=ANY($2::uuid[])
            AND smart_church_group_visible(candidate.id,candidate.department_id,$4)
            AND (candidate.status='active' OR EXISTS (SELECT 1 FROM service_staffing_role_candidate_groups saved
              WHERE saved.department_id=$1 AND saved.staffing_role_id=$3 AND saved.group_id=candidate.id))
          ORDER BY candidate.id FOR SHARE OF candidate`, [departmentId, groupIds, id ?? null, userId]);
        if (groups.rowCount !== groupIds.length) {
          await db.query("ROLLBACK");
          return reply.code(400).send({ error: "Select active candidate groups from this location." });
        }
      }
      let result;
      if (!id && input) {
        result = await db.query(`INSERT INTO service_staffing_roles(id,department_id,name,category,event_chat_allowed,duty_reminder_email_enabled,self_decline_allowed,live_run_sheet_allowed,description,sort_order,calendar_title_addition,only_assign_from_groups,send_service_request_emails,volunteer_swap_allowed,allow_self_claim,allow_comment_on_confirmation)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING ${managerRoleColumns}`,
        [randomUUID(), departmentId, name, input.category?.trim() ?? "", input.eventChatAllowed ?? true, input.dutyReminderEmailEnabled ?? false,
          input.selfDeclineAllowed ?? true, input.liveRunSheetAllowed ?? false, input.description?.trim() ?? "", input.sortOrder ?? null,
          input.calendarTitleAddition?.trim() ?? "", input.onlyAssignFromGroups ?? false, input.sendServiceRequestEmails ?? true,
          input.volunteerSwapAllowed ?? true, input.allowSelfClaim ?? false, input.allowCommentOnConfirmation ?? false]);
      } else if (input) {
        result = await db.query(`UPDATE service_staffing_roles SET name=$3,category=COALESCE($4,category),
          event_chat_allowed=COALESCE($5,event_chat_allowed),duty_reminder_email_enabled=COALESCE($7,duty_reminder_email_enabled),
          self_decline_allowed=COALESCE($8,self_decline_allowed),live_run_sheet_allowed=COALESCE($9,live_run_sheet_allowed),
          archived_at=CASE WHEN $6::boolean IS NULL THEN archived_at WHEN $6 THEN COALESCE(archived_at,now()) ELSE NULL END,
          description=COALESCE($10,description),sort_order=CASE WHEN $11::boolean THEN $12 ELSE sort_order END,
          calendar_title_addition=COALESCE($13,calendar_title_addition),only_assign_from_groups=COALESCE($14,only_assign_from_groups),
          send_service_request_emails=COALESCE($15,send_service_request_emails),volunteer_swap_allowed=COALESCE($16,volunteer_swap_allowed),
          allow_self_claim=COALESCE($17,allow_self_claim),allow_comment_on_confirmation=COALESCE($18,allow_comment_on_confirmation),
          updated_at=now() WHERE department_id=$1 AND id=$2 RETURNING ${managerRoleColumns}`,
        [departmentId, id, name, input.category?.trim() ?? null, input.eventChatAllowed ?? null, input.archived ?? null,
          input.dutyReminderEmailEnabled ?? null, input.selfDeclineAllowed ?? null, input.liveRunSheetAllowed ?? null,
          input.description?.trim() ?? null, input.sortOrder !== undefined, input.sortOrder ?? null, input.calendarTitleAddition?.trim() ?? null,
          input.onlyAssignFromGroups ?? null, input.sendServiceRequestEmails ?? null, input.volunteerSwapAllowed ?? null, input.allowSelfClaim ?? null, input.allowCommentOnConfirmation ?? null]);
      } else {
        result = await db.query(`UPDATE service_staffing_roles SET archived_at=COALESCE(archived_at,now()),updated_at=now()
          WHERE department_id=$1 AND id=$2 RETURNING ${managerRoleColumns}`, [departmentId, id]);
      }
      if (!result.rows.length) {
        await db.query("ROLLBACK");
        return reply.code(404).send({ error: "Staffing role not found." });
      }
      const { category, description, sortOrder, calendarTitleAddition, ...row } = result.rows[0];
      if (groupIds !== undefined) {
        await db.query(`DELETE FROM service_staffing_role_candidate_groups
          WHERE department_id=$1 AND staffing_role_id=$2 AND NOT (group_id=ANY($3::uuid[]))
            AND smart_church_group_visible(group_id,department_id,$4)`, [departmentId, row.id, groupIds, userId]);
        if (groupIds.length) await db.query(`INSERT INTO service_staffing_role_candidate_groups(department_id,staffing_role_id,group_id)
          SELECT $1,$2,group_id FROM unnest($3::uuid[]) AS selected(group_id) ORDER BY group_id ON CONFLICT DO NOTHING`, [departmentId, row.id, groupIds]);
      }
      if (row.onlyAssignFromGroups && (input?.onlyAssignFromGroups === true || groupIds !== undefined)) {
        const group = await db.query(`SELECT candidate.id FROM service_staffing_role_candidate_groups link
          JOIN church_groups candidate ON candidate.id=link.group_id AND candidate.department_id=link.department_id
          WHERE link.department_id=$1 AND link.staffing_role_id=$2 AND COALESCE(to_jsonb(candidate)->>'status','active')='active'
          ORDER BY candidate.id LIMIT 1 FOR SHARE OF candidate`, [departmentId, row.id]);
        if (!group.rowCount) {
          await db.query("ROLLBACK");
          return reply.code(400).send({ error: "Link at least one active candidate group before restricting assignments." });
        }
      }
      const links = await db.query<{ group_id: string; self_claim_allowed: boolean; group_active: boolean; visible: boolean }>(
        `SELECT link.group_id,link.self_claim_allowed,COALESCE(to_jsonb(candidate)->>'status','active')='active' AS group_active,
                smart_church_group_visible(link.group_id,link.department_id,$3) AS visible
         FROM service_staffing_role_candidate_groups link
         JOIN church_groups candidate ON candidate.department_id=link.department_id AND candidate.id=link.group_id
         WHERE link.department_id=$1 AND link.staffing_role_id=$2 ORDER BY link.group_id FOR SHARE OF candidate`,
        [departmentId, row.id, userId],
      );
      const visibleLinks = links.rows.filter(link => link.visible);
      const selectedClaims = selfClaimGroupIds === undefined
        ? visibleLinks.filter(link => link.self_claim_allowed).map(link => link.group_id)
        : selfClaimGroupIds;
      const selectedSet = new Set(selectedClaims);
      if (selfClaimGroupIds !== undefined && visibleLinks.filter(link => selectedSet.has(link.group_id)
        && (link.group_active || link.self_claim_allowed)).length !== selectedSet.size) {
        await db.query("ROLLBACK");
        return reply.code(400).send({ error: "Select active linked groups for volunteer self-claim." });
      }
      if (row.allowSelfClaim && (input?.allowSelfClaim === true || selfClaimGroupIds !== undefined || groupIds !== undefined)
        && !links.rows.some(link => link.group_active && (link.visible ? selectedSet.has(link.group_id) : link.self_claim_allowed))) {
        await db.query("ROLLBACK");
        return reply.code(400).send({ error: "Select at least one active linked group to allow volunteers to claim this role." });
      }
      if (selfClaimGroupIds !== undefined) await db.query(`UPDATE service_staffing_role_candidate_groups
        SET self_claim_allowed=(group_id=ANY($3::uuid[])) WHERE department_id=$1 AND staffing_role_id=$2
          AND smart_church_group_visible(group_id,department_id,$4)
          AND self_claim_allowed IS DISTINCT FROM (group_id=ANY($3::uuid[]))`, [departmentId, row.id, selfClaimGroupIds, userId]);
      const tagCoverage = (await roleCandidateTagCoverage(db, departmentId, request, row.id)).get(row.id);
      await db.query("COMMIT");
      return reply.code(id ? 200 : 201).send({ ...row, ...(category ? { category } : {}), ...(description ? { description } : {}),
        ...(sortOrder !== null ? { sortOrder } : {}), ...(calendarTitleAddition ? { calendarTitleAddition } : {}),
        ...(tagCoverage ? { candidateTagMatchedContactIds: [...tagCoverage] } : {}),
        candidateGroupIds: visibleLinks.map(({ group_id }) => group_id), selfClaimGroupIds: [...selectedSet].sort() });
    } catch (error) {
      await db.query("ROLLBACK");
      if (error && typeof error === "object" && "constraint" in error && error.constraint === "service_staffing_roles_active_key") {
        return reply.code(409).send({ error: "An active staffing role already has this name and category." });
      }
      throw error;
    } finally { db.release(); }
  }

  app.post<{ Body: RoleInput }>(path, { schema: { body: roleBody } },
    (request, reply) => save(request, reply, undefined, request.body));
  app.put<{ Params: { id: string }; Body: RoleInput }>(`${path}/:id`, {
    schema: { params: idParams, body: { ...roleBody, properties: { ...roleProperties, archived: { type: "boolean" } } } },
  }, (request, reply) => save(request, reply, request.params.id, request.body));
  app.delete<{ Params: { id: string } }>(`${path}/:id`, { schema: { params: idParams } },
    (request, reply) => save(request, reply, request.params.id));
}
