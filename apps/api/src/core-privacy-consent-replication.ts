import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { isManualPrivacyConsentSource, normalizePrivacyConsentEvidence, privacyConsentSources, readPrivacyConsentPolicy, type PrivacyConsentEvidence, type PrivacyConsentSource } from "./privacy-consent.js";

export const corePrivacyConsentSnapshotVersion = 99;
export const corePrivacyConsentAdapterVersion = "90";
export const coreConsentMetadataSnapshotVersion = 101;
export const coreConsentMetadataAdapterVersion = "92";

type Db = Pick<PoolClient,"query">;
type Row = Record<string,unknown>;
type Policy = {
  manualRequired:boolean; apiRequired:boolean; publicRequired:boolean; promptExisting:boolean;
  minimumAge:number|null; noticeDigest:string|null; selfDigest:string|null; guardianDigest:string|null;
};
type ConsentRecord = {
  id:string; contactId:string|null; userId:string|null; source:PrivacyConsentSource; status:"granted"|"withdrawn";
  actorUserId:string|null; evidence:PrivacyConsentEvidence; recordedAt:string;
};
export type CorePrivacyConsentSnapshot = { policy:Policy; records:ConsentRecord[] };
const invalid="The Core snapshot contains invalid personal-data consent evidence.";
const mismatch="Configure the standby's personal-data consent requirements and online wording to match the source before restoring this site.";
const legacyLoss="An earlier Core snapshot cannot restore this location without losing existing personal-data consent records.";
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const hash=/^[0-9a-f]{64}$/;

function object(value:unknown,keys:readonly string[]):Row {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key))) throw new Error(invalid);
  return value as Row;
}
function isUuid(value:unknown):value is string {return typeof value==="string"&&uuid.test(value);}
function optionalUuid(value:unknown):value is string|null {return value===null||isUuid(value);}
function timestamp(value:unknown):value is string {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value))return false;
  const milliseconds=value.slice(0,23)+"Z",date=new Date(milliseconds);
  return !value.startsWith("0000-")&&Number.isFinite(date.getTime())&&date.toISOString()===milliseconds;
}
function digest(value:string) {return createHash("sha256").update(value,"utf8").digest("hex");}
function normalizePolicy(value:unknown):Policy {
  const row=object(value,["manualRequired","apiRequired","publicRequired","promptExisting","minimumAge","noticeDigest","selfDigest","guardianDigest"]);
  if(typeof row.manualRequired!=="boolean"||typeof row.apiRequired!=="boolean"||typeof row.publicRequired!=="boolean"||typeof row.promptExisting!=="boolean")throw new Error(invalid);
  const online=row.publicRequired||row.promptExisting;
  const requiredHash=(value:unknown,required:boolean)=>required?typeof value==="string"&&hash.test(value):value===null;
  if((online?typeof row.minimumAge!=="number"||!Number.isInteger(row.minimumAge)||row.minimumAge<0||row.minimumAge>25:row.minimumAge!==null)
      ||!requiredHash(row.noticeDigest,online)||!requiredHash(row.selfDigest,online)||!requiredHash(row.guardianDigest,row.promptExisting))throw new Error(invalid);
  return row as Policy;
}
function record(value:unknown):ConsentRecord {
  const row=object(value,["id","contactId","userId","source","status","actorUserId","evidence","recordedAt"]);
  if(!isUuid(row.id)||!optionalUuid(row.contactId)||!optionalUuid(row.userId)||Boolean(row.contactId)===Boolean(row.userId)
      ||!optionalUuid(row.actorUserId)||!privacyConsentSources.includes(row.source as PrivacyConsentSource)
      ||(row.status!=="granted"&&row.status!=="withdrawn")||!timestamp(row.recordedAt))throw new Error(invalid);
  const evidence=normalizePrivacyConsentEvidence(row.evidence);
  if((isManualPrivacyConsentSource(row.source)!==(evidence.kind==="manual"))
      ||(row.source==="churchtools-import")!==Boolean(evidence.external)
      ||(row.source==="group-signup"&&evidence.methodCode!==undefined&&evidence.methodCode!=="group-form")
      ||(["self-signup","self","guardian"].includes(String(row.source))&&evidence.methodCode!==undefined&&evidence.methodCode!=="direct-online")
      ||(row.source==="guardian")!==(evidence.kind==="guardian")||(row.status==="withdrawn"&&evidence.kind!=="manual"))throw new Error(invalid);
  return {...row,evidence} as ConsentRecord;
}
function openEnvelope(value:unknown,open:(sealed:string)=>string) {
  const envelope=object(value,["sealed"]);
  if(typeof envelope.sealed!=="string"||envelope.sealed.length>48000)throw new Error(invalid);
  try {
    const plaintext=open(envelope.sealed);
    if(typeof plaintext!=="string"||Buffer.byteLength(plaintext,"utf8")>29*1024)throw new Error(invalid);
    return JSON.parse(plaintext) as unknown;
  } catch {throw new Error(invalid);}
}

