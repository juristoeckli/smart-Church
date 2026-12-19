import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import type { Pool, PoolClient } from "pg";
import type { AuthenticatedUser } from "@smart-church/contracts";

type Db = Pick<PoolClient, "query">;
export type PrivacyConsentPolicy = {
  revision: number;
  minimumAge: number;
  manualRequired: boolean;
  apiRequired: boolean;
  publicRequired: boolean;
  promptExisting: boolean;
  noticeText: string;
  selfText: string;
  guardianText: string;
  updatedAt: string | null;
};
export type PrivacyConsentMethod = {code:string;label:string;active:boolean;revision:number;builtIn:boolean};
export type PrivacyConsentMetadata = {methodCode:string;methodLabel:string;grantor:"self"|"guardian"|"unspecified"};
export type PrivacyConsentExternalEvidence = {
  system:"churchtools";instanceOrigin:string;sourcePersonId:string;methodId:string|null;grantorId:string|null;grantorLabel:string|null;
};
const builtInConsentMethods = {
  "group-form":"Group registration form",
  "direct-online":"Direct online consent",
  "written":"Written consent outside Smart-Church",
  "oral-checkin":"Verbal consent at check-in",
} as const;
export const privacyConsentMethodCodePattern="^[a-z][a-z0-9-]{0,63}$";
const methodCodePattern=new RegExp(privacyConsentMethodCodePattern);
const sourceIdPattern=/^[1-9]\d{0,15}$/;
function validMethodLabel(value:unknown):value is string {
  return validText(value)&&value.length<=120&&Boolean(value.trim())&&!/[\n\t]/.test(value);
}
async function readInstallationMethods(db:Db,installationId:string):Promise<PrivacyConsentMethod[]> {
  const {rows}=await db.query<PrivacyConsentMethod>(
    `SELECT code,label,active,revision,built_in AS "builtIn" FROM installation_privacy_consent_methods
      WHERE installation_id=$1 ORDER BY built_in DESC,lower(label),code`,[installationId]);
  const saved=new Set(rows.map(row=>row.code));
  const missing=Object.entries(builtInConsentMethods).filter(([code])=>!saved.has(code))
    .map(([code,label])=>({code,label,active:true,revision:1,builtIn:true}));
  return [...missing,...rows];
}
export async function readPrivacyConsentMethods(db:Db,departmentId:string):Promise<PrivacyConsentMethod[]> {
  const {rows:[installation]}=await db.query<{id:string}>(
    "SELECT i.id FROM departments d JOIN installations i ON i.id=d.installation_id WHERE d.id=$1 AND i.is_current",[departmentId]);
  if(!installation)throw new PrivacyConsentError(404,"The consent methods for this location are unavailable.");
  return readInstallationMethods(db,installation.id);
}
export async function readScopedPrivacyConsentMethods(db:Db,departmentId:string):Promise<PrivacyConsentMethod[]> {
  const configured=await readPrivacyConsentMethods(db,departmentId);
  const existing=new Set(configured.map(method=>method.code));
  const {rows}=await db.query<{code:string;label:string}>(
    `SELECT DISTINCT ON (evidence->>'methodCode') evidence->>'methodCode' AS code,evidence->>'methodLabel' AS label
      FROM privacy_consent_records WHERE department_id=$1 AND evidence ? 'methodCode'
      ORDER BY evidence->>'methodCode',recorded_at DESC,id DESC`,[departmentId]);
  return [...configured,...rows.filter(row=>!existing.has(row.code)&&methodCodePattern.test(row.code)&&validMethodLabel(row.label))
    .map(row=>({...row,active:false,revision:0,builtIn:false}))];
}
export async function resolveManualPrivacyConsentMetadata(db:Db,departmentId:string,methodCode?:string,grantor?:string,required=false):Promise<PrivacyConsentMetadata|undefined> {
  if(methodCode===undefined&&grantor===undefined&&!required)return undefined;
  if(typeof methodCode!=="string"||!methodCodePattern.test(methodCode)|| (grantor!=="self"&&grantor!=="guardian")){
    throw new PrivacyConsentError(400,"Select how consent was obtained and who gave consent.");
  }
  const method=(await readPrivacyConsentMethods(db,departmentId)).find(row=>row.code===methodCode&&row.active);
  if(!method)throw new PrivacyConsentError(409,"The consent method is unavailable. Choose an active method.");
  return {methodCode:method.code,methodLabel:method.label,grantor};
}

