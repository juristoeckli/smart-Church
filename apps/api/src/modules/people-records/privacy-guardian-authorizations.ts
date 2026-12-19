import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { PoolClient } from "pg";
import { randomUUID } from "node:crypto";
import type { ModuleServerContext } from "../module-sdk.js";
import { consentCivilDate, privacyConsentAge, readPrivacyConsentPolicy, PrivacyConsentError } from "../../privacy-consent.js";
import { canManagePeopleFields } from "./field-privacy.js";

type Resolver = (request: FastifyRequest, reply: FastifyReply, write?: boolean) => Promise<string | null>;
type Authorization = {
  department_id: string; child_contact_id: string; guardian_user_id: string; revision: number; active: boolean;
  guardian_display_name: string; actor_user_id: string | null; reason: string; updated_at: Date;
};
const pageSize = 25;
const maxRevision = 2147483647;
const uuid = { type: "string", format: "uuid" } as const;
const route = "/api/people-records/:contactId/privacy-guardians";

export function canManagePrivacyGuardians(request: FastifyRequest) {
  const actor = request.authenticatedUser;
  return Boolean(actor && !actor.isServiceUser && canManagePeopleFields(request)
    && (actor.role === "server_admin" || actor.serverPermissions.includes("server_manage")));
}

async function childEligibility(client: PoolClient, departmentId: string, contactId: string, minimumAge: number, today: string, lock = false) {
  const { rows: [contact] } = await client.query<{ archived_at: Date | null }>(
    "SELECT archived_at FROM contacts WHERE department_id=$1 AND id=$2 " + (lock ? "FOR UPDATE" : "FOR SHARE"),
    [departmentId, contactId],
  );
  if (!contact) return null;
  const { rows: [date] } = await client.query<{ birthday: string }>(
    "SELECT date_value::text AS birthday FROM people_record_person_dates WHERE department_id=$1 AND contact_id=$2 AND date_kind='birth_date' FOR SHARE",
    [departmentId, contactId],
  );
  const linked = await client.query(
    "SELECT user_id FROM department_memberships WHERE department_id=$1 AND contact_id=$2 FOR SHARE",
    [departmentId, contactId],
  );
  const age = date?.birthday ? privacyConsentAge(date.birthday, today) : null;
  return { eligible: !contact.archived_at && !linked.rowCount && age !== null && age < minimumAge,
    archived: Boolean(contact.archived_at), linked: Boolean(linked.rowCount), validBirthDate: age !== null };
}

async function lockGuardian(client: PoolClient, departmentId: string, userId: string, childContactId: string, minimumAge: number, today: string) {
  const { rows: [person] } = await client.query<{ display_name: string; contact_id: string | null; birthday: string | null }>(
    `SELECT account.display_name,member.contact_id,account.birthday::text
       FROM app_users account JOIN department_memberships member ON member.user_id=account.id
       WHERE account.id=$1 AND member.department_id=$2 AND account.is_enabled AND NOT account.is_service_user AND NOT account.is_demo_account
       FOR SHARE OF account,member`, [userId, departmentId],
  );
  if (!person || person.contact_id === childContactId) return null;
  let contactBirthday: string | null = null;
  if (person.contact_id) {
    const contact = await client.query("SELECT id FROM contacts WHERE id=$1 AND department_id=$2 AND archived_at IS NULL FOR SHARE", [person.contact_id, departmentId]);
    if (!contact.rowCount) return null;
    const { rows: [date] } = await client.query<{ birthday: string }>(
      "SELECT date_value::text AS birthday FROM people_record_person_dates WHERE department_id=$1 AND contact_id=$2 AND date_kind='birth_date' FOR SHARE",
      [departmentId, person.contact_id],
    );
    contactBirthday = date?.birthday ?? null;
  }
  if (person.birthday && contactBirthday && person.birthday !== contactBirthday) return null;
  const birthDate = person.birthday ?? contactBirthday;
  const age = birthDate ? privacyConsentAge(birthDate, today) : null;
  return age !== null && age >= Math.max(18, minimumAge) ? person : null;
}