export function normalizeCorePrivacyConsent(input:unknown,departmentId:string,contacts:readonly Row[],accounts:readonly Row[],open?:(sealed:string)=>string,allowMetadata=true):CorePrivacyConsentSnapshot {
  if(!isUuid(departmentId))throw new Error(invalid);
  const root=object(input,["policy","records"]);
  let policy:Policy;
  if(open) {
    const body=object(openEnvelope(root.policy,open),["departmentId","policy"]);
    if(body.departmentId!==departmentId)throw new Error(invalid);
    policy=normalizePolicy(body.policy);
  } else policy=normalizePolicy(root.policy);
  if(!Array.isArray(root.records)||root.records.length>100000)throw new Error(invalid);
  const allowedContacts=new Set(contacts.map(row=>row.id));
  const allowedUsers=new Set(accounts.map(row=>row.id));
  const seen=new Set<string>();
  const records=root.records.map(input=>{
    let value=input;
    if(open){
      const body=object(openEnvelope(input,open),["departmentId","record"]);
      if(body.departmentId!==departmentId)throw new Error(invalid);
      value=body.record;
    }
    const entry=record(value);
    if(!allowMetadata&&(entry.evidence.methodCode!==undefined||entry.evidence.external!==undefined))throw new Error(invalid);
    if(seen.has(entry.id)||entry.contactId&&!allowedContacts.has(entry.contactId)||entry.userId&&!allowedUsers.has(entry.userId))throw new Error(invalid);
    seen.add(entry.id);
    return entry;
  }).sort((left,right)=>left.id.localeCompare(right.id));
  return {policy,records};
}

export function protectCorePrivacyConsent(snapshot:CorePrivacyConsentSnapshot,departmentId:string,seal:(plaintext:string)=>string) {
  const envelope=(value:unknown)=>({sealed:seal(JSON.stringify(value))});
  return {policy:envelope({departmentId,policy:snapshot.policy}),records:snapshot.records.map(record=>envelope({departmentId,record}))};
}

async function localPolicy(db:Db,departmentId:string,lock=false):Promise<Policy> {
  const policy=await readPrivacyConsentPolicy(db,departmentId,lock);
  const online=policy.publicRequired||policy.promptExisting;
  return {
    manualRequired:policy.manualRequired,apiRequired:policy.apiRequired,publicRequired:policy.publicRequired,promptExisting:policy.promptExisting,
    minimumAge:online?policy.minimumAge:null,noticeDigest:online?digest(policy.noticeText):null,
    selfDigest:online?digest(policy.selfText):null,guardianDigest:policy.promptExisting?digest(policy.guardianText):null,
  };
}

export async function readLocalPrivacyConsentRecords(db:Db,departmentId:string):Promise<ConsentRecord[]> {
  const {rows}=await db.query<ConsentRecord>(`SELECT id,contact_id AS "contactId",user_id AS "userId",source,status,actor_user_id AS "actorUserId",evidence,
    to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "recordedAt"
    FROM privacy_consent_records WHERE department_id=$1 ORDER BY id`,[departmentId]);
  return rows.map(record);
}
export async function collectCorePrivacyConsent(db:Db,departmentId:string,contacts:readonly Row[],accounts:readonly Row[]) {
  const accountIds=new Set(accounts.map(row=>row.id));
  const records=(await readLocalPrivacyConsentRecords(db,departmentId)).filter(row=>row.userId===null||accountIds.has(row.userId));
  return normalizeCorePrivacyConsent({policy:await localPolicy(db,departmentId),records},departmentId,contacts,accounts);
}

export async function validateCorePrivacyConsentTarget(db:Db,departmentId:string,version:number,source:CorePrivacyConsentSnapshot|undefined,lock=false) {
  const local=await localPolicy(db,departmentId,lock);
  if(version<corePrivacyConsentSnapshotVersion){
    const {rowCount}=await db.query("SELECT 1 FROM privacy_consent_records WHERE department_id=$1 LIMIT 1",[departmentId]);
    if(rowCount)throw new Error(legacyLoss);
    return;
  }
  if(!source)throw new Error(invalid);
  const policy=source.policy;
  if((policy.manualRequired&&!local.manualRequired)||(policy.apiRequired&&!local.apiRequired)
      ||(policy.publicRequired&&!local.publicRequired)||(policy.promptExisting&&!local.promptExisting)
      ||((policy.publicRequired||policy.promptExisting)&&(local.minimumAge!==policy.minimumAge||local.noticeDigest!==policy.noticeDigest||local.selfDigest!==policy.selfDigest))
      ||(policy.promptExisting&&local.guardianDigest!==policy.guardianDigest))throw new Error(mismatch);
}