export type PrivacyConsentEvidence = {
  revision: number;
  acceptedOn: string;
  acceptedAt: string;
  kind: "self" | "guardian" | "manual";
  minimumAge: number;
  ageAtAcceptance: number | null;
  birthDate: string | null;
  noticeText: string;
  statementText: string;
} & Partial<PrivacyConsentMetadata> & {external?:PrivacyConsentExternalEvidence};
export type PrivacyConsentSource = "manual" | "api" | "self-signup" | "group-signup" | "self" | "guardian" | "churchtools-import";
type PolicyInput = Omit<PrivacyConsentPolicy, "revision" | "updatedAt"> & { expectedRevision: number };
const maxRevision = 2147483647;
export const privacyConsentTextLimit = 8000;
const maximumEvidenceBytes = 24 * 1024;
export const privacyConsentSources = ["manual","api","self-signup","group-signup","self","guardian","churchtools-import"] as const;
export function isManualPrivacyConsentSource(source:unknown) {return source==="manual"||source==="api"||source==="churchtools-import";}
const defaultPolicy: PrivacyConsentPolicy = {
  revision: 0, minimumAge: 16, manualRequired: false, apiRequired: false, publicRequired: false, promptExisting: false,
  noticeText: "", selfText: "", guardianText: "", updatedAt: null,
};

export class PrivacyConsentError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function validDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^(?!0000-)\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value + "T00:00:00.000Z");
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === value;
}

export function privacyConsentAge(birthDate: string, today: string): number | null {
  if (!validDate(birthDate) || !validDate(today) || birthDate > today) return null;
  const age = Number(today.slice(0,4)) - Number(birthDate.slice(0,4))
    - Number(today.slice(5) < birthDate.slice(5));
  return age >= 0 && age <= 150 ? age : null;
}

function validTimestamp(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value;
}

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length <= privacyConsentTextLimit &&
    !/[\x00-\x08\x0b\x0c\x0d-\x1f\x7f-\x9f\p{Cs}]/u.test(value);
}

