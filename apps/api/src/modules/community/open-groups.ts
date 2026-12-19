import { createHash, randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import type { ModuleServerContext } from "../module-sdk.js";
import type { GroupCatalogDepartment } from "./group-directory-catalog.js";
import { captureSignupAnswers, readSignupForm, signupAnswerFields, type SignupForm } from "./signup-form.js";
import { signupState } from "./signup-policy.js";
import { checkGroupAdmissionCapacity } from "./signup-capacity.js";
import { readAssignableGroupTypeRole, replaceGroupMemberTypeRoles } from "./group-type-roles.js";
import { isRequiredGroupLeaderError, requiredGroupLeaderMessage } from "./group-type-leadership.js";
import {
  capturePublicConsent, consentCivilDate, PrivacyConsentError, publicConsentInputProperties,
  publicConsentTerms, readPrivacyConsentPolicy, recordPrivacyConsent,
} from "../../privacy-consent.js";

type Person = { id: string; first_name: string; last_name: string; email: string };
type Group = { id: string; department_id: string; public_signup_token: string };
type SignupInput = { formRevision?: string; answers?: Record<string,string>; consentRevision?: number; consentAccepted?: boolean };
type Filter = { q?: string; offset?: number; mine?: boolean };
type Row = Group & {
  name: string; description: string; status: "available" | "pending" | "active" | "waitlist" | "paused";
  pending_id: string | null; membership_revision: string | null; managed_role_id: string | null;
  can_leave: boolean; connected: boolean; full: boolean;
};
const pageSize = 20;
const idParams = { type: "object", required: ["id"], properties: { id: { type: "string", format: "uuid" } } };
const revisionSchema = { type: "string", pattern: "^[0-9a-f]{64}$" };
const revision = (...parts: unknown[]) => createHash("sha256").update(JSON.stringify(parts)).digest("hex");
const linkedRequired = "Your account is not linked to an eligible person in this location. Submit a regular request instead.";
const stale = "Your group or registration has changed. Reload the group before continuing.";
class SignupError extends Error {
  constructor(readonly status: number, message: string, readonly code?: string) { super(message); }
}

// Use a verified account-to-contact link, never a name or shared email lookup.
async function linkedPerson(client: PoolClient, departmentId: string, actor: string, write: boolean) {
  const { rows } = await client.query<Person>(
    `SELECT person.id,person.first_name,person.last_name,lower(trim(person.email)) AS email
       FROM department_memberships membership
       JOIN contacts person ON person.id=membership.contact_id AND person.department_id=membership.department_id
       JOIN app_users account ON account.id=membership.user_id AND account.is_enabled AND NOT account.is_service_user
      WHERE membership.department_id=$1 AND membership.user_id=$2 AND person.archived_at IS NULL
        AND lower(trim(person.email))=lower(trim(account.email)) AND length(trim(person.email)) BETWEEN 3 AND 254
      ${write ? "FOR SHARE OF membership,person,account" : ""}`, [departmentId, actor]);
  return rows[0] ?? null;
}

// Bound the page before checking capacity. The signup transaction rechecks the
// actual seat policy and queue under the same group lock as manager approvals.
async function listGroups(client: PoolClient, departmentId: string, actor: string, personId: string | null, filter: Filter, groupId?: string) {
  const { rows } = await client.query<Row>(`
    WITH selected AS MATERIALIZED (
      SELECT g.department_id,g.id,g.public_signup_token,g.name,g.description,
        CASE WHEN pending.id IS NOT NULL THEN 'pending' ELSE COALESCE(m.status,'available') END AS status,
        pending.id AS pending_id,m.xmin::text AS membership_revision,assignment.group_type_role_id AS managed_role_id,
        (pending.id IS NOT NULL OR COALESCE(m.status IN ('active','paused','waitlist')
          AND lower(trim(m.role))='member' AND NOT COALESCE((to_jsonb(m)->>'auto_managed')::boolean,false)
          AND (assignment.group_type_role_id IS NULL OR
               (role.kind='participation' AND NOT role.hidden AND NOT role.mfa_required AND role.archived_at IS NULL))
          AND NOT EXISTS (SELECT 1 FROM churchtools_migration_membership_details src
            WHERE src.group_id=g.id AND src.department_id=g.department_id AND src.contact_id=m.contact_id), false)) AS can_leave,
        COALESCE(f.connected_admission AND lower(trim(f.default_role))='member',false) AS connected,
        f.active_seat_limit,f.counted_roles,f.default_role
      FROM church_groups g
      LEFT JOIN group_signup_forms f ON f.department_id=g.department_id AND f.group_id=g.id
      LEFT JOIN group_members m ON m.group_id=g.id AND m.contact_id=$3
      LEFT JOIN group_member_type_roles assignment ON assignment.group_id=g.id AND assignment.department_id=g.department_id AND assignment.contact_id=m.contact_id
      LEFT JOIN group_type_role_definitions role ON role.id=assignment.group_type_role_id AND role.department_id=g.department_id
      LEFT JOIN group_join_requests pending ON pending.department_id=g.department_id AND pending.group_id=g.id
        AND pending.contact_id=$3 AND pending.status='pending'
      WHERE g.department_id=$1 AND smart_church_group_visible(g.id,g.department_id,$2)
        AND g.status='active' AND g.source_system IS NULL AND g.public_signup_enabled AND g.public_signup_token IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM churchtools_migration_links l
          WHERE l.department_id=g.department_id AND l.area='group' AND l.local_record_id=g.id)
        AND ($4::uuid IS NULL OR g.id=$4)
        AND ($5::text='' OR strpos(lower(g.name), lower($5))>0 OR strpos(lower(g.description), lower($5))>0)
        AND (pending.id IS NOT NULL OR m.contact_id IS NOT NULL OR
          (NOT $6::boolean AND (f.opens_at IS NULL OR f.opens_at<=now()) AND (f.closes_at IS NULL OR f.closes_at>now())))
      ORDER BY lower(g.name),g.id LIMIT $7 OFFSET $8
    )
    SELECT selected.*,
      EXISTS (SELECT 1 FROM group_members w WHERE w.group_id=selected.id AND w.status='waitlist') OR
      (active_seat_limit IS NOT NULL AND
        (cardinality(counted_roles)=0 OR lower(trim(default_role)) IN (SELECT lower(trim(r)) FROM unnest(counted_roles) r))
        AND active_seat_limit <= (SELECT count(*) FROM group_members m WHERE m.group_id=selected.id AND m.status='active'
          AND (cardinality(counted_roles)=0 OR lower(trim(m.role)) IN (SELECT lower(trim(r)) FROM unnest(counted_roles) r)))) AS full
    FROM selected ORDER BY lower(name),id`,
    [departmentId, actor, personId, groupId ?? null, filter.q?.trim() ?? "", filter.mine ?? false, pageSize + 1, filter.offset ?? 0]);
  return rows;
}

function leaveRevision(group: Row, personId: string | null) {
  return revision(group.department_id, group.id, group.public_signup_token, personId, group.status, group.pending_id,
    group.membership_revision, group.managed_role_id);
}

function signupRevision(group: Group, person: Person, form: SignupForm, consentRevision: number, full: boolean) {
  return revision(group.department_id, group.id, group.public_signup_token, person.id, form.revision, form.policy, consentRevision, full);
}

async function signupFull(client: PoolClient, group: Group, form: SignupForm) {
  const waiting = await client.query(
    `SELECT 1 FROM group_members member JOIN contacts person ON person.id=member.contact_id AND person.department_id=$2
      WHERE member.group_id=$1 AND member.status='waitlist' LIMIT 1`, [group.id, group.department_id]);
  return Boolean(waiting.rowCount || await checkGroupAdmissionCapacity(client, group.department_id, group.id, "active", form.policy.defaultRole, form.policy));
}

async function connectedBirthDate(client: PoolClient, departmentId: string, actorId: string, personId: string) {
  const { rows: [accountDate] } = await client.query<{ birthDate: string | null }>(
    'SELECT birthday::text AS "birthDate" FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user FOR SHARE', [actorId]);
  const { rows: [storage] } = await client.query<{ available: boolean }>(
    "SELECT to_regclass('public.people_record_person_dates') IS NOT NULL AS available");
  const personDate = storage?.available ? (await client.query<{ birthDate: string }>(
    `SELECT date_value::text AS "birthDate" FROM people_record_person_dates
     WHERE department_id=$1 AND contact_id=$2 AND date_kind='birth_date' FOR SHARE`, [departmentId, personId])).rows[0]?.birthDate : undefined;
  if (accountDate?.birthDate && personDate && accountDate.birthDate !== personDate)
    throw new SignupError(409, "Your account and linked person have different birth dates. Submit a regular request for review.");
  const birthDate = personDate ?? accountDate?.birthDate;
  if (!birthDate) throw new SignupError(409, "Your linked account has no birth date. Submit a regular request for review.");
  return birthDate;
}

// Public token admission remains immediate-only. Home can also submit a
// reviewed application, but only if the member saw that mode on the form.
async function submitSignup(client: PoolClient, actorId: string, group: Group, person: Person, body: SignupInput, actionRevision?: string) {
  const departmentId = group.department_id;
  const policy = await readPrivacyConsentPolicy(client, departmentId, true);
  const form = await readSignupForm(client, departmentId, group.id);
  const direct = form.policy.connectedAdmission && form.policy.defaultRole.trim().toLowerCase() === "member";
  if (!actionRevision && !direct) throw new SignupError(409, "This group uses reviewed applications. Submit a regular request to join.");
  if (signupState(form.policy.opensAt, form.policy.closesAt) !== "open")
    throw new SignupError(409, "This group is not accepting applications right now.", "group_signup_window_closed");
  const captured = captureSignupAnswers(form, body.formRevision, body.answers);
  if ("error" in captured) throw new SignupError(captured.status, captured.error);
  const member = (await client.query<{ status: string }>(
    "SELECT status FROM group_members WHERE group_id=$1 AND contact_id=$2 FOR UPDATE", [group.id, person.id])).rows[0];
  if (member?.status === "active" && !actionRevision) return { body: { status: "approved" } };
  if (member) throw new SignupError(409, "You already have a membership or waitlist place. Ask a group manager before changing it.");
  const full = await signupFull(client, group, form);
  if (actionRevision && actionRevision !== signupRevision(group, person, form, policy.revision, full)) throw new SignupError(409, stale);
  if (!actionRevision && full) throw new SignupError(409, "Immediate admission is unavailable. Submit a regular request for review.");
  const birthDate = policy.publicRequired ? await connectedBirthDate(client, departmentId, actorId, person.id) : undefined;
  const evidence = capturePublicConsent(policy, {
    consentRevision: body.consentRevision, consentAccepted: body.consentAccepted, birthDate,
  }, await consentCivilDate(client, departmentId), "group-form");
  const pending = await client.query(
    `SELECT 1 FROM group_join_requests WHERE group_id=$1 AND department_id=$2 AND status='pending'
       AND (lower(email)=$3 OR contact_id=$4)`, [group.id, departmentId, person.email, person.id]);
  if (pending.rowCount) throw new SignupError(409, "An application is already awaiting review.");
  const admitted = Boolean(direct && !full);
  await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [actorId]);
  if (admitted) {
    const defaultTypeRole = await readAssignableGroupTypeRole(client, departmentId, group.id);
    const inserted = await client.query(
      `INSERT INTO group_members(group_id,contact_id,role,status,joined_on)
       VALUES($1,$2,'Member','active',CURRENT_DATE) ON CONFLICT(group_id,contact_id) DO NOTHING RETURNING contact_id`,
      [group.id, person.id]);
    if (!inserted.rowCount) throw new SignupError(409, stale);
    if (defaultTypeRole) await replaceGroupMemberTypeRoles(client, departmentId, group.id,
      [{ contactId: person.id, groupTypeRoleId: defaultTypeRole.id }]);
  }
  const status = admitted ? "approved" : "pending";
  await client.query(
    `INSERT INTO group_join_requests(id,department_id,group_id,first_name,last_name,email,status,contact_id,answer_snapshot,reviewed_at,consent_evidence)
     VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,CASE WHEN $7='approved' THEN now() END,$10::jsonb)`,
    [randomUUID(), departmentId, group.id, person.first_name, person.last_name, person.email, status, person.id,
      JSON.stringify(captured.saved), evidence ? JSON.stringify(evidence) : null]);
  if (evidence) await recordPrivacyConsent(client, {departmentId,contactId:person.id,source:"group-signup",actorUserId:actorId,evidence});
  return { status: 201, body: { status }, action: admitted ? "connected-member-admitted" : "join-requested" };
}

