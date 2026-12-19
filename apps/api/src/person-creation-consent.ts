import type { FastifyReply, FastifyRequest } from "fastify";
import type { ModuleServerContext } from "./modules/module-sdk.js";
import type { PoolClient } from "pg";
import { captureManualConsent, consentCivilDate, PrivacyConsentError, readPrivacyConsentPolicy, readPrivacyConsentMethods, resolveManualPrivacyConsentMetadata, recordPrivacyConsent, type PrivacyConsentEvidence, type PrivacyConsentPolicy, type PrivacyConsentMethod } from "./privacy-consent.js";

export { PrivacyConsentError };
export type CreationConsentInput = { consentDate?:string; consentMethodCode?:string; consentGrantor?:string };
export const creationConsentProperties = { consentDate: { type: "string", format: "date" }, consentMethodCode:{type:"string",minLength:1,maxLength:100},consentGrantor:{type:"string",enum:["self","guardian"]} } as const;
export const csvCreationConsentProperties={consentDate:{type:"string",maxLength:100},consentMethodCode:{type:"string",maxLength:160},consentGrantor:{type:"string",maxLength:80}} as const;
type Db = Pick<PoolClient,"query">;
type Requirements = { policy:PrivacyConsentPolicy; required:boolean; source:"manual"|"api"; today:string; methods:PrivacyConsentMethod[] };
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
  return {policy,required:api?policy.apiRequired:policy.manualRequired,source:api?"api":"manual",today:await consentCivilDate(db,departmentId),methods:await readPrivacyConsentMethods(db,departmentId)};
}

export function normalizeCsvCreationConsent(input:CreationConsentInput,methods:PrivacyConsentMethod[]):CreationConsentInput{
  const method=input.consentMethodCode?.trim();
  if(!method)return {...input,consentMethodCode:input.consentMethodCode===undefined?undefined:method};
  // Codes take precedence, including inactive codes, so an inactive method cannot silently resolve to another label.
  const exact=methods.find(item=>item.code===method);
  if(exact)return {...input,consentMethodCode:exact.code};
  const matching=methods.filter(item=>item.active&&item.label===method);
  if(matching.length>1)throw new PrivacyConsentError(400,"The consent method label is ambiguous. Use the method code.");
  return {...input,consentMethodCode:matching[0]?.code??method};
}

export async function prepareCreationConsent(db:Db,request:FastifyRequest,departmentId:string,input:CreationConsentInput,requirements?:Requirements):Promise<PreparedConsent>{
  const current=requirements??await creationConsentRequirements(db,request,departmentId,true);
  const {consentDate,consentMethodCode,consentGrantor}=input;
  if (!consentDate && consentDate!==undefined) throw new PrivacyConsentError(400,"Enter a valid data-storage consent date.");
  if (consentDate===undefined){
    if(current.required)throw new PrivacyConsentError(400,"Data-storage consent date is required to create this person.");
    if(consentMethodCode!==undefined||consentGrantor!==undefined)throw new PrivacyConsentError(400,"Enter a consent date when recording a method or grantor.");
    return null;
  }
  const metadata=await resolveManualPrivacyConsentMetadata(db,departmentId,consentMethodCode,consentGrantor,current.required);
  return {source:current.source,evidence:captureManualConsent(current.policy,consentDate,current.today,metadata)};
}

export async function writeCreationConsent(db:Db,departmentId:string,contactId:string,request:FastifyRequest,prepared:PreparedConsent){
  if(!prepared)return;
  await recordPrivacyConsent(db,{departmentId,contactId,source:prepared.source,actorUserId:request.authenticatedUser?.id??null,evidence:prepared.evidence});
}