export function normalizePrivacyConsentEvidence(value: unknown): PrivacyConsentEvidence {
  const invalid = () => new PrivacyConsentError(400, "The recorded consent evidence is invalid.");
  if (!value || typeof value !== "object" || Array.isArray(value)) throw invalid();
  const item = value as PrivacyConsentEvidence;
  const keys = ["revision","acceptedOn","acceptedAt","kind","minimumAge","ageAtAcceptance","birthDate","noticeText","statementText"];
  const metadataKeys=["methodCode","methodLabel","grantor"];
  const hasMetadata=metadataKeys.some(key=>Object.hasOwn(value,key));
  const hasExternal=Object.hasOwn(value,"external");
  const allowed=[...keys,...(hasMetadata?metadataKeys:[]),...(hasExternal?["external"]:[])];
  if (Object.keys(value).length !== allowed.length || allowed.some(key => !Object.hasOwn(value,key))
      || !Number.isInteger(item.revision) || item.revision < 0 || item.revision > maxRevision
      || !Number.isInteger(item.minimumAge) || item.minimumAge < 0 || item.minimumAge > 25
      || !validDate(item.acceptedOn) || !validTimestamp(item.acceptedAt)
      || !validText(item.noticeText) || !validText(item.statementText)
      || Buffer.byteLength(JSON.stringify(value),"utf8") > maximumEvidenceBytes) throw invalid();
  if(hasMetadata&&(typeof item.methodCode!=="string"||!methodCodePattern.test(item.methodCode)||!validMethodLabel(item.methodLabel)
      ||!["self","guardian","unspecified"].includes(String(item.grantor))))throw invalid();
  if(hasExternal){
    const external=item.external;
    const externalKeys=["system","instanceOrigin","sourcePersonId","methodId","grantorId","grantorLabel"];
    if(!external||typeof external!=="object"||Object.keys(external).length!==externalKeys.length||externalKeys.some(key=>!Object.hasOwn(external,key))
        ||external.system!=="churchtools"||item.kind!=="manual"||!hasMetadata||!item.methodCode?.startsWith("churchtools-")
        ||typeof external.sourcePersonId!=="string"||!sourceIdPattern.test(external.sourcePersonId)
        ||[external.methodId,external.grantorId].some(id=>id!==null&&(typeof id!=="string"||!sourceIdPattern.test(id)))
        ||(external.grantorLabel!==null&&!validMethodLabel(external.grantorLabel)))throw invalid();
    try{const origin=new URL(external.instanceOrigin);if(origin.origin!==external.instanceOrigin||!["http:","https:"].includes(origin.protocol)||origin.username||origin.password||external.instanceOrigin.length>512)throw invalid();}catch{throw invalid();}
  }
  // The recorded civil date can be at most one day ahead of the UTC
  // instant of capture (time-zone offsets); manual historical dates are valid.
  const latestCivilDate = new Date(new Date(item.acceptedAt).getTime()+86400000).toISOString().slice(0,10);
  if (item.acceptedOn > latestCivilDate) throw invalid();
  if (item.kind === "manual") {
    if (item.birthDate !== null || item.ageAtAcceptance !== null || item.noticeText || item.statementText) throw invalid();
  } else {
    if ((item.kind !== "self" && item.kind !== "guardian") || item.revision === 0
        || !validDate(item.birthDate) || !item.noticeText.trim() || !item.statementText.trim()) throw invalid();
    if(hasMetadata&&(item.grantor!==item.kind||!["direct-online","group-form"].includes(item.methodCode??"")
        ||(item.kind==="guardian"&&item.methodCode!=="direct-online")))throw invalid();
    const age = privacyConsentAge(item.birthDate,item.acceptedOn);
    if (age === null || age !== item.ageAtAcceptance || (item.kind === "self" ? age < item.minimumAge : age >= item.minimumAge)) throw invalid();
  }
  return item;
}

async function readInstallationPolicy(db: Db, installationId: string): Promise<PrivacyConsentPolicy> {
  const { rows:[row] } = await db.query<{
    revision: number; minimum_age: number; manual_required: boolean; api_required: boolean; public_required: boolean;
    prompt_existing: boolean; notice_text: string; self_text: string; guardian_text: string; created_at: Date;
  }>(`SELECT revision,minimum_age,manual_required,api_required,public_required,prompt_existing,notice_text,self_text,guardian_text,created_at
      FROM installation_privacy_consent_versions WHERE installation_id=$1 ORDER BY revision DESC LIMIT 1`,[installationId]);
  return row ? {
    revision:row.revision,minimumAge:row.minimum_age,manualRequired:row.manual_required,apiRequired:row.api_required,
    publicRequired:row.public_required,promptExisting:row.prompt_existing,noticeText:row.notice_text,selfText:row.self_text,
    guardianText:row.guardian_text,updatedAt:row.created_at.toISOString(),
  } : {...defaultPolicy};
}

export async function readPrivacyConsentPolicy(db: Db, departmentId: string, lock=false): Promise<PrivacyConsentPolicy> {
  const { rows:[installation] } = await db.query<{id:string}>(
    `SELECT i.id FROM departments d JOIN installations i ON i.id=d.installation_id
      WHERE d.id=$1 AND i.is_current ${lock?"FOR SHARE OF i":""}`,[departmentId]);
  if (!installation) throw new PrivacyConsentError(404,"The consent policy for this location is unavailable.");
  return readInstallationPolicy(db,installation.id);
}