async function leaveGroup(client: PoolClient, actor: string, group: Row, person: Person, expected: string) {
  if (!group.can_leave || leaveRevision(group, person.id) !== expected) throw new SignupError(409, stale);
  await client.query("SELECT set_config('smart_church.actor_id',$1,true)", [actor]);
  if (group.pending_id) {
    const withdrawn = await client.query(
      `UPDATE group_join_requests SET status='withdrawn',withdrawn_at=now()
        WHERE id=$1 AND department_id=$2 AND group_id=$3 AND contact_id=$4 AND status='pending'`,
      [group.pending_id, group.department_id, group.id, person.id]);
    if (!withdrawn.rowCount) throw new SignupError(409, stale);
    return { body: { status: "withdrawn" }, action: "join-withdrawn" };
  }
  // Leave the historical application, attendance and membership audit intact.
  // Vacancies follow the existing manager-controlled waitlist promotion workflow.
  const removed = await client.query(
    "DELETE FROM group_members WHERE group_id=$1 AND contact_id=$2 AND xmin::text=$3",
    [group.id, person.id, group.membership_revision]);
  if (!removed.rowCount) throw new SignupError(409, stale);
  return { body: { status: "left" }, action: "member-left" };
}

type Result = { status?: number; body: unknown; action?: string };
type Run = (client: PoolClient, departmentId: string, actorId: string, person: Person | null, group?: Group) => Promise<Result>;

