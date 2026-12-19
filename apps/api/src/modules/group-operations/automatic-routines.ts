import { routineMembershipFields } from "./automatic-membership-fields.js";
import { normalizeMembershipFieldValue } from "../group-hierarchy/membership-field-value.js";
import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import { automaticRoutineAuthority, isTerminalMembershipStep, requiresMembershipAuthority, startAutomaticGroupRoutineWorker, type MemberStatus, type RoutineStep } from "./automatic-routine-worker.js";

type GroupParams = { groupId: string };
type RoutineInput = { name: string; role: string; status: MemberStatus; steps: RoutineStep[]; enabled?: boolean };
type Scope = { departmentId: string; groupId: string; actorId: string; active: boolean };
const uuid = { type: "string", format: "uuid" } as const;
const membershipStatus = { type: "string", enum: ["active", "paused", "waitlist"] } as const;
const roleText = { type: "string", minLength: 1, maxLength: 80 } as const;
const groupParams = { type: "object", additionalProperties: false, required: ["groupId"], properties: { groupId: uuid } } as const;
const base = "/api/modules/group-operations/automatic-routines/:groupId";
const visibleDestinations = (actor: string) => `NOT EXISTS (
  SELECT 1 FROM jsonb_array_elements(routine.steps) AS step
  JOIN church_groups target ON target.id=(step->>'targetGroupId')::uuid AND target.department_id=routine.department_id
   WHERE step->>'kind'='addToGroup' AND NOT smart_church_group_visible(target.id,target.department_id,${actor})
)`;
const visibleRunRoutine = (actor: string) => `EXISTS (
  SELECT 1 FROM group_automatic_routines routine
   WHERE routine.id=progress.routine_id AND routine.department_id=progress.department_id AND ${visibleDestinations(actor)}
)`;
const stepSchema = { type: "object", additionalProperties: false, required: ["kind"], properties: {
  kind: { type: "string", enum: ["wait", "followup", "membership", "addToGroup", "removeMembership", "memberField"] },
  minutes: { type: "integer", minimum: 1, maximum: 525600 },
  duration: { type: "integer", minimum: 1, maximum: 120 }, unit: { type: "string", enum: ["months", "years"] },
  subject: { type: "string", minLength: 1, maxLength: 160 },
  assigneeId: uuid, dueDays: { type: "integer", minimum: 0, maximum: 365 },
  role: roleText, status: membershipStatus, targetGroupId: uuid, fieldId: uuid, value: {},
}, oneOf: [
  { properties: { kind: { const: "wait" } }, oneOf: [
    { required: ["minutes"], not: { anyOf: [{ required: ["duration"] }, { required: ["unit"] }] } },
    { required: ["duration", "unit"], not: { required: ["minutes"] } },
  ] },
  { properties: { kind: { const: "followup" } }, required: ["subject", "assigneeId", "dueDays"] },
  { properties: { kind: { const: "membership" } }, anyOf: [{ required: ["role"] }, { required: ["status"] }] },
  { properties: { kind: { const: "addToGroup" } }, required: ["targetGroupId", "role", "status"] },
  { properties: { kind: { const: "removeMembership" } } },
  { properties: { kind: { const: "memberField" } }, required: ["fieldId", "value"] },
] } as const;