export async function consentCivilDate(db: Db, departmentId: string): Promise<string> {
  const {rows:[row]} = await db.query<{today:string}>(
    "SELECT (clock_timestamp() AT TIME ZONE time_zone)::date::text AS today FROM departments WHERE id=$1",[departmentId]);
  if (!row || !validDate(row.today)) throw new PrivacyConsentError(404,"The location date is unavailable.");
  return row.today;
}

export function publicConsentTerms(policy: PrivacyConsentPolicy) {
  return policy.publicRequired
    ? {required:true,revision:policy.revision,minimumAge:policy.minimumAge,noticeText:policy.noticeText,selfText:policy.selfText}
    : {required:false,revision:policy.revision,minimumAge:0,noticeText:"",selfText:""};
}

export const publicConsentInputProperties = {
  consentRevision: { type:"integer",minimum:0,maximum:maxRevision },
  consentAccepted: { type:"boolean" },
  birthDate: { type:"string",format:"date" },
} as const;

export function captureManualConsent(policy: PrivacyConsentPolicy, consentDate: string, today: string, metadata?:PrivacyConsentMetadata): PrivacyConsentEvidence {
  if (!validDate(consentDate) || !validDate(today) || consentDate > today) {
    throw new PrivacyConsentError(400,"Enter a valid consent date on or before today.");
  }
  return normalizePrivacyConsentEvidence({
    revision:policy.revision,acceptedOn:consentDate,acceptedAt:new Date().toISOString(),kind:"manual",
    minimumAge:policy.minimumAge,ageAtAcceptance:null,birthDate:null,noticeText:"",statementText:"",...metadata,
  });
}

export function captureOnlineConsent(policy: PrivacyConsentPolicy, input: {
  kind:"self"|"guardian"; birthDate:string; consentRevision:number; consentAccepted:boolean;
},today:string,methodCode:"group-form"|"direct-online"="direct-online"): PrivacyConsentEvidence {
  if (input.consentRevision !== policy.revision) throw new PrivacyConsentError(409,"The consent declaration changed. Reload and review the current wording.");
  if (input.consentAccepted !== true) throw new PrivacyConsentError(400,"Please explicitly accept the consent declaration.");
  const age = privacyConsentAge(input.birthDate,today);
  if (age === null) throw new PrivacyConsentError(400,"Enter a valid date of birth.");
  if (input.kind==="self" && age < policy.minimumAge) throw new PrivacyConsentError(400,"This person has not reached the configured minimum age for independent consent.");
  if (input.kind==="guardian" && age >= policy.minimumAge) throw new PrivacyConsentError(400,"This person can consent independently.");
  return normalizePrivacyConsentEvidence({
    revision:policy.revision,acceptedOn:today,acceptedAt:new Date().toISOString(),kind:input.kind,minimumAge:policy.minimumAge,
    ageAtAcceptance:age,birthDate:input.birthDate,noticeText:policy.noticeText,statementText:input.kind==="self"?policy.selfText:policy.guardianText,
    methodCode,methodLabel:builtInConsentMethods[methodCode],grantor:input.kind,
  });
}

export function capturePublicConsent(policy: PrivacyConsentPolicy, input: {
  consentRevision?:number; consentAccepted?:boolean; birthDate?:string;
},today:string,methodCode:"group-form"|"direct-online"="direct-online"): PrivacyConsentEvidence | null {
  if (!policy.publicRequired) return null;
  return captureOnlineConsent(policy,{
    kind:"self",consentRevision:input.consentRevision??-1,consentAccepted:input.consentAccepted===true,birthDate:input.birthDate??"",
  },today,methodCode);
}

