import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "../module-sdk.js";
import { PrivacyConsentError, recordPrivacyConsent } from "../../privacy-consent.js";
import { creationConsentRequirements, creationConsentProperties, prepareCreationConsent, validatePersonCreationMutation, type CreationConsentInput } from "../../person-creation-consent.js";

const uuid={type:"string",format:"uuid"} as const;
type Resolver=(request:FastifyRequest,reply:FastifyReply,write?:boolean)=>Promise<string|null>;
const route="/api/people-records/:contactId/privacy-consent";

export function registerPersonPrivacyConsent(routes:FastifyInstance,context:ModuleServerContext,department:Resolver){
  routes.get<{Params:{contactId:string}}>(route,{schema:{params:{type:"object",required:["contactId"],additionalProperties:false,properties:{contactId:uuid}}}},async(request,reply)=>{
    reply.header("Cache-Control","private, no-store");
    const d=await department(request,reply);if(!d)return reply;
    const {contactId}=request.params;
    if(!(await context.pool!.query("SELECT 1 FROM contacts WHERE department_id=$1 AND id=$2",[d,contactId])).rowCount)return reply.code(404).send({error:"Person not found at this location."});
    const { rows }=await context.pool!.query(
      `SELECT consent.id,consent.source,consent.status,consent.evidence,consent.recorded_at AS "recordedAt"
         FROM privacy_consent_records consent WHERE consent.department_id=$1 AND
           (consent.contact_id=$2 OR EXISTS(SELECT 1 FROM department_memberships membership
             WHERE membership.department_id=$1 AND membership.contact_id=$2 AND membership.user_id=consent.user_id))
         ORDER BY consent.recorded_at DESC,consent.id DESC LIMIT 251`,[d,contactId]);
    return {records:rows.slice(0,250),truncated:rows.length>250,canManage:request.activeDepartmentRole==="site_admin"||(request.activeDepartmentPermissions??[]).includes("people_manage")};
  });
  routes.post<{Params:{contactId:string};Body:CreationConsentInput & {consentDate:string;status:"granted"|"withdrawn"}}>(route,{
    schema:{params:{type:"object",required:["contactId"],additionalProperties:false,properties:{contactId:uuid}},
      body:{type:"object",additionalProperties:false,required:["consentDate","status"],properties:{...creationConsentProperties,status:{type:"string",enum:["granted","withdrawn"]}}}},
  },async(request,reply)=>{
    const d=await department(request,reply,true);if(!d||!validatePersonCreationMutation(context,request,reply))return reply;
    const {contactId}=request.params;
    const client=await context.pool!.connect();
    try{
      await client.query("BEGIN");
      if(!await context.lockDepartmentForWrite(client,d)){await client.query("ROLLBACK");return reply.code(423).send({error:"This location is read-only."});}
      if(!(await client.query("SELECT 1 FROM contacts WHERE department_id=$1 AND id=$2 FOR KEY SHARE",[d,contactId])).rowCount){
        await client.query("ROLLBACK");return reply.code(404).send({error:"Person not found at this location."});
      }
      const requirements=await creationConsentRequirements(client,request,d,true);
      const prepared=await prepareCreationConsent(client,request,d,request.body,requirements);
      if(!prepared)throw new PrivacyConsentError(400,"Enter a consent declaration date.");
      await recordPrivacyConsent(client,{departmentId:d,contactId,source:prepared.source,status:request.body.status,actorUserId:request.authenticatedUser?.id??null,evidence:prepared.evidence});
      await client.query("COMMIT");
      context.realtime.publish("people-records:changed",d,{contactId});
      return reply.code(201).send({ok:true});
    }catch(error){
      await client.query("ROLLBACK");
      if(error instanceof PrivacyConsentError)return reply.code(error.status).send({error:error.message});
      throw error;
    }finally{client.release();}
  });
}