function mapRecord(entry:ConsentRecord,userIdMap:Map<string,string>,prior?:ConsentRecord):ConsentRecord {
  const mapped=entry.userId===null?null:userIdMap.get(entry.userId);
  if(entry.userId!==null&&!mapped)throw new Error("A personal-data consent subject could not be mapped to the restored location.");
  return {...entry,userId:mapped??null,actorUserId:entry.actorUserId===null?null:userIdMap.get(entry.actorUserId)??prior?.actorUserId??entry.actorUserId};
}
function canonical(value:unknown):string {
  if(Array.isArray(value))return "["+value.map(canonical).join(",")+"]";
  if(value&&typeof value==="object")return "{"+Object.keys(value).sort().map(key=>JSON.stringify(key)+":"+canonical((value as Row)[key])).join(",")+"}";
  return JSON.stringify(value);
}

async function insertRecords(db:Db,departmentId:string,records:ConsentRecord[]) {
  if(!records.length)return 0;
  const inserted=await db.query(`INSERT INTO privacy_consent_records(id,department_id,contact_id,user_id,source,status,actor_user_id,evidence,recorded_at)
    SELECT input.id,$1,input."contactId",input."userId",input.source,input.status,input."actorUserId",input.evidence,input."recordedAt"
    FROM jsonb_to_recordset($2::jsonb) input(id uuid,"contactId" uuid,"userId" uuid,source text,status text,"actorUserId" uuid,evidence jsonb,"recordedAt" timestamptz)`,
    [departmentId,JSON.stringify(records)]);
  if(inserted.rowCount!==records.length)throw new Error(invalid);
  return inserted.rowCount;
}

export async function restoreCorePrivacyConsent(db:Db,departmentId:string,source:CorePrivacyConsentSnapshot|undefined,previous:ConsentRecord[],userIdMap:Map<string,string>) {
  if(!source)return 0;
  const priorById=new Map(previous.map(entry=>[entry.id,entry]));
  const mapped=source.records.map(entry=>mapRecord(entry,userIdMap,priorById.get(entry.id)));
  const incoming=new Map(mapped.map(entry=>[entry.id,entry]));
  // Preserve independently recorded target evidence for subjects that remain
  // in the location. Do not resurrect data for contacts/accounts removed by
  // the authoritative site snapshot.
  const [contacts,users]=await Promise.all([
    db.query<{id:string}>("SELECT id FROM contacts WHERE department_id=$1",[departmentId]),
    db.query<{user_id:string}>("SELECT user_id FROM department_memberships WHERE department_id=$1",[departmentId]),
  ]);
  const contactIds=new Set(contacts.rows.map(row=>row.id)),userIds=new Set(users.rows.map(row=>row.user_id));
  for(const entry of mapped){
    if(entry.contactId&&!contactIds.has(entry.contactId)||entry.userId&&!userIds.has(entry.userId))throw new Error(invalid);
  }
  const mergedContacts=new Map<string,string>();
  for(const entry of previous){
    const replacement=incoming.get(entry.id);
    if(!replacement||canonical(replacement)===canonical(entry))continue;
    // A verified same-site duplicate merge may move the immutable evidence to
    // the surviving contact. Only the contact reference is allowed to change.
    if(entry.contactId&&replacement.contactId&&!contactIds.has(entry.contactId)&&contactIds.has(replacement.contactId)
        &&canonical({...entry,contactId:replacement.contactId})===canonical(replacement)){
      const prior=mergedContacts.get(entry.contactId);
      if(prior&&prior!==replacement.contactId)throw new Error("A merged contact's consent history maps to conflicting surviving contacts.");
      mergedContacts.set(entry.contactId,replacement.contactId);
    }else throw new Error("A replicated personal-data consent record conflicts with existing immutable evidence.");
  }
  for(const entry of previous){
    if(incoming.has(entry.id))continue;
    const replacement=entry.contactId?mergedContacts.get(entry.contactId):undefined;
    if(replacement)incoming.set(entry.id,{...entry,contactId:replacement});
    else if(entry.contactId&&contactIds.has(entry.contactId)||entry.userId&&userIds.has(entry.userId))incoming.set(entry.id,entry);
  }
  const records=[...incoming.values()];
  let count=0;
  for(let offset=0;offset<records.length;offset+=200) count+=await insertRecords(db,departmentId,records.slice(offset,offset+200));
  return count;
}

export async function verifyCorePrivacyConsent(db:Db,departmentId:string,version:number,source:CorePrivacyConsentSnapshot|undefined,userIdMap:Map<string,string>) {
  await validateCorePrivacyConsentTarget(db,departmentId,version,source);
  if(!source)return true;
  const current=new Map((await readLocalPrivacyConsentRecords(db,departmentId)).map(entry=>[entry.id,entry]));
  return source.records.every(entry=>canonical(current.get(entry.id))===canonical(mapRecord(entry,userIdMap,current.get(entry.id))));
}