export async function recordPrivacyConsent(db: Db, input: {
  departmentId:string; contactId?:string; userId?:string; source:PrivacyConsentSource;
  actorUserId?:string|null; status?:"granted"|"withdrawn"; evidence:PrivacyConsentEvidence;
}) {
  const evidence = normalizePrivacyConsentEvidence(input.evidence);
  if (Boolean(input.contactId) === Boolean(input.userId)) throw new PrivacyConsentError(400,"Select exactly one consent subject.");
  const source = input.source;
  if (isManualPrivacyConsentSource(source) !== (evidence.kind==="manual")
      || (source==="churchtools-import")!==Boolean(evidence.external)
      || (source==="group-signup"&&evidence.methodCode!==undefined&&evidence.methodCode!=="group-form")
      || (["self-signup","self","guardian"].includes(source)&&evidence.methodCode!==undefined&&evidence.methodCode!=="direct-online")
      || (source==="guardian") !== (evidence.kind==="guardian")
      || (input.status==="withdrawn" && evidence.kind!=="manual")) throw new PrivacyConsentError(400,"The consent source and evidence do not match.");
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended('privacy-consent:' || $1::text || ':' || $2::text,0))",
    [input.departmentId,input.contactId??input.userId]);
  const id = randomUUID();
  await db.query(`INSERT INTO privacy_consent_records(id,department_id,contact_id,user_id,source,status,actor_user_id,evidence)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb)`,[
    id,input.departmentId,input.contactId??null,input.userId??null,input.source,input.status??"granted",input.actorUserId??null,JSON.stringify(evidence),
  ]);
  return id;
}

export async function validatePrivacyConsentBrowserSession(client:PoolClient,userId:string,sessionHash:string,admin=false) {
  const account = await client.query(
    `SELECT id FROM app_users WHERE id=$1 AND is_enabled AND NOT is_service_user AND NOT is_demo_account
      AND NOT (must_change_password AND can_change_password)
      AND (NOT $2::boolean OR role='server_admin' OR 'server_manage'=ANY(server_permissions)) FOR SHARE`,[userId,admin]);
  if (!account.rowCount) return false;
  const session = await client.query(
    `SELECT s.id FROM auth_sessions s JOIN app_users u ON u.id=s.user_id
      WHERE s.user_id=$1 AND s.token_hash=$2 AND s.expires_at>clock_timestamp() AND s.mfa_revision=u.mfa_revision AND account_support_access_allowed(u.id)
        AND ((s.mfa_verified AND u.mfa_secret IS NOT NULL) OR
          (NOT u.mfa_required AND NOT account_group_mfa_required(u.id) AND NOT account_person_mfa_required(u.id) AND u.mfa_secret IS NULL))
        AND NOT account_confidentiality_required(u.id) FOR SHARE OF s`,[userId,sessionHash]);
  return Boolean(session.rowCount);
}

type AdminContext = {
  getDatabase:()=>{pool:Pool;installationId:string}|null;
  currentBrowserUser:(request:FastifyRequest)=>Promise<AuthenticatedUser|null>;
  browserSessionHash:(request:FastifyRequest)=>string|null;
  validateMutation:(request:FastifyRequest,reply:FastifyReply)=>boolean;
};
const textSchema = {type:"string",maxLength:privacyConsentTextLimit} as const;
const policySchema = {
  type:"object",additionalProperties:false,
  required:["expectedRevision","minimumAge","manualRequired","apiRequired","publicRequired","promptExisting","noticeText","selfText","guardianText"],
  properties:{
    expectedRevision:{type:"integer",minimum:0,maximum:maxRevision},minimumAge:{type:"integer",minimum:0,maximum:25},
    manualRequired:{type:"boolean"},apiRequired:{type:"boolean"},publicRequired:{type:"boolean"},promptExisting:{type:"boolean"},
    noticeText:textSchema,selfText:textSchema,guardianText:textSchema,
  },
} as const;

