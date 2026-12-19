import {createHash,randomUUID} from "node:crypto";
import type {FastifyInstance,FastifyReply,FastifyRequest} from "fastify";
import type {AuthenticatedUser} from "@smart-church/contracts";
import type {Pool,PoolClient} from "pg";
import type {ModuleServerContext} from "../module-sdk.js";
import {validatePrivacyConsentBrowserSession} from "../../privacy-consent.js";
import {EmailDeliveryError} from "./service.js";

type Db=Pick<PoolClient,"query">;
type Settings={enabled:boolean;revision:number;updatedAt:string|null};
type Context={
  getDatabase:()=>{pool:Pool;installationId:string}|null;
  currentBrowserUser:(request:FastifyRequest)=>Promise<AuthenticatedUser|null>;
  browserSessionHash:(request:FastifyRequest)=>string|null;
  validateMutation:(request:FastifyRequest,reply:FastifyReply)=>boolean;
};
type Subject={departmentId:string;contactId?:string;userId?:string;email:string|null};
const normalizedEmail=(value:string|null|undefined)=>value?.trim().toLowerCase()??"";
const emailHash=(value:string)=>createHash("sha256").update(value).digest("hex");
const demo=()=>process.env.SMART_CHURCH_DEMO_MODE==="1";
function validEmail(value:string){return value.length<=254&&/^[^\s<>@]+@[^\s<>@]+\.[^\s<>@]+$/.test(value);}

async function readSettings(db:Db,installationId:string):Promise<Settings>{
  const {rows:[row]}=await db.query<{enabled:boolean;revision:number;updated_at:Date}>(
    "SELECT enabled,revision,updated_at FROM installation_privacy_notice_settings WHERE installation_id=$1",[installationId]);
  return row?{enabled:row.enabled,revision:row.revision,updatedAt:row.updated_at.toISOString()}:{enabled:false,revision:0,updatedAt:null};
}

/** Called exclusively inside the native subject creation transaction. */
export async function enqueuePrivacyNotice(db:Db,{departmentId,contactId,userId,email}:Subject):Promise<void>{
  const recipient=normalizedEmail(email);
  if(demo()||!validEmail(recipient)||Boolean(contactId)===Boolean(userId))return;
  await db.query(
    `INSERT INTO privacy_notice_jobs(id,department_id,contact_id,user_id,recipient_hash,policy_revision)
      SELECT $1,d.id,$3,$4,$5,s.revision FROM departments d
      JOIN installations i ON i.id=d.installation_id AND i.is_current
      JOIN installation_privacy_notice_settings s ON s.installation_id=i.id AND s.enabled
      WHERE d.id=$2 AND ($4::uuid IS NULL OR EXISTS(
        SELECT 1 FROM app_users u WHERE u.id=$4 AND NOT u.is_service_user AND NOT u.is_demo_account AND NOT u.support_managed))
      ON CONFLICT DO NOTHING`,
    [randomUUID(),departmentId,contactId??null,userId??null,emailHash(recipient)]);
}

export function registerPrivacyNoticeRoutes(app:FastifyInstance,context:Context){
  async function admin(request:FastifyRequest,reply:FastifyReply){
    reply.header("Cache-Control","no-store");
    const store=context.getDatabase(),hash=context.browserSessionHash(request);
    if(!store){reply.code(503).send({error:"Privacy notice settings are unavailable."});return null;}
    const user=hash?await context.currentBrowserUser(request):null;
    if(!hash||!user||user.isServiceUser||user.mustChangePassword||user.confidentialityRequired
        ||(user.role!=="server_admin"&&!user.serverPermissions.includes("server_manage"))){
      reply.code(403).send({error:"A current administrator browser session is required."});return null;
    }
    return {...store,hash,user};
  }
  app.get("/api/admin/privacy-notice",async(request,reply)=>{
    const state=await admin(request,reply);
    if(!state)return reply;
    return readSettings(state.pool,state.installationId);
  });
  app.put<{Body:{enabled:boolean;expectedRevision:number}}>("/api/admin/privacy-notice",{
    schema:{body:{type:"object",additionalProperties:false,required:["enabled","expectedRevision"],properties:{
      enabled:{type:"boolean"},expectedRevision:{type:"integer",minimum:0,maximum:2147483647},
    }}},
  },async(request,reply)=>{
    const state=await admin(request,reply);
    if(!state||!context.validateMutation(request,reply))return reply;
    const client=await state.pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[state.installationId]);
      if(!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
        await client.query("ROLLBACK");return reply.code(403).send({error:"A current administrator browser session is required."});
      }
      const prior=await readSettings(client,state.installationId);
      if(prior.revision!==request.body.expectedRevision){
        await client.query("ROLLBACK");return reply.code(409).send({error:"Settings changed. Reload before saving."});
      }
      if(prior.enabled!==request.body.enabled){
        if(prior.revision===2147483647){await client.query("ROLLBACK");return reply.code(409).send({error:"Settings cannot be revised further."});}
        await client.query(
          `INSERT INTO installation_privacy_notice_settings(installation_id,enabled,revision)
            VALUES($1,$2,$3) ON CONFLICT(installation_id) DO UPDATE
            SET enabled=EXCLUDED.enabled,revision=EXCLUDED.revision,updated_at=clock_timestamp()`,
          [state.installationId,request.body.enabled,prior.revision+1]);
      }
      const settings=await readSettings(client,state.installationId);
      await client.query("COMMIT");return settings;
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
  });
}

