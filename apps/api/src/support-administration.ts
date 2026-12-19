import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { AuthenticatedUser } from "@smart-church/contracts";
import { validatePrivacyConsentBrowserSession } from "./privacy-consent.js";

type Db = Pick<PoolClient,"query">;
type SupportContext = {
  getDatabase:()=>{pool:Pool;installationId:string}|null;
  currentBrowserUser:(request:FastifyRequest)=>Promise<AuthenticatedUser|null>;
  browserSessionHash:(request:FastifyRequest)=>string|null;
  validateMutation:(request:FastifyRequest,reply:FastifyReply)=>boolean;
  reauthenticate:(request:FastifyRequest,reply:FastifyReply,user:AuthenticatedUser,password:string,code:string|undefined,sessionHash:string)=>Promise<{passwordHash:string;mfaRevision:number}|null>;
  disconnectUser:(userId:string)=>void;
};
type SensitiveInput={expectedRevision:number;password:string;code?:string};
type Command={type:"requesters";requesterUserIds:string[]}|{type:"mode";operatorId:string;managed:boolean}|{type:"grant";operatorId:string;reason:string}|{type:"revoke";operatorId:string};
type Action="requesters_updated"|"operator_marked"|"operator_unmarked"|"access_granted"|"access_revoked";
type Account={id:string;displayName:string;username:string;email:string|null;role:"server_admin"|"user";enabled:boolean;managed:boolean;
  requesterEligible:boolean;operatorEligible:boolean;serverPermissions:string[];locations:Array<{id:string;name:string;role:string;permissions:string[];modulePermissions:Record<string,string[]>}>};
type ActorRow={id:string;role:"server_admin"|"user";password_hash:string;mfa_revision:number};
const base="/api/admin/support-access";
const maxRevision=2147483647;
const uuid={type:"string",format:"uuid"} as const;
const sensitiveProperties={expectedRevision:{type:"integer",minimum:0,maximum:maxRevision},password:{type:"string",minLength:1,maxLength:512},code:{type:"string",maxLength:64}} as const;
const sensitiveRequired=["expectedRevision","password"] as const;
const params={type:"object",required:["id"],additionalProperties:false,properties:{id:uuid}} as const;

class SupportError extends Error {
  constructor(readonly status:number,message:string){super(message);}
}

async function readRevision(db:Db,installationId:string){
  const {rows:[row]}=await db.query<{revision:number;updated_at:Date}>(
    "SELECT revision,updated_at FROM installation_support_state WHERE installation_id=$1",[installationId]);
  return {revision:row?.revision??0,updatedAt:row?.updated_at??null};
}

async function readRoster(db:Db,installationId:string){
  const {rows:[saved]}=await db.query<{requester_user_ids:string[]}>(
    "SELECT requester_user_ids FROM installation_support_requester_versions WHERE installation_id=$1 ORDER BY revision DESC LIMIT 1",[installationId]);
  if(saved)return {ids:saved.requester_user_ids,explicit:true};
  const {rows:[first]}=await db.query<{id:string}>(
    `SELECT id FROM app_users WHERE role='server_admin' AND is_enabled AND NOT is_service_user AND NOT is_demo_account AND NOT support_managed
      ORDER BY created_at,id LIMIT 1`);
  return {ids:first?[first.id]:[],explicit:false};
}

async function readAccounts(db:Db,installationId:string){
  const {rows}=await db.query<Account>(
    `SELECT account.id,account.display_name AS "displayName",account.username,account.email,account.role,account.is_enabled AS enabled,
      account.support_managed AS managed,account.server_permissions AS "serverPermissions",
      (account.is_enabled AND NOT account.support_managed AND (account.role='server_admin' OR 'server_manage'=ANY(account.server_permissions))) AS "requesterEligible",
      (account.is_enabled AND account.role='user' AND NOT ('server_manage'=ANY(account.server_permissions))
        AND EXISTS(SELECT 1 FROM department_memberships member JOIN departments location ON location.id=member.department_id
          WHERE member.user_id=account.id AND location.installation_id=$1 AND member.role='member')
        AND NOT EXISTS(SELECT 1 FROM department_memberships member JOIN departments location ON location.id=member.department_id
          WHERE member.user_id=account.id AND location.installation_id=$1 AND member.role<>'member')
        AND NOT EXISTS(SELECT 1 FROM app_users service WHERE service.is_service_user AND service.service_user_owner_id=account.id)
      ) AS "operatorEligible",
      COALESCE((SELECT jsonb_agg(jsonb_build_object('id',location.id,'name',location.name,'role',member.role,
        'permissions',member.permissions,'modulePermissions',member.module_permissions) ORDER BY location.name,location.id)
        FROM department_memberships member JOIN departments location ON location.id=member.department_id
        WHERE member.user_id=account.id AND location.installation_id=$1),'[]'::jsonb) AS locations
      FROM app_users account WHERE NOT account.is_service_user AND NOT account.is_demo_account
      ORDER BY lower(account.display_name),account.id`,[installationId]);
  return rows;
}

