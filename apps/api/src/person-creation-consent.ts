import type { FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "./modules/module-sdk.js";
import type { PoolClient } from "pg";
import { captureManualConsent, consentCivilDate, PrivacyConsentError, readPrivacyConsentPolicy, recordPrivacyConsent, type PrivacyConsentEvidence, type PrivacyConsentPolicy } from "./privacy-consent.js";

export { PrivacyConsentError };
export const creationConsentProperties = { consentDate: { type: "string", format: "date" } } as const;
type Db = Pick<PoolClient,"query">;
type Requirements = { policy:PrivacyConsentPolicy; required:boolean; source:"manual"|"api"; today:string };
type PreparedConsent = { source:"manual"|"api"; evidence:PrivacyConsentEvidence } | null;

function authenticatedApiKey(request:FastifyRequest) {
  // Standard authentication selects the sc_ bearer branch before cookie authentication.
  // A failed bearer never falls back to the ambient session.
  return Boolean(request.authenticatedUser && typeof request.headers.authorization==="string"
    && /^Bearer sc_[A-Za-z0-9_-]{40,60}$/.test(request.headers.authorization));
}

export function validatePersonCreationMutation(context:Pick<ModuleServerContext,"validateMutation">,request:FastifyRequest,reply:FastifyReply){
  if(request.headers.authorization===undefined)return context.validateMutation(request,reply);
  if(authenticatedApiKey(request))return true;
  reply.code(403).send({error:"The API request could not be authenticated."});
  return false;
}

export async function creationConsentRequirements(db:Db,request:FastifyRequest,departmentId:string,lock=false):Promise<Requirements>{
  const api=authenticatedApiKey(request);
  const policy=await readPrivacyConsentPolicy(db,departmentId,lock);
  return {policy,required:api?policy.apiRequired:policy.manualRequired,source:api?"api":"manual",today:await consentCivilDate(db,departmentId)};
}

export async function prepareCreationConsent(db:Db,request:FastifyRequest,departmentId:string,consentDate?:string,requirements?:Requirements):Promise<PreparedConsent>{
  const current=requirements??await creationConsentRequirements(db,request,departmentId,true);
  if (!consentDate && consentDate!==undefined) throw new PrivacyConsentError(400,"Enter a valid data-storage consent date.");
  if (consentDate===undefined){
    if(current.required)throw new PrivacyConsentError(400,"Data-storage consent date is required to create this person.");
    return null;
  }
  return {source:current.source,evidence:captureManualConsent(current.policy,consentDate,current.today)};
}

export async function writeCreationConsent(db:Db,departmentId:string,contactId:string,request:FastifyRequest,prepared:PreparedConsent){
  if(!prepared)return;
  await recordPrivacyConsent(db,{departmentId,contactId,source:prepared.source,actorUserId:request.authenticatedUser?.id??null,evidence:prepared.evidence});
}