/** Keep the single notification history for a merged native person.
 * The caller has already locked the two contact rows. */
export async function mergePrivacyNoticeJobs(client:PoolClient,departmentId:string,keeperId:string,sourceId:string){
  const {rows}=await client.query<{id:string;contact_id:string;recipient_hash:string;status:string}>(
    "SELECT id,contact_id,recipient_hash,status FROM privacy_notice_jobs WHERE department_id=$1 AND contact_id=ANY($2::uuid[]) ORDER BY id FOR UPDATE",
    [departmentId,[keeperId,sourceId]]);
  const keeper=rows.find(row=>row.contact_id===keeperId),source=rows.find(row=>row.contact_id===sourceId);
  if(!source)return;
  if(!keeper){
    await client.query(`UPDATE privacy_notice_jobs SET contact_id=$2,
      status=CASE WHEN status='claimed' THEN 'uncertain' ELSE status END,
      completed_at=CASE WHEN status='claimed' THEN clock_timestamp() ELSE completed_at END WHERE id=$1`,[source.id,keeperId]);
    return;
  }
  if(keeper.status==="claimed"||(keeper.status==="pending"&&["sent","claimed","uncertain"].includes(source.status))){
    const status=keeper.status==="claimed"||source.status!=="sent"?"uncertain":keeper.recipient_hash===source.recipient_hash?"sent":"skipped";
    await client.query("UPDATE privacy_notice_jobs SET status=$2,completed_at=clock_timestamp() WHERE id=$1",[keeper.id,status]);
  }
  await client.query("DELETE FROM privacy_notice_jobs WHERE id=$1",[source.id]);
}

type Job={id:string;department_id:string;contact_id:string|null;user_id:string|null;recipient_hash:string;policy_revision:number;attempt_count:number};
function privacyUrl(){
  try{
    const url=new URL(process.env.SMART_CHURCH_WEB_ORIGIN??"");
    if(!["https:","http:"].includes(url.protocol)||url.username||url.password||url.pathname!=="/"||url.search||url.hash)return null;
    return new URL("/privacy-policy",url).href;
  }catch{return null;}
}
async function deliveryRecipient(client:PoolClient,job:Job){
  const {rows:[settings]}=await client.query<{enabled:boolean;revision:number}>(
    `SELECT s.enabled,s.revision FROM departments d JOIN installation_privacy_notice_settings s ON s.installation_id=d.installation_id
      WHERE d.id=$1 FOR SHARE OF s`,[job.department_id]);
  if(!settings?.enabled||settings.revision!==job.policy_revision||demo())return null;
  const {rows:[subject]}=job.contact_id
    ?await client.query<{email:string|null}>("SELECT email FROM contacts WHERE id=$1 AND department_id=$2 FOR SHARE",[job.contact_id,job.department_id])
    :await client.query<{email:string|null}>(`SELECT u.email FROM app_users u JOIN department_memberships m ON m.user_id=u.id
        WHERE u.id=$1 AND m.department_id=$2 AND NOT u.is_service_user AND NOT u.is_demo_account AND NOT u.support_managed FOR SHARE OF u,m`,
      [job.user_id,job.department_id]);
  const address=normalizedEmail(subject?.email);
  if(!validEmail(address)||emailHash(address)!==job.recipient_hash)return null;
  const {rows:[storage]}=await client.query<{present:boolean}>("SELECT to_regclass('public.module_notification_email_suppressions') IS NOT NULL AS present");
  if(storage?.present&&(await client.query("SELECT 1 FROM module_notification_email_suppressions WHERE email=$1",[address])).rowCount)return null;
  return address;
}
const terminal=(db:Db,id:string,status:"sent"|"skipped"|"failed"|"uncertain")=>db.query(
  "UPDATE privacy_notice_jobs SET status=$2,completed_at=clock_timestamp() WHERE id=$1 AND status='claimed'",[id,status]);