function normalizePolicy(input:PolicyInput) {
  const {expectedRevision,...policy}=input;
  const noticeText=policy.noticeText.replace(/\r\n?/g,"\n");
  const selfText=policy.selfText.replace(/\r\n?/g,"\n");
  const guardianText=policy.guardianText.replace(/\r\n?/g,"\n");
  if (![noticeText,selfText,guardianText].every(validText)
      || [selfText,guardianText].some(statement=>Buffer.byteLength(JSON.stringify([noticeText,statement]),"utf8")>23*1024)) {
    throw new PrivacyConsentError(400,"The consent declaration exceeds the allowed text size or contains invalid characters.");
  }
  if ((policy.publicRequired||policy.promptExisting) && (!noticeText.trim()||!selfText.trim())) {
    throw new PrivacyConsentError(400,"Enter the notice and personal consent statement before enabling online consent.");
  }
  if (policy.promptExisting && !guardianText.trim()) throw new PrivacyConsentError(400,"Enter the guardian consent statement.");
  return {...policy,noticeText,selfText,guardianText};
}

export function registerPrivacyConsentAdminRoutes(app:FastifyInstance,context:AdminContext) {
  async function admin(request:FastifyRequest,reply:FastifyReply) {
    reply.header("Cache-Control","no-store");
    const store=context.getDatabase(),hash=context.browserSessionHash(request);
    if (!store) {reply.code(503).send({error:"The consent settings are temporarily unavailable."});return null;}
    const user=hash?await context.currentBrowserUser(request):null;
    if (!hash||!user||user.isServiceUser||user.mustChangePassword||user.confidentialityRequired
        || (user.role!=="server_admin"&&!user.serverPermissions.includes("server_manage"))) {
      reply.code(403).send({error:"A current administrator browser session is required."});return null;
    }
    return {...store,hash,user};
  }
  app.get("/api/admin/privacy-consent-methods",async(request,reply)=>{
    const state=await admin(request,reply);
    if(!state)return reply;
    return {methods:await readInstallationMethods(state.pool,state.installationId)};
  });
  async function changeMethod(request:FastifyRequest,reply:FastifyReply,input:{label:string;code?:string;active?:boolean;expectedRevision?:number}){
    const state=await admin(request,reply);
    if(!state||!context.validateMutation(request,reply))return reply;
    const label=input.label.trim();
    if(!validMethodLabel(label))return reply.code(400).send({error:"Enter a consent method name."});
    const client=await state.pool.connect();
    try{
      await client.query("BEGIN");
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[state.installationId]);
      if(!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
        await client.query("ROLLBACK");return reply.code(403).send({error:"A current administrator browser session is required."});
      }
      const methods=await readInstallationMethods(client,state.installationId);
      const prior=input.code?methods.find(method=>method.code===input.code):undefined;
      if(input.code&&(!prior||prior.builtIn)){
        await client.query("ROLLBACK");return reply.code(404).send({error:"The custom consent method is unavailable."});
      }
      if(prior&&prior.revision!==input.expectedRevision){
        await client.query("ROLLBACK");return reply.code(409).send({error:"The consent method changed. Reload before saving."});
      }
      const active=input.active??true;
      if(active&&methods.some(method=>method.code!==prior?.code&&method.active&&method.label.toLocaleLowerCase()===label.toLocaleLowerCase())){
        await client.query("ROLLBACK");return reply.code(409).send({error:"An active consent method already has that name."});
      }
      if(prior?.label===label&&prior.active===active){await client.query("COMMIT");return prior;}
      if(prior?.revision===maxRevision){await client.query("ROLLBACK");return reply.code(409).send({error:"The consent method cannot be revised further."});}
      const code=prior?.code??"custom-"+randomUUID(),revision=(prior?.revision??0)+1;
      const {rows:[saved]}=await client.query<PrivacyConsentMethod>(`INSERT INTO installation_privacy_consent_methods
        (installation_id,code,label,active,built_in,revision,actor_user_id) VALUES($1,$2,$3,$4,false,$5,$6)
        ON CONFLICT(installation_id,code) DO UPDATE SET label=EXCLUDED.label,active=EXCLUDED.active,revision=EXCLUDED.revision,
          actor_user_id=EXCLUDED.actor_user_id,updated_at=clock_timestamp()
        RETURNING code,label,active,revision,built_in AS "builtIn"`,[state.installationId,code,label,active,revision,state.user.id]);
      await client.query("COMMIT");return reply.code(prior?200:201).send(saved);
    }catch(error){
      await client.query("ROLLBACK").catch(()=>undefined);
      if(error&&typeof error==="object"&&"code" in error&&error.code==="23505")return reply.code(409).send({error:"An active consent method already has that name."});
      throw error;
    }finally{client.release();}
  }
  const methodLabelSchema={type:"string",minLength:1,maxLength:120} as const;
  app.post<{Body:{label:string}}>("/api/admin/privacy-consent-methods",{schema:{body:{type:"object",additionalProperties:false,
    required:["label"],properties:{label:methodLabelSchema}}}},(request,reply)=>changeMethod(request,reply,request.body));
  app.put<{Params:{code:string};Body:{label:string;active:boolean;expectedRevision:number}}>("/api/admin/privacy-consent-methods/:code",{
    schema:{params:{type:"object",required:["code"],properties:{code:{type:"string",pattern:privacyConsentMethodCodePattern,maxLength:64}}},
      body:{type:"object",additionalProperties:false,required:["label","active","expectedRevision"],
        properties:{label:methodLabelSchema,active:{type:"boolean"},expectedRevision:{type:"integer",minimum:1,maximum:maxRevision}}}},
  },(request,reply)=>changeMethod(request,reply,{...request.body,code:request.params.code}));
  app.get("/api/admin/privacy-consent",async(request,reply)=>{
    const state=await admin(request,reply);
    if (!state) return reply;
    return readInstallationPolicy(state.pool,state.installationId);
  });
  app.put<{Body:PolicyInput}>("/api/admin/privacy-consent",{schema:{body:policySchema}},async(request,reply)=>{
    const state=await admin(request,reply);
    if (!state||!context.validateMutation(request,reply)) return reply;
    let input:ReturnType<typeof normalizePolicy>;
    try {input=normalizePolicy(request.body);} catch(error) {
      if(error instanceof PrivacyConsentError)return reply.code(error.status).send({error:error.message});
      throw error;
    }
    const client=await state.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT id FROM installations WHERE id=$1 AND is_current FOR UPDATE",[state.installationId]);
      if(!await validatePrivacyConsentBrowserSession(client,state.user.id,state.hash,true)){
        await client.query("ROLLBACK");
        return reply.code(403).send({error:"A current administrator browser session is required."});
      }
      const current=await readInstallationPolicy(client,state.installationId);
      if(current.revision!==request.body.expectedRevision){
        await client.query("ROLLBACK");
        return reply.code(409).send({error:"The consent policy changed. Reload before saving."});
      }
      const noChange=Object.entries(input).every(([key,value])=>current[key as keyof PrivacyConsentPolicy]===value);
      if(noChange){await client.query("COMMIT");return current;}
      if(current.revision===maxRevision){await client.query("ROLLBACK");return reply.code(409).send({error:"The consent policy cannot be revised further."});}
      const {rows:[created]}=await client.query<{created_at:Date}>(`INSERT INTO installation_privacy_consent_versions
        (installation_id,revision,minimum_age,manual_required,api_required,public_required,prompt_existing,notice_text,self_text,guardian_text,actor_user_id)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING created_at`,
        [state.installationId,current.revision+1,input.minimumAge,input.manualRequired,input.apiRequired,input.publicRequired,input.promptExisting,
          input.noticeText,input.selfText,input.guardianText,state.user.id]);
      await client.query("COMMIT");
      return {...input,revision:current.revision+1,updatedAt:created.created_at.toISOString()};
    } catch(error) {await client.query("ROLLBACK").catch(()=>undefined);throw error;}
    finally {client.release();}
  });
}