export function registerAutomaticGroupRoutines(app: FastifyInstance, context: ModuleServerContext,
  canManageGroup: (request: FastifyRequest, groupId: string, departmentId: string) => Promise<boolean>) {
  startAutomaticGroupRoutineWorker(app, context);
  const { pool } = context;
  async function scope(request: FastifyRequest<{ Params: GroupParams }>, reply: FastifyReply): Promise<Scope | null> {
    if (!pool || !context.isDatabaseReady()) { reply.code(503).send({ error: "Group Operations is unavailable." }); return null; }
    const departmentId = await context.resolveDepartmentId(request, reply);
    if (!departmentId) return null;
    const groupId = request.params.groupId;
    const actorId = request.authenticatedUser!.id;
    const { rows: [group] } = await pool.query<{ active: boolean }>(
      `SELECT groups.status='active' AS active FROM church_groups groups JOIN departments site ON site.id=groups.department_id
        WHERE groups.id=$1 AND groups.department_id=$2 AND groups.source_system IS NULL AND 'group-operations'=ANY(site.enabled_modules)
          AND smart_church_group_visible(groups.id,groups.department_id,$3)`, [groupId, departmentId, actorId],
    );
    if (!group) { reply.code(404).send({ error: "Native group not found in this location." }); return null; }
    if (!await canManageGroup(request, groupId, departmentId)) {
      reply.code(403).send({ error: "Group leadership or management access is required to manage automatic routines." }); return null;
    }
    return { departmentId, groupId, actorId, active: group.active };
  }
  async function mutate(request: FastifyRequest<{ Params: GroupParams }>, reply: FastifyReply,
    write: (client: PoolClient, scope: Scope, membershipAuthority: boolean) => Promise<{ action: string; response: object } | null>) {
    if (!context.validateMutation(request, reply)) return reply;
    const selection = await scope(request, reply);
    if (!selection) return reply;
    const { departmentId, groupId, actorId } = selection;
    const client = await pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client, departmentId)) {
        await client.query("ROLLBACK");
        return reply.code(423).send({ error: "This location is read-only." });
      }
      const { rows: [group] } = await client.query<{ active: boolean }>(
        `SELECT groups.status='active' AS active FROM church_groups groups JOIN departments site ON site.id=groups.department_id
          WHERE groups.id=$1 AND groups.department_id=$2 AND groups.source_system IS NULL AND 'group-operations'=ANY(site.enabled_modules)
            AND smart_church_group_visible(groups.id,groups.department_id,$3) FOR SHARE OF groups`,
        [groupId, departmentId, actorId],
      );
      const authority = group && await automaticRoutineAuthority(client, departmentId, groupId, actorId);
      if (!authority?.manage_group) {
        await client.query("ROLLBACK");
        return reply.code(403).send({ error: "Group leadership or management access is required to manage automatic routines." });
      }
      const result = await write(client, { ...selection, active: group.active }, authority.manage_members);
      if (!result) { await client.query("ROLLBACK"); return reply; }
      await client.query("COMMIT");
      context.realtime.publish("module:group-operations:changed", departmentId, { action: result.action });
      return reply.send(result.response);
    } catch (error) {
      await client.query("ROLLBACK");
      if (error && typeof error === "object" && "code" in error && error.code === "23505") {
        return reply.code(409).send({ error: "An enabled routine already exists for this role and status." });
      }
      throw error;
    } finally {
      client.release();
    }
  }

  app.get<{ Params: GroupParams }>(base, { schema: { params: groupParams } }, async (request, reply) => {
    const selection = await scope(request, reply);
    if (!selection) return reply;
    const { departmentId, groupId, actorId, active } = selection;
    const args = [departmentId, groupId, actorId];
    const [routines, runs, members, authority] = await Promise.all([
      pool!.query(`SELECT id,name,trigger_role AS role,trigger_status AS status,steps,enabled
         FROM group_automatic_routines routine WHERE routine.department_id=$1 AND routine.group_id=$2
          AND smart_church_group_visible(routine.group_id,routine.department_id,$3) AND ${visibleDestinations("$3")}
        ORDER BY lower(trigger_role),trigger_status`, args),
      pool!.query(`SELECT progress.id,progress.routine_id AS "routineId",progress.contact_id AS "contactId",
          person.first_name || ' ' || person.last_name AS "memberName",progress.phase,progress.next_step AS "nextStep",
          progress.due_at AS "dueAt",progress.outcome,
          to_char(progress.updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"
        FROM group_automatic_routine_runs progress
        JOIN group_automatic_routines routine ON routine.id=progress.routine_id AND routine.department_id=progress.department_id
        JOIN contacts person ON person.id=progress.contact_id AND person.department_id=progress.department_id
        WHERE progress.department_id=$1 AND progress.group_id=$2
          AND smart_church_group_visible(progress.group_id,progress.department_id,$3) AND ${visibleDestinations("$3")}
        ORDER BY (progress.phase IN ('queued','waiting')) DESC,progress.updated_at DESC,progress.id LIMIT 200`, args),
      pool!.query(`SELECT person.id,person.first_name || ' ' || person.last_name AS name,member.status,member.role
         FROM group_members member JOIN contacts person ON person.id=member.contact_id AND person.department_id=$1
        WHERE member.group_id=$2 AND smart_church_group_visible(member.group_id,person.department_id,$3) ORDER BY lower(person.last_name),lower(person.first_name),person.id LIMIT 2000`, args),
      automaticRoutineAuthority(pool!, departmentId, groupId, actorId),
    ]);
    const targets = authority?.manage_members ? await pool!.query(
      `SELECT id,name FROM church_groups WHERE department_id=$1 AND id<>$2 AND status='active' AND source_system IS NULL
        AND smart_church_group_visible(id,department_id,$3) ORDER BY lower(name),id LIMIT 2000`, args,
    ) : null;
    reply.header("Cache-Control", "private, no-store");
    return { active, canChangeMembership: Boolean(authority?.manage_members), routines: routines.rows, runs: runs.rows, targetGroups: targets?.rows ?? [],
      fields: authority?.manage_members ? await routineMembershipFields(pool!, departmentId, groupId) : [],
      assignees: members.rows.filter((member) => member.status === "active").map(({id, name}) => ({ id, name })),
      roles: [...new Set(members.rows.map((member) => String(member.role).trim()))].sort((a, b) => a.localeCompare(b)) };
  });

  app.post<{ Params: GroupParams; Body: RoutineInput }>(base, { schema: { params: groupParams, body: {
    type: "object", additionalProperties: false, required: ["name", "role", "status", "steps"], properties: {
      name: { type: "string", minLength: 1, maxLength: 120 }, role: roleText, status: membershipStatus,
      steps: { type: "array", minItems: 1, maxItems: 12, items: stepSchema }, enabled: { type: "boolean" },
    },
  } } }, async (request, reply) => mutate(request, reply, async (client, { departmentId, groupId, actorId, active }, canChangeMembership) => {
    const { name, role, status, steps, enabled = true } = request.body;
    if (!active) { reply.code(409).send({ error: "Activate the group before creating an automatic routine." }); return null; }
    if (!name.trim() || !role.trim()) { reply.code(400).send({ error: "Enter a routine name and trigger role." }); return null; }
    const final = steps.findIndex(isTerminalMembershipStep);
    if (final !== -1 && final !== steps.length - 1) {
      reply.code(400).send({ error: "A membership change must be the last action in the routine." }); return null;
    }
    if (steps.some(requiresMembershipAuthority) && !canChangeMembership) {
      reply.code(403).send({ error: "Group membership management is required for automatic changes to group memberships." }); return null;
    }
    const change = steps[final];
    if (change?.kind === "membership" && !change.role?.trim() && !change.status) {
      reply.code(400).send({ error: "Choose a new membership role or status." }); return null;
    }
    const destinations = steps.filter((step) => step.kind === "addToGroup");
    if (destinations.some((step) => !step.role.trim())) { reply.code(400).send({ error: "Enter a destination role." }); return null; }
    const destinationIds = [...new Set(destinations.map((step) => step.targetGroupId.toLowerCase()))];
    if (destinationIds.length) {
      const targets = await client.query(`SELECT id FROM church_groups WHERE department_id=$1 AND id<>$2 AND id=ANY($3::uuid[])
        AND status='active' AND source_system IS NULL AND smart_church_group_visible(id,department_id,$4)`, [departmentId, groupId, destinationIds, actorId]);
      if (targets.rowCount !== destinationIds.length) {
        reply.code(400).send({ error: "Choose a different active native group from this location for each destination." }); return null;
      }
    }
    if (steps.some((step) => step.kind === "wait" && "unit" in step && step.unit === "years" && step.duration > 10)) {
      reply.code(400).send({ error: "Choose a delay of up to ten years." }); return null;
    }
    const followups = steps.filter((step) => step.kind === "followup");
    if (followups.some((step) => !step.subject.trim())) { reply.code(400).send({ error: "Enter a follow-up subject." }); return null; }
    const assigneeIds = [...new Set(followups.map(({ assigneeId }) => assigneeId.toLowerCase()))];
    if (assigneeIds.length) {
      const result = await client.query(
        `SELECT member.contact_id FROM group_members member JOIN contacts person ON person.id=member.contact_id AND person.department_id=$3
          WHERE member.group_id=$1 AND member.contact_id=ANY($2::uuid[]) AND member.status='active'`, [groupId, assigneeIds, departmentId],
      );
      if (result.rowCount !== assigneeIds.length) { reply.code(400).send({ error: "Each follow-up must be assigned to an active member of this group." }); return null; }
    }
    const fieldSteps = steps.filter((step) => step.kind === "memberField");
    const fields = fieldSteps.length ? await routineMembershipFields(client, departmentId, groupId) : [];
    const fieldsById = new Map(fields.map((field) => [field.id, field]));
    if (fieldSteps.some((step) => {
      const field = fieldsById.get(step.fieldId.toLowerCase());
      return !field || normalizeMembershipFieldValue(field, step.value) === undefined;
    })) {
      reply.code(400).send({ error: "Choose a valid active membership field and value for this group." }); return null;
    }
    const cleaned = steps.map((step) => {
      if (step.kind === "followup") return { kind: step.kind, subject: step.subject.trim(), assigneeId: step.assigneeId, dueDays: step.dueDays };
      if (step.kind === "membership") return { kind: step.kind, role: step.role?.trim() || undefined, status: step.status };
      if (step.kind === "addToGroup") return { kind: step.kind, targetGroupId: step.targetGroupId.toLowerCase(), role: step.role.trim(), status: step.status };
      if (step.kind === "memberField") return { kind: step.kind, fieldId: step.fieldId.toLowerCase(), value: step.value };
      if (step.kind === "removeMembership") return { kind: step.kind };
      return "minutes" in step ? { kind: step.kind, minutes: step.minutes } : { kind: step.kind, duration: step.duration, unit: step.unit };
    });
    const id = randomUUID();
    const saved = await client.query(`INSERT INTO group_automatic_routines
      (id,department_id,group_id,name,trigger_role,trigger_status,steps,created_by,authorized_by,enabled)
      VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$8,$9) ON CONFLICT DO NOTHING RETURNING id`,
      [id, departmentId, groupId, name.trim(), role.trim(), status, JSON.stringify(cleaned), actorId, enabled],
    );
    if (!saved.rowCount) { reply.code(409).send({ error: "An enabled routine already exists for this role and status." }); return null; }
    reply.code(201);
    return { action: "automatic-routine-created", response: { id, enabled } };
  }));

  app.patch<{ Params: GroupParams & { routineId: string }; Body: { enabled: boolean } }>(base + "/:routineId", { schema: {
    params: { ...groupParams, required: ["groupId", "routineId"], properties: { groupId: uuid, routineId: uuid } },
    body: { type: "object", additionalProperties: false, required: ["enabled"], properties: { enabled: { type: "boolean" } } },
  } }, async (request, reply) => mutate(request, reply, async (client, { departmentId, groupId, actorId, active }, canChangeMembership) => {
    const { enabled } = request.body;
    const { routineId } = request.params;
    const { rows: [routine] } = await client.query<{ steps: RoutineStep[]; enabled: boolean; trigger_role: string; trigger_status: MemberStatus }>(
      `SELECT steps,enabled,trigger_role,trigger_status FROM group_automatic_routines routine
        WHERE id=$1 AND department_id=$2 AND group_id=$3 AND ${visibleDestinations("$4")} FOR UPDATE`,
      [routineId, departmentId, groupId, actorId],
    );
    if (!routine) { reply.code(404).send({ error: "Routine not found in this group." }); return null; }
    if (enabled && (!active || (routine.steps.some(requiresMembershipAuthority) && !canChangeMembership))) {
      reply.code(403).send({ error: "An active group and the required management permissions are needed to enable this routine." }); return null;
    }
    if (enabled && !routine.enabled) {
      const occupied = await client.query(`SELECT 1 FROM group_automatic_routines WHERE group_id=$1
        AND lower(trim(trigger_role))=lower(trim($2)) AND trigger_status=$3 AND enabled LIMIT 1`,
        [groupId, routine.trigger_role, routine.trigger_status]);
      if (occupied.rowCount) { reply.code(409).send({ error: "An enabled routine already exists for this role and status." }); return null; }
    }
    if (routine.enabled !== enabled) {
      await client.query("UPDATE group_automatic_routines SET enabled=$2,authorized_by=CASE WHEN $2 THEN $3 ELSE authorized_by END,updated_at=now() WHERE id=$1", [routineId, enabled, actorId]);
      if (!enabled) await client.query(`UPDATE group_automatic_routine_runs SET phase='cancelled',outcome='Routine disabled.',updated_at=now()
        WHERE department_id=$1 AND group_id=$2 AND routine_id=$3 AND phase IN ('queued','waiting')`, [departmentId, groupId, routineId]);
    }
    return { action: "automatic-routine-activation", response: { enabled } };
  }));

  app.patch<{ Params: GroupParams & { runId: string }; Body: { dueAt: string; expectedUpdatedAt: string } }>(
    base + "/runs/:runId/wait", { schema: {
      params: { ...groupParams, required: ["groupId", "runId"], properties: { groupId: uuid, runId: uuid } },
      body: { type: "object", additionalProperties: false, required: ["dueAt", "expectedUpdatedAt"], properties: {
        dueAt: { type: "string", format: "date-time", maxLength: 32 },
        expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 32 },
      } },
    } }, async (request, reply) => mutate(request, reply, async (client, { departmentId, groupId, actorId, active }) => {
      if (!active) { reply.code(409).send({ error: "Activate the group before changing this wait." }); return null; }
      const { dueAt, expectedUpdatedAt } = request.body;
      const now = new Date();
      const horizon = new Date(now);
      horizon.setUTCFullYear(now.getUTCFullYear() + 10);
      const end = new Date(dueAt);
      if (Number.isNaN(end.getTime()) || end <= now || end > horizon) {
        reply.code(400).send({ error: "Choose a future wait end within ten years." }); return null;
      }
      const { runId } = request.params;
      const saved = await client.query(`UPDATE group_automatic_routine_runs progress
          SET due_at=$4,updated_at=clock_timestamp()
        WHERE department_id=$1 AND group_id=$2 AND id=$3 AND phase='waiting'
          AND updated_at=$5::timestamptz AND ${visibleRunRoutine("$6")} RETURNING id`,
        [departmentId, groupId, runId, end, expectedUpdatedAt, actorId]);
      if (!saved.rowCount) { reply.code(409).send({ error: "This wait changed. Reload the routine before rescheduling it." }); return null; }
      await client.query(`INSERT INTO group_operations_audit(id,department_id,group_id,actor_user_id,action,record_id,details)
        VALUES($1,$2,$3,$4,'automatic_routine_reschedule',$5,jsonb_build_object('dueAt',$6::timestamptz))`,
        [randomUUID(), departmentId, groupId, actorId, runId, end]);
      return { action: "automatic-routine-wait-rescheduled", response: { dueAt: end.toISOString() } };
    }));

  app.post<{ Params: GroupParams & { runId: string }; Querystring: { expectedUpdatedAt?: string } }>(base + "/runs/:runId/skip-wait", { schema: {
    params: { ...groupParams, required: ["groupId", "runId"], properties: { groupId: uuid, runId: uuid } },
    querystring: { type: "object", properties: { expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 32 } } },
  } }, async (request, reply) => mutate(request, reply, async (client, { departmentId, groupId, actorId }) => {
    const waiting = await client.query(`UPDATE group_automatic_routine_runs progress SET due_at=LEAST(due_at,now()),updated_at=clock_timestamp()
      WHERE id=$1 AND department_id=$2 AND group_id=$3 AND phase='waiting' AND ($4::timestamptz IS NULL OR updated_at=$4::timestamptz)
        AND ${visibleRunRoutine("$5")} RETURNING id`, [request.params.runId, departmentId, groupId, request.query.expectedUpdatedAt ?? null, actorId]);
    if (!waiting.rowCount) { reply.code(409).send({ error: "This member is no longer waiting in the routine." }); return null; }
    return { action: "automatic-routine-wait-released", response: { released: true } };
  }));

  app.post<{ Params: GroupParams & { runId: string }; Body: { action: "retry" | "skip"; expectedUpdatedAt: string } }>(
    base + "/runs/:runId/recover", { schema: {
      params: { ...groupParams, required: ["groupId", "runId"], properties: { groupId: uuid, runId: uuid } },
      body: { type: "object", additionalProperties: false, required: ["action", "expectedUpdatedAt"], properties: {
        action: { type: "string", enum: ["retry", "skip"] },
        expectedUpdatedAt: { type: "string", format: "date-time", maxLength: 32 },
      } },
    } }, async (request, reply) => mutate(request, reply, async (client, { departmentId, groupId, actorId, active }, canChangeMembership) => {
      const { runId } = request.params;
      const { action, expectedUpdatedAt } = request.body;
      if (!active) { reply.code(409).send({ error: "Activate the group before recovering a failed routine." }); return null; }
      const args = [departmentId, groupId, runId];
      const { rows: [run] } = await client.query<{ routine_id: string; contact_id: string; next_step: number }>(
        `SELECT routine_id,contact_id,next_step FROM group_automatic_routine_runs progress
           WHERE department_id=$1 AND group_id=$2 AND id=$3 AND phase='failed' AND updated_at=$4::timestamptz
             AND ${visibleRunRoutine("$5")}`,
        [...args, expectedUpdatedAt, actorId],
      );
      if (!run) { reply.code(409).send({ error: "This routine progress changed. Reload it before trying again." }); return null; }
      const { rows: [rule] } = await client.query<{ steps: RoutineStep[]; authorized_by: string | null; trigger_role: string; trigger_status: MemberStatus }>(
        `SELECT steps,authorized_by,trigger_role,trigger_status FROM group_automatic_routines
           WHERE department_id=$1 AND group_id=$2 AND id=$3 AND enabled FOR SHARE`,
        [departmentId, groupId, run.routine_id],
      );
      const step = rule?.steps[run.next_step];
      if (!rule || !step) { reply.code(409).send({ error: "An enabled routine and failed step are required." }); return null; }
      const requiresMembership = rule.steps.some(requiresMembershipAuthority);
      if (requiresMembership && !canChangeMembership) { reply.code(403).send({ error: "Group membership management is required to recover this routine." }); return null; }
      const authority = await automaticRoutineAuthority(client, departmentId, groupId, rule.authorized_by);
      if (!authority?.manage_group || (requiresMembership && !authority.manage_members)) {
        reply.code(409).send({ error: "Restore the routine owner's required permissions before continuing." }); return null;
      }
      if (action === "skip" && (isTerminalMembershipStep(step) ||
        step.kind === "addToGroup" && rule.steps.slice(run.next_step + 1).some(({ kind }) => kind === "removeMembership"))) {
        reply.code(409).send({ error: "This step protects group membership and must succeed before the routine can continue." }); return null;
      }
      const member = await client.query(
        `SELECT 1 FROM group_members WHERE group_id=$1 AND contact_id=$2 AND lower(trim(role))=lower(trim($3)) AND status=$4 FOR UPDATE`,
        [groupId, run.contact_id, rule.trigger_role, rule.trigger_status],
      );
      if (!member.rowCount) { reply.code(409).send({ error: "The member no longer matches this routine's role and status." }); return null; }
      const updated = await client.query(
        `UPDATE group_automatic_routine_runs SET phase='queued',next_step=next_step+$5::integer,due_at=now(),outcome=NULL,updated_at=clock_timestamp()
           WHERE department_id=$1 AND group_id=$2 AND id=$3 AND phase='failed' AND updated_at=$4::timestamptz
             AND NOT EXISTS (SELECT 1 FROM group_automatic_routine_runs other WHERE other.group_id=$2
               AND other.contact_id=$6 AND other.phase IN ('queued','waiting'))
           RETURNING id`,
        [...args, expectedUpdatedAt, action === "skip" ? 1 : 0, run.contact_id],
      );
      if (!updated.rowCount) { reply.code(409).send({ error: "This routine progress changed or the member has since started another run." }); return null; }
      await client.query(`INSERT INTO group_operations_audit(id,department_id,group_id,actor_user_id,action,record_id,details)
        VALUES($1,$2,$3,$4,$5,$6,jsonb_build_object('step',$7::integer))`,
        [randomUUID(), departmentId, groupId, actorId, "automatic_routine_" + action, runId, run.next_step]);
      return { action: "automatic-routine-recovery", response: { queued: true } };
    }));
}