export async function deliverPrivacyNotices(context:ModuleServerContext){
  const pool=context.pool,url=privacyUrl();
  if(!pool||!context.isDatabaseReady()||demo())return;
  const {rows:[storage]}=await pool.query<{present:boolean}>("SELECT to_regclass('public.sync_site_redundancy') IS NOT NULL AS present");
  const predatesPromotion=storage?.present?`EXISTS (SELECT 1 FROM sync_site_redundancy r
    WHERE r.department_id=privacy_notice_jobs.department_id AND privacy_notice_jobs.created_at<=r.promoted_at)`:"false";
  const {rows:sites}=await pool.query<{id:string}>(
    `SELECT d.id FROM departments d JOIN installations i ON i.id=d.installation_id AND i.is_current
      WHERE EXISTS(SELECT 1 FROM privacy_notice_jobs j WHERE j.department_id=d.id AND j.status IN ('pending','claimed'))`);
  for(const site of sites){
    if(!await context.isDepartmentWritable(site.id))continue;
    // A claim committed before a crash must never be resubmitted.
    const client=await pool.connect();
    try{
      await client.query("BEGIN");
      if(!await context.lockDepartmentForWrite(client,site.id)){await client.query("ROLLBACK");continue;}
      await client.query(`UPDATE privacy_notice_jobs SET status='uncertain',completed_at=clock_timestamp()
        WHERE department_id=$1 AND ((status='claimed' AND claimed_at<clock_timestamp()-interval '15 minutes')
        OR (status IN ('pending','claimed') AND ${predatesPromotion}))`,[site.id]);
      await client.query(`UPDATE privacy_notice_jobs j SET status='skipped',completed_at=clock_timestamp()
        WHERE j.department_id=$1 AND j.status='pending' AND NOT EXISTS(
          SELECT 1 FROM departments d JOIN installation_privacy_notice_settings s ON s.installation_id=d.installation_id
          WHERE d.id=j.department_id AND s.enabled AND s.revision=j.policy_revision)`,[site.id]);
      await client.query("COMMIT");
    }catch(error){await client.query("ROLLBACK");throw error;}finally{client.release();}
    if(!url||!await context.email.isConfigured(site.id))continue;
    for(let processed=0;processed<20;processed++){
      const sender=await pool.connect();
      try{
        await sender.query("BEGIN");
        if(!await context.lockDepartmentForWrite(sender,site.id)){await sender.query("ROLLBACK");break;}
        const {rows:[job]}=await sender.query<Job>(
          `WITH candidate AS (SELECT id FROM privacy_notice_jobs WHERE department_id=$1 AND status='pending'
             AND next_attempt_at<=clock_timestamp() ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
            UPDATE privacy_notice_jobs j SET status='claimed',claimed_at=clock_timestamp(),attempt_count=attempt_count+1
            FROM candidate WHERE j.id=candidate.id RETURNING j.*`,[site.id]);
        await sender.query("COMMIT");
        if(!job)break;
        await sender.query("BEGIN");
        if(!await context.lockDepartmentForWrite(sender,site.id)){await sender.query("ROLLBACK");break;}
        const recipient=await deliveryRecipient(sender,job);
        const run=await sender.query(`SELECT id FROM privacy_notice_jobs WHERE id=$1 AND status='claimed'
          AND contact_id IS NOT DISTINCT FROM $2::uuid AND user_id IS NOT DISTINCT FROM $3::uuid
          AND NOT (${predatesPromotion}) FOR UPDATE`,[job.id,job.contact_id,job.user_id]);
        if(!run.rowCount){await terminal(sender,job.id,"uncertain");await sender.query("COMMIT");continue;}
        if(!recipient){await terminal(sender,job.id,"skipped");await sender.query("COMMIT");continue;}
        try{
          const categories=job.contact_id
            ?"Identification, contact and address information, and church participation or registration information where recorded."
            :"Identification, contact and address information, login and access permissions, and church participation information where recorded.";
          await context.email.send({recipientEmail:recipient,subject:"Notice about your personal data",
            text:`A new record concerning you has been created in Smart-Church.

Categories of personal data that may be stored:
${categories}

For information about how your personal data is handled and how to contact the church administrator, see the privacy notice:
${url}`},site.id);
          await terminal(sender,job.id,"sent");
        }catch(error){
          if(error instanceof EmailDeliveryError&&error.outcome==="not-delivered"){
            if(!error.retryable||job.attempt_count>=8)await terminal(sender,job.id,"failed");
            else await sender.query(`UPDATE privacy_notice_jobs SET status='pending',claimed_at=NULL,
              next_attempt_at=clock_timestamp()+make_interval(mins=>$2) WHERE id=$1 AND status='claimed'`,
              [job.id,Math.min(60*24,5*2**(job.attempt_count-1))]);
          }else await terminal(sender,job.id,"uncertain");
        }
        await sender.query("COMMIT");
      }catch(error){await sender.query("ROLLBACK");throw error;}finally{sender.release();}
    }
  }
}
export function registerPrivacyNoticeWorker(app:FastifyInstance,context:ModuleServerContext){
  let timer:ReturnType<typeof setInterval>|undefined,running:Promise<void>|undefined;
  const tick=()=>{
    if(!running)running=deliverPrivacyNotices(context).catch(()=>{app.log.warn("Privacy notice queue processing failed.");}).finally(()=>{running=undefined;});
  };
  app.addHook("onReady",async()=>{timer=setInterval(tick,15_000);timer.unref();tick();});
  app.addHook("onClose",async()=>{if(timer)clearInterval(timer);await running;});
}