async function readSettings(db:Db,installationId:string,actorId:string){
  const state=await readRevision(db,installationId);
  const roster=await readRoster(db,installationId);
  const accounts=await readAccounts(db,installationId);
  const actor=accounts.find(row=>row.id===actorId&&row.requesterEligible);
  const {rows:grants}=await db.query(
    `SELECT DISTINCT ON (grant_row.operator_user_id) grant_row.id,grant_row.operator_user_id AS "operatorId",
      grant_row.reason,grant_row.created_at AS "createdAt",grant_row.expires_at AS "expiresAt",grant_row.revoked_at AS "revokedAt",
      (grant_row.revoked_at IS NULL AND grant_row.expires_at>clock_timestamp() AND account.support_managed) AS active,
      creator.display_name AS "grantedBy",revoker.display_name AS "revokedBy"
      FROM installation_support_access_grants grant_row JOIN app_users account ON account.id=grant_row.operator_user_id
      LEFT JOIN app_users creator ON creator.id=grant_row.granted_by_user_id LEFT JOIN app_users revoker ON revoker.id=grant_row.revoked_by_user_id
      WHERE grant_row.installation_id=$1 ORDER BY grant_row.operator_user_id,grant_row.created_at DESC,grant_row.id DESC`,[installationId]);
  const {rows:audit}=await db.query(
    `SELECT log.id,log.revision,log.action,log.actor_user_id AS "actorId",actor.display_name AS "actorName",
      log.operator_user_id AS "operatorId",operator.display_name AS "operatorName",log.grant_id AS "grantId",
      log.detail,log.occurred_at AS "occurredAt" FROM installation_support_access_audit log
      LEFT JOIN app_users actor ON actor.id=log.actor_user_id LEFT JOIN app_users operator ON operator.id=log.operator_user_id
      WHERE log.installation_id=$1 ORDER BY log.occurred_at DESC,log.id DESC LIMIT 100`,[installationId]);
  return {...state,requesterIds:roster.ids,rosterExplicit:roster.explicit,accounts,grants,audit,
    canEditRoster:actor?.role==="server_admin",canMarkOperator:actor?.role==="server_admin",canGrant:Boolean(actor&&roster.ids.includes(actor.id))};
}

async function invalidateOperator(db:Db,operatorId:string,actorId:string){
  await db.query("DELETE FROM auth_sessions WHERE user_id=$1",[operatorId]);
  await db.query("DELETE FROM auth_mfa_pending WHERE user_id=$1",[operatorId]);
  await db.query("UPDATE app_users SET api_key_hash=NULL WHERE id=$1",[operatorId]);
  await db.query("UPDATE account_setup_invitations SET revoked_at=clock_timestamp(),revoked_by=$2 WHERE user_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL",[operatorId,actorId]);
}

async function revokeActive(db:Db,installationId:string,operatorId:string,actorId:string){
  const {rows}=await db.query<{id:string}>(
    `UPDATE installation_support_access_grants SET revoked_at=clock_timestamp(),revoked_by_user_id=$3
       WHERE installation_id=$1 AND operator_user_id=$2 AND revoked_at IS NULL AND expires_at>clock_timestamp() RETURNING id`,
    [installationId,operatorId,actorId],
  );
  return rows.map(row=>row.id);
}