async function appendHistory(client: PoolClient, row: Authorization, originalChildId = row.child_contact_id) {
  await client.query(
    `INSERT INTO privacy_consent_guardian_authorization_history(
      id,department_id,child_contact_id,original_child_contact_id,guardian_user_id,revision,active,
      guardian_display_name,actor_user_id,reason,recorded_at
    ) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [randomUUID(),row.department_id,row.child_contact_id,originalChildId,row.guardian_user_id,row.revision,row.active,
      row.guardian_display_name,row.actor_user_id,row.reason,row.updated_at],
  );
}

type Query = { candidateQuery?: string; candidateOffset?: number; historyOffset?: number };
async function readAuthorizationPage(client: PoolClient, departmentId: string, contactId: string, minimumAge: number, today: string, query: Query) {
  const child = await childEligibility(client, departmentId, contactId, minimumAge, today);
  if (!child) return null;
  const authorizations = await client.query(
    `SELECT guardian_user_id AS "guardianUserId",guardian_display_name AS "guardianName",revision,active,reason,
            updated_at AS "updatedAt",actor_user_id AS "actorUserId"
       FROM privacy_consent_guardian_authorizations
       WHERE department_id=$1 AND child_contact_id=$2
       ORDER BY active DESC,lower(guardian_display_name),guardian_user_id`,
    [departmentId, contactId],
  );
  const history = await client.query(
    `SELECT history.id,history.guardian_user_id AS "guardianUserId",history.guardian_display_name AS "guardianName",
            history.original_child_contact_id AS "originalChildContactId",history.revision,history.active,history.reason,
            history.recorded_at AS "recordedAt",history.actor_user_id AS "actorUserId",actor.display_name AS "actorName",
            count(*) OVER()::integer AS total
       FROM privacy_consent_guardian_authorization_history history LEFT JOIN app_users actor ON actor.id=history.actor_user_id
       WHERE history.department_id=$1 AND history.child_contact_id=$2
       ORDER BY history.recorded_at DESC,history.id DESC LIMIT $3 OFFSET $4`,
    [departmentId, contactId, pageSize, query.historyOffset ?? 0],
  );
  const candidateQuery = (query.candidateQuery ?? "").trim();
  const candidates = child.eligible ? await client.query(
    `SELECT account.id AS "guardianUserId",account.display_name AS "guardianName",account.username,
            count(*) OVER()::integer AS total
       FROM department_memberships member JOIN app_users account ON account.id=member.user_id
       LEFT JOIN contacts contact ON contact.id=member.contact_id AND contact.department_id=member.department_id
       LEFT JOIN people_record_person_dates date ON date.department_id=member.department_id AND date.contact_id=member.contact_id AND date.date_kind='birth_date'
       WHERE member.department_id=$1 AND account.is_enabled AND NOT account.is_service_user AND NOT account.is_demo_account
         AND (member.contact_id IS NULL OR (contact.id IS NOT NULL AND contact.archived_at IS NULL AND contact.id<>$2))
         AND (account.birthday IS NULL OR date.date_value IS NULL OR account.birthday=date.date_value)
         AND coalesce(account.birthday,date.date_value) <= ($3::date-make_interval(years=>$4::integer))::date
         AND coalesce(account.birthday,date.date_value) > ($3::date-make_interval(years=>151))::date
         AND ($5='' OR strpos(lower(account.display_name),lower($5))>0 OR strpos(lower(account.username),lower($5))>0)
         AND NOT EXISTS (SELECT 1 FROM privacy_consent_guardian_authorizations current
               WHERE current.department_id=$1 AND current.child_contact_id=$2 AND current.guardian_user_id=account.id AND current.active)
       ORDER BY lower(account.display_name),account.id LIMIT $6 OFFSET $7`,
    [departmentId, contactId, today, Math.max(18, minimumAge), candidateQuery, pageSize, query.candidateOffset ?? 0],
  ) : { rows: [] };
  return {
    canAuthorize: child.eligible, archived: child.archived, linked: child.linked, validBirthDate: child.validBirthDate,
    authorizations: authorizations.rows,
    candidates: candidates.rows.map(({ total: _total, ...row }) => row), candidateTotal: candidates.rows[0]?.total ?? 0,
    history: history.rows.map(({ total: _total, ...row }) => row), historyTotal: history.rows[0]?.total ?? 0,
    pageSize,
  };
}

const params = { type: "object", additionalProperties: false, required: ["contactId"], properties: { contactId: uuid } } as const;
const querySchema = { type: "object", additionalProperties: false, properties: {
  candidateQuery: { type: "string", maxLength: 100 },
  candidateOffset: { type: "integer", minimum: 0, maximum: 100000 },
  historyOffset: { type: "integer", minimum: 0, maximum: 100000 },
} } as const;

export function registerPrivacyGuardianRoutes(routes: FastifyInstance, context: ModuleServerContext, department: Resolver) {
  async function authorize(request: FastifyRequest, reply: FastifyReply, mutation: boolean) {
    reply.header("Cache-Control", "private, no-store");
    const departmentId = await department(request, reply, true);
    if (!departmentId) return null;
    if (!canManagePrivacyGuardians(request)) {
      reply.code(403).send({ error: "Server and People management access are required." }); return null;
    }
    if (mutation && !context.validateMutation(request, reply)) return null;
    return departmentId;
  }

  routes.get<{ Params: {contactId:string}; Querystring: Query }>(route, {schema: {params,querystring:querySchema}}, async (request,reply) => {
    const departmentId = await authorize(request,reply,false);
    if (!departmentId) return reply;
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      const policy = await readPrivacyConsentPolicy(client, departmentId, true);
      if (!await context.validateAccountSecuritySession?.(request,client,departmentId,"people_manage")) {
        await client.query("ROLLBACK"); return reply.code(403).send({ error: "A current server and People management session is required." });
      }
      const result = await readAuthorizationPage(client,departmentId,request.params.contactId,policy.minimumAge,await consentCivilDate(client,departmentId),request.query);
      await client.query("COMMIT");
      return result ?? reply.code(404).send({error:"Person not found at this location."});
    } catch (error) {
      await client.query("ROLLBACK").catch(()=>undefined);
      if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message});
      throw error;
    } finally { client.release(); }
  });

  routes.put<{ Params: {contactId:string; guardianUserId:string}; Body: {expectedRevision:number;active:boolean;verified?:boolean} }>(route+"/:guardianUserId", {
    schema: {params:{type:"object",additionalProperties:false,required:["contactId","guardianUserId"],properties:{contactId:uuid,guardianUserId:uuid}},
      body:{type:"object",additionalProperties:false,required:["expectedRevision","active"],properties:{
        expectedRevision:{type:"integer",minimum:0,maximum:maxRevision},active:{type:"boolean"},verified:{type:"boolean"},
      }}},
  },async (request,reply) => {
    const departmentId = await authorize(request,reply,true);
    if (!departmentId) return reply;
    const {contactId,guardianUserId} = request.params;
    const {expectedRevision,active,verified} = request.body;
    if (active && verified !== true) return reply.code(400).send({error:"Confirm that you verified the guardian's authorization."});
    const client = await context.pool!.connect();
    try {
      await client.query("BEGIN");
      if (!await context.lockDepartmentForWrite(client,departmentId)) { await client.query("ROLLBACK"); return reply.code(423).send({error:"This location is read-only."}); }
      const policy = await readPrivacyConsentPolicy(client,departmentId,true);
      if (!await context.validateAccountSecuritySession?.(request,client,departmentId,"people_manage")) {
        await client.query("ROLLBACK"); return reply.code(403).send({error:"A current server and People management session is required."});
      }
      const today = await consentCivilDate(client,departmentId);
      // Acquire the guardian membership before the child row. Membership removal
      // uses an audit trigger and cannot race an authorization into existence.
      const guardian = active ? await lockGuardian(client,departmentId,guardianUserId,contactId,policy.minimumAge,today) : null;
      const child = await childEligibility(client,departmentId,contactId,policy.minimumAge,today,true);
      if (!child) {await client.query("ROLLBACK");return reply.code(404).send({error:"Person not found at this location."});}
      const { rows: [previous] } = await client.query<Authorization>(
        "SELECT * FROM privacy_consent_guardian_authorizations WHERE department_id=$1 AND child_contact_id=$2 AND guardian_user_id=$3 FOR UPDATE",
        [departmentId,contactId,guardianUserId],
      );
      if ((previous?.revision ?? 0)!==expectedRevision || expectedRevision===maxRevision) {
        await client.query("ROLLBACK");return reply.code(409).send({error:"The guardian authorization changed. Reload before saving."});
      }
      if (active && (!child.eligible || !guardian)) {
        await client.query("ROLLBACK");return reply.code(400).send({error:"Choose an active unlinked minor with a valid birth date and an eligible guardian account at this location."});
      }
      if (!active && !previous) {await client.query("ROLLBACK");return reply.code(404).send({error:"Guardian authorization not found."});}
      if (previous?.active===active) {await client.query("COMMIT");return {ok:true,revision:previous.revision};}
      const { rows: [saved] } = await client.query<Authorization>(
        `INSERT INTO privacy_consent_guardian_authorizations(department_id,child_contact_id,guardian_user_id,revision,active,guardian_display_name,actor_user_id,reason)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT(department_id,child_contact_id,guardian_user_id) DO UPDATE SET
           revision=EXCLUDED.revision,active=EXCLUDED.active,guardian_display_name=EXCLUDED.guardian_display_name,
           actor_user_id=EXCLUDED.actor_user_id,reason=EXCLUDED.reason,updated_at=clock_timestamp()
         RETURNING *`,
        [departmentId,contactId,guardianUserId,expectedRevision+1,active,guardian?.display_name??previous!.guardian_display_name,
          request.authenticatedUser!.id,active?"verified":"revoked"],
      );
      if (!saved) throw new Error("Guardian authorization could not be saved.");
      await appendHistory(client,saved);
      await client.query("COMMIT");
      context.realtime.publish("people-records:changed",departmentId,{contactId});
      context.realtime.publish("privacy-consent:guardians-changed",departmentId);
      return {ok:true,revision:saved.revision};
    } catch(error) {
      await client.query("ROLLBACK").catch(()=>undefined);
      if (error instanceof PrivacyConsentError) return reply.code(error.status).send({error:error.message});
      throw error;
    } finally { client.release(); }
  });
}

/** Reparent unique authorizations and preserve both audit histories during a People merge. */
export async function mergePrivacyGuardianAuthorizations(client: PoolClient, departmentId: string, keeperId: string, sourceId: string, actorUserId: string) {
  const { rows: duplicates } = await client.query<{ source_revision: number; keeper_revision: number; guardian_user_id: string }>(
    `SELECT source.revision AS source_revision,keeper.revision AS keeper_revision,source.guardian_user_id
       FROM privacy_consent_guardian_authorizations source JOIN privacy_consent_guardian_authorizations keeper
         ON keeper.department_id=source.department_id AND keeper.guardian_user_id=source.guardian_user_id
       WHERE source.department_id=$1 AND source.child_contact_id=$2 AND keeper.child_contact_id=$3
       FOR UPDATE OF source,keeper`,
    [departmentId,sourceId,keeperId],
  );
  if (duplicates.some(row=>Math.max(row.source_revision,row.keeper_revision)>=maxRevision)) return false;
  for (const duplicate of duplicates) {
    const { rows: [merged] } = await client.query<Authorization>(
      `UPDATE privacy_consent_guardian_authorizations keeper
         SET active=keeper.active AND source.active, revision=GREATEST(keeper.revision,source.revision)+1,
             actor_user_id=$4,reason='merged',updated_at=clock_timestamp()
        FROM privacy_consent_guardian_authorizations source
        WHERE keeper.department_id=$1 AND keeper.child_contact_id=$2 AND source.child_contact_id=$3
          AND keeper.guardian_user_id=$5 AND source.guardian_user_id=keeper.guardian_user_id AND source.department_id=keeper.department_id
        RETURNING keeper.*`,
      [departmentId,keeperId,sourceId,actorUserId,duplicate.guardian_user_id],
    );
    if (!merged) return false;
    await appendHistory(client,merged);
    await client.query("DELETE FROM privacy_consent_guardian_authorizations WHERE department_id=$1 AND child_contact_id=$2 AND guardian_user_id=$3",
      [departmentId,sourceId,duplicate.guardian_user_id]);
  }
  // The generic contact FK reparenting moves all non-conflicting current rows
  // and history rows. The original child ID remains as provenance.
  return true;
}