export function registerOpenGroups(routes: FastifyInstance, context: ModuleServerContext, department: GroupCatalogDepartment) {
  async function operate(request: FastifyRequest, reply: FastifyReply, write: boolean, run: Run, target?: { id: string } | { token: string }) {
    reply.header("Cache-Control", "private, no-store");
    if (!context.pool || !context.isDatabaseReady()) return reply.code(503).send({ error: "Group registration is temporarily unavailable." });
    if (request.headers.authorization) return reply.code(403).send({ error: "Use a personal browser session to join this group." });
    const viaToken = target && "token" in target;
    if (viaToken) {
      if (!context.authenticate) return reply.code(503).send({ error: "Group registration is temporarily unavailable." });
      if (!await context.authenticate(request, reply)) return reply;
    }
    const location = viaToken ? null : await department(request, reply);
    if ((!viaToken && !location) || (write && !context.validateMutation(request, reply))) return reply;
    const actor = request.authenticatedUser;
    if (!actor || actor.isServiceUser || (viaToken && !actor.email)) return reply.code(403).send({ error: "Use your personal account to access groups." });
    const client = await context.pool.connect();
    try {
      await client.query(write ? "BEGIN" : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      let group: Group | undefined;
      if (write && target) {
        group = (await client.query<Group>(
          `SELECT id,department_id,public_signup_token FROM church_groups
            WHERE public_signup_enabled AND public_signup_token IS NOT NULL AND status='active' AND source_system IS NULL
              AND ${"token" in target ? "public_signup_token=$1" : "id=$1 AND department_id=$2"} FOR UPDATE`,
          "token" in target ? [target.token] : [target.id,location])).rows[0];
        if (!group) throw new SignupError(404, "Registration is closed for this group.");
        if (!await context.lockDepartmentForWrite(client, group.department_id)) throw new SignupError(423, "This group's location is read-only.");
      }
      const departmentId = group?.department_id ?? location!;
      const person = await linkedPerson(client, departmentId, actor.id, write);
      if (target && !person) throw new SignupError(403, linkedRequired);
      const answer = await run(client, departmentId, actor.id, person, group);
      await client.query("COMMIT");
      if (answer.action) context.realtime.publish("core:groups:changed", departmentId, { action: answer.action });
      return reply.code(answer.status ?? 200).send(answer.body);
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      if (error instanceof PrivacyConsentError || error instanceof SignupError)
        return reply.code(error.status).send({ error: error.message, ...(error instanceof SignupError && error.code ? {code:error.code} : {}) });
      if (isRequiredGroupLeaderError(error)) return reply.code(409).send({ error: requiredGroupLeaderMessage });
      if ((error as {code?:string})?.code === "23505") return reply.code(409).send({ error: stale });
      throw error;
    } finally { client.release(); }
  }

  routes.get<{ Querystring: Filter }>("/api/groups/open", { schema: {
    querystring: { type: "object", additionalProperties: false, properties: {
      q: { type: "string", maxLength: 100 }, offset: { type: "integer", minimum: 0, maximum: 2147483647 }, mine: { type: "boolean" },
    } },
  } }, (request, reply) => operate(request, reply, false, async (client, departmentId, actor, person) => {
    const rows = await listGroups(client, departmentId, actor, person?.id ?? null, request.query);
    const groups = rows.slice(0, pageSize).map(row => ({
      id: row.id, name: row.name, description: row.description, status: row.status, canLeave: row.can_leave,
      revision: leaveRevision(row, person?.id ?? null), connectedAdmission: row.connected && !row.full, full: row.full,
    }));
    return { body: { linked: Boolean(person), groups, nextOffset: rows.length > pageSize ? (request.query.offset ?? 0) + pageSize : null } };
  }));

  routes.get<{ Params: { id: string } }>("/api/groups/:id/open-signup", { schema: {params:idParams} }, (request, reply) =>
    operate(request, reply, false, async (client, departmentId, actor, person) => {
      const [group] = await listGroups(client, departmentId, actor, person!.id, {}, request.params.id);
      if (!group) throw new SignupError(404, "This group is not available.");
      if (group.status !== "available") throw new SignupError(409, stale);
      const form = await readSignupForm(client, departmentId, group.id);
      const consent = publicConsentTerms(await readPrivacyConsentPolicy(client, departmentId));
      const full = await signupFull(client, group, form);
      return { body: { name:group.name, heading:form.policy.heading, revision:form.questions.length ? form.revision : null,
        questions: form.questions, consent, connectedAdmission:group.connected && !full, full,
        actionRevision:signupRevision(group, person!, form, consent.revision, full) } };
    }, request.params));

  routes.post<{ Params: { id: string }; Body: SignupInput & { actionRevision: string } }>("/api/groups/:id/open-signup", {
    config: { realtimeBroadcast: false },
    schema: {params:idParams, body: { type:"object", additionalProperties:false, required:["actionRevision"], properties:{
      actionRevision:revisionSchema, ...signupAnswerFields, consentAccepted:publicConsentInputProperties.consentAccepted,
      consentRevision:publicConsentInputProperties.consentRevision,
    }}},
  }, (request, reply) => operate(request, reply, true, async (client, departmentId, actor, person) => {
    const [group] = await listGroups(client, departmentId, actor, person!.id, {}, request.params.id);
    if (!group) throw new SignupError(404, "This group is not available.");
    if (group.status !== "available") throw new SignupError(409, stale);
    return submitSignup(client, actor, group, person!, request.body, request.body.actionRevision);
  }, request.params));

  routes.post<{ Params: { id: string }; Body: { revision: string; confirm: true } }>("/api/groups/:id/open-leave", {
    config: { realtimeBroadcast: false },
    schema: {params:idParams, body: { type:"object", additionalProperties:false, required:["revision","confirm"],
      properties:{revision:revisionSchema, confirm:{const:true}} }},
  }, (request, reply) => operate(request, reply, true, async (client, departmentId, actor, person) => {
    await client.query("SELECT 1 FROM group_members WHERE group_id=$1 AND contact_id=$2 FOR UPDATE", [request.params.id, person!.id]);
    await client.query(`SELECT 1 FROM group_member_type_roles assignment
      JOIN group_type_role_definitions role ON role.department_id=assignment.department_id AND role.id=assignment.group_type_role_id
      WHERE assignment.department_id=$1 AND assignment.group_id=$2 AND assignment.contact_id=$3 FOR SHARE OF assignment, role`,
      [departmentId,request.params.id,person!.id]);
    const [group] = await listGroups(client, departmentId, actor, person!.id, {}, request.params.id);
    if (!group) throw new SignupError(404, "This group is not available.");
    return leaveGroup(client, actor, group, person!, request.body.revision);
  }, request.params));

  routes.post<{ Params: { token: string }; Body: SignupInput }>("/api/public/group-signups/:token/connected", { schema: {
    params: { type: "object", required: ["token"], properties: { token: { type: "string", format: "uuid" } } },
    body: { type: "object", additionalProperties: false, properties: { ...signupAnswerFields, ...publicConsentInputProperties } },
  } }, (request, reply) => operate(request, reply, true,
    (client, _departmentId, actor, person, group) => submitSignup(client, actor, group!, person!, request.body), request.params));
}