async function audit(db:Db,installationId:string,revision:number,action:Action,actorId:string,operatorId:string|null,grantId:string|null,detail:object){
  await db.query(
    `INSERT INTO installation_support_access_audit(id,installation_id,revision,action,actor_user_id,operator_user_id,grant_id,detail)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[randomUUID(),installationId,revision,action,actorId,operatorId,grantId,JSON.stringify(detail)],
  );
}

async function bumpRevision(db:Db,installationId:string,revision:number){
  if(revision>=maxRevision)throw new SupportError(409,"Support settings cannot be revised further.");
  const next=revision+1;
  await db.query(
    `INSERT INTO installation_support_state(installation_id,revision) VALUES($1,$2)
      ON CONFLICT(installation_id) DO UPDATE SET revision=EXCLUDED.revision,updated_at=clock_timestamp()`,[installationId,next]);
  return next;
}

function sanitizeReason(value:string){
  const reason=value.trim();
  if(/[^\P{Cc}\n\t]/u.test(reason))throw new SupportError(400,"Enter a valid support access reason.");
  return reason;
}

async function applyCommand(client:PoolClient,installationId:string,actor:ActorRow,current:Awaited<ReturnType<typeof readSettings>>,command:Command){
  if(command.type==="requesters"){
    if(actor.role!=="server_admin")throw new SupportError(403,"Only a Server Administrator can edit the authorized requester roster.");
    const ids=command.requesterUserIds.map(id=>id.toLowerCase()).sort();
    if(!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!current.accounts.some(account=>account.id===id&&account.requesterEligible))){
      throw new SupportError(400,"Choose at least one distinct enabled personal server administrator or server manager.");
    }
    if(current.rosterExplicit&&JSON.stringify([...current.requesterIds].sort())===JSON.stringify(ids))return null;
    const revision=await bumpRevision(client,installationId,current.revision);
    await client.query(
      "INSERT INTO installation_support_requester_versions(installation_id,revision,requester_user_ids,actor_user_id) VALUES($1,$2,$3::uuid[],$4)",
      [installationId,revision,ids,actor.id]);
    await audit(client,installationId,revision,"requesters_updated",actor.id,null,null,{requesterCount:ids.length});
    return null;
  }
  const operatorId=command.operatorId.toLowerCase();
  const operator=current.accounts.find(account=>account.id===operatorId);
  if(!operator)throw new SupportError(404,"The support operator account was not found.");
  if(command.type==="mode"){
    if(actor.role!=="server_admin")throw new SupportError(403,"Only a Server Administrator can mark or unmark a support operator.");
    if(command.managed&&!operator.operatorEligible)throw new SupportError(400,"Choose an enabled ordinary personal account with member-only location grants and no service-account ownership.");
    if(operator.managed===command.managed)return null;
    const revision=await bumpRevision(client,installationId,current.revision);
    await revokeActive(client,installationId,operatorId,actor.id);
    await client.query("UPDATE app_users SET support_managed=$2 WHERE id=$1",[operatorId,command.managed]);
    await invalidateOperator(client,operatorId,actor.id);
    await audit(client,installationId,revision,command.managed?"operator_marked":"operator_unmarked",actor.id,operatorId,null,{});
    return operatorId;
  }
  if(!current.canGrant)throw new SupportError(403,"Only an authorized support requester can grant or revoke support access.");
  if(!operator.managed)throw new SupportError(400,"Mark the account as a support operator first.");
  if(command.type==="grant"&&!operator.operatorEligible)throw new SupportError(400,"This support operator no longer has eligible personal member-only location grants.");
  if(command.type==="revoke"){
    const revoked=await revokeActive(client,installationId,operatorId,actor.id);
    if(!revoked.length)return null;
    const revision=await bumpRevision(client,installationId,current.revision);
    await invalidateOperator(client,operatorId,actor.id);
    for(const id of revoked)await audit(client,installationId,revision,"access_revoked",actor.id,operatorId,id,{});
    return operatorId;
  }
  const reason=sanitizeReason(command.reason);
  const revision=await bumpRevision(client,installationId,current.revision);
  const revoked=await revokeActive(client,installationId,operatorId,actor.id);
  const grantId=randomUUID();
  await client.query(
    `WITH stamp AS (SELECT clock_timestamp() AS created)
      INSERT INTO installation_support_access_grants(id,installation_id,operator_user_id,granted_by_user_id,reason,created_at,expires_at)
      SELECT $1,$2,$3,$4,$5,stamp.created,stamp.created+interval '168 hours' FROM stamp`,
    [grantId,installationId,operatorId,actor.id,reason],
  );
  await invalidateOperator(client,operatorId,actor.id);
  for(const id of revoked)await audit(client,installationId,revision,"access_revoked",actor.id,operatorId,id,{renewed:true});
  await audit(client,installationId,revision,"access_granted",actor.id,operatorId,grantId,{reason});
  return operatorId;
}

export function registerSupportAdministrationRoutes(app:FastifyInstance,context:SupportContext){
  async function browserAdmin(request:FastifyRequest,reply:FastifyReply){
    reply.header("Cache-Control","private, no-store");
    const db=context.getDatabase(),hash=context.browserSessionHash(request);
    if(!db){reply.code(503).send({error:"Support administration is unavailable."});return null;}
    const user=hash?await context.currentBrowserUser(request):null;
    if(!user||!hash||user.isServiceUser||user.mustChangePassword||!(user.role==="server_admin"||user.serverPermissions.includes("server_manage"))){
      reply.code(403).send({error:"A current administrator browser session is required."});return null;
    }
    return {...db,user,hash};
  }

  app.get(base,async(request,reply)=>{
    const state=await browserAdmin(request,reply);if(!state)return reply;
    const client=await state.pool.connect();
    try{
      // Support changes take an exclusive installation lock. A shared lock gives this read a consistent
      // roster and grant revision without serialization conflicts from concurrent browser session touches.
      await client.query("BEGIN");
      if(!(await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR SHARE",[state.installationId])).rowCount){
        await client.query("ROLLBACK");return reply.code(409).send({error:"The installation changed. Reload before saving."});
      }
      if(!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
        await client.query("ROLLBACK");return reply.code(403).send({error:"A current administrator browser session is required."});
      }
      const settings=await readSettings(client,state.installationId,state.user.id);
      await client.query("COMMIT");return settings;
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  });

  async function mutate(request:FastifyRequest,reply:FastifyReply,input:SensitiveInput,command:Command){
    const state=await browserAdmin(request,reply);if(!state||!context.validateMutation(request,reply))return reply;
    const initial=await readSettings(state.pool,state.installationId,state.user.id);
    if((command.type==="requesters"&&!initial.canEditRoster)||(command.type==="mode"&&!initial.canMarkOperator)
      ||((command.type==="grant"||command.type==="revoke")&&!initial.canGrant)){
      return reply.code(403).send({error:"You do not have authority for this support administration action."});
    }
    if(initial.revision!==input.expectedRevision)return reply.code(409).send({error:"Support settings changed. Reload before saving."});
    const verified=await context.reauthenticate(request,reply,state.user,input.password,input.code,state.hash);
    if(!verified)return reply;
    const client=await state.pool.connect();
    try{
      await client.query("BEGIN");
      if(!(await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[state.installationId])).rowCount){
        throw new SupportError(409,"The installation changed. Reload before saving.");
      }
      const lockIds=[state.user.id,...(command.type==="requesters"?command.requesterUserIds:[command.operatorId])];
      const {rows:accounts}=await client.query<ActorRow>(
        "SELECT id,role,password_hash,mfa_revision FROM app_users WHERE id=ANY($1::uuid[]) ORDER BY id FOR UPDATE",[lockIds]);
      const actor=accounts.find(row=>row.id===state.user.id);
      if(!actor||actor.password_hash!==verified.passwordHash||actor.mfa_revision!==verified.mfaRevision
        ||!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
        throw new SupportError(403,"Your administrator session changed. Sign in again.");
      }
      const current=await readSettings(client,state.installationId,actor.id);
      if(current.revision!==input.expectedRevision)throw new SupportError(409,"Support settings changed. Reload before saving.");
      const changedOperator=await applyCommand(client,state.installationId,actor,current,command);
      const next=await readSettings(client,state.installationId,actor.id);
      await client.query("COMMIT");
      if(changedOperator)context.disconnectUser(changedOperator);
      return next;
    }catch(error){
      await client.query("ROLLBACK");
      if(error instanceof SupportError)return reply.code(error.status).send({error:error.message});
      throw error;
    }finally{client.release();}
  }

  app.put<{Body:SensitiveInput&{requesterUserIds:string[]}}>(base+"/requesters",{schema:{body:{type:"object",additionalProperties:false,
    required:[...sensitiveRequired,"requesterUserIds"],properties:{...sensitiveProperties,requesterUserIds:{type:"array",items:uuid,minItems:1,maxItems:50,uniqueItems:true}}}}},
    (request,reply)=>mutate(request,reply,request.body,{type:"requesters",requesterUserIds:request.body.requesterUserIds}));
  app.put<{Params:{id:string};Body:SensitiveInput&{managed:boolean}}>(base+"/operators/:id",{schema:{params,body:{type:"object",additionalProperties:false,
    required:[...sensitiveRequired,"managed"],properties:{...sensitiveProperties,managed:{type:"boolean"}}}}},
    (request,reply)=>mutate(request,reply,request.body,{type:"mode",operatorId:request.params.id,managed:request.body.managed}));
  app.post<{Params:{id:string};Body:SensitiveInput&{reason:string}}>(base+"/operators/:id/grants",{schema:{params,body:{type:"object",additionalProperties:false,
    required:[...sensitiveRequired,"reason"],properties:{...sensitiveProperties,reason:{type:"string",maxLength:1000}}}}},
    (request,reply)=>mutate(request,reply,request.body,{type:"grant",operatorId:request.params.id,reason:request.body.reason}));
  app.post<{Params:{id:string};Body:SensitiveInput}>(base+"/operators/:id/revoke",{schema:{params,body:{type:"object",additionalProperties:false,
    required:[...sensitiveRequired],properties:sensitiveProperties}}},
    (request,reply)=>mutate(request,reply,request.body,{type:"revoke",operatorId:request.params.id}));
}
