import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";

export const coreGuardianSupportSnapshotVersion = 100;
export const coreGuardianSupportAdapterVersion = "91";

type Db = Pick<PoolClient,"query">;
type Row = Record<string,unknown>;
type GuardianReason = "verified"|"revoked"|"membership_removed"|"merged";
type Guardian = {
  childContactId:string; guardianUserId:string; revision:number; active:boolean;
  guardianDisplayName:string; actorUserId:string|null; reason:GuardianReason; updatedAt:string;
};
type GuardianHistory = Omit<Guardian,"updatedAt"> & {id:string; originalChildContactId:string; recordedAt:string};
type Guardians = {current:Guardian[];history:GuardianHistory[]};
export type CoreGuardianSupportSnapshot = {guardians:Guardians;supportOperators:string[]};
const malformed="The Core snapshot contains invalid protected guardian or support-account state.";
const guardianConflict="A locally verified guardian authorization conflicts with the authoritative site history. Review the guardian authorization before restoring.";
const supportConflict="A restricted support operator maps to an installation administrator, service owner or site administrator. Resolve this account mapping before restoring.";
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const guardianFields=["childContactId","guardianUserId","revision","active","guardianDisplayName","actorUserId","reason"] as const;

function object(value:unknown,keys:readonly string[]):Row {
  if(!value||typeof value!=="object"||Array.isArray(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))throw new Error(malformed);
  return value as Row;
}
function isUuid(value:unknown):value is string {return typeof value==="string"&&uuid.test(value);}
function timestamp(value:unknown):value is string {
  if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(value)||value.startsWith("0000-"))return false;
  const milliseconds=value.slice(0,23)+"Z",date=new Date(milliseconds);
  return Number.isFinite(date.getTime())&&date.toISOString()===milliseconds;
}
function rowFields(row:Row) {
  if(!isUuid(row.childContactId)||!isUuid(row.guardianUserId)||(row.actorUserId!==null&&!isUuid(row.actorUserId))
      ||typeof row.revision!=="number"||!Number.isInteger(row.revision)||row.revision<1||row.revision>2147483647
      ||typeof row.active!=="boolean"||typeof row.guardianDisplayName!=="string"||row.guardianDisplayName.length<1||row.guardianDisplayName.length>200
      ||!["verified","revoked","membership_removed","merged"].includes(String(row.reason))
      ||row.reason==="verified"&&!row.active||["revoked","membership_removed"].includes(String(row.reason))&&row.active)throw new Error(malformed);
}
function guardian(value:unknown) {
  const row=object(value,[...guardianFields,"updatedAt"]);rowFields(row);
  if(!timestamp(row.updatedAt))throw new Error(malformed);
  return row as Guardian;
}
function history(value:unknown) {
  const row=object(value,[...guardianFields,"id","originalChildContactId","recordedAt"]);rowFields(row);
  if(!timestamp(row.recordedAt)||!isUuid(row.id)||!isUuid(row.originalChildContactId))throw new Error(malformed);
  return row as GuardianHistory;
}
function key(entry:Guardian|GuardianHistory) {return entry.childContactId+":"+entry.guardianUserId;}
function eventFor(entry:GuardianHistory):Guardian {
  const {id,originalChildContactId,recordedAt,...fields}=entry;return {...fields,updatedAt:recordedAt};
}
function equal(a:Guardian|GuardianHistory,b:Guardian|GuardianHistory) {
  return Object.keys(a).length===Object.keys(b).length&&Object.entries(a).every(([field,value])=>(b as Row)[field]===value);
}
function openValue(input:unknown,departmentId:string,kind:string,open?:(value:string)=>string) {
  if(!open)return input;
  const row=object(input,["sealed"]);
  if(typeof row.sealed!=="string"||row.sealed.length>8000)throw new Error(malformed);
  try {
    const raw=open(row.sealed);
    if(Buffer.byteLength(raw,"utf8")>4000)throw new Error(malformed);
    const envelope=object(JSON.parse(raw),["departmentId","kind","value"]);
    if(envelope.departmentId!==departmentId||envelope.kind!==kind)throw new Error(malformed);
    return envelope.value;
  }catch{throw new Error(malformed);}
}

export function normalizeCoreGuardianSupport(input:unknown,departmentId:string,contacts:readonly Row[],accounts:readonly Row[],memberships:readonly Row[],open?:(value:string)=>string):CoreGuardianSupportSnapshot {
  if(!isUuid(departmentId))throw new Error(malformed);
  const root=object(input,["guardians","supportOperators"]);
  const section=object(root.guardians,["current","history"]);
  if(!Array.isArray(section.current)||!Array.isArray(section.history)||!Array.isArray(root.supportOperators)
      ||section.current.length>100000||section.history.length>100000||root.supportOperators.length>accounts.length)throw new Error(malformed);
  const contactsById=new Set(contacts.map(row=>row.id)),users=new Map(accounts.map(row=>[row.id,row]));
  const membershipByUser=new Map(memberships.map(row=>[row.user_id,row.role]));
  const currentKeys=new Set<string>(),historyIds=new Set<string>(),supportIds=new Set<string>();
  const current=section.current.map(input=>{
    const row=guardian(openValue(input,departmentId,"guardian-current",open));
    if(!contactsById.has(row.childContactId)||row.active&&!users.has(row.guardianUserId)||currentKeys.has(key(row)))throw new Error(malformed);
    currentKeys.add(key(row));return row;
  }).sort((a,b)=>key(a).localeCompare(key(b)));
  const records=section.history.map(input=>{
    const row=history(openValue(input,departmentId,"guardian-history",open));
    if(!contactsById.has(row.childContactId)||historyIds.has(row.id))throw new Error(malformed);
    historyIds.add(row.id);return row;
  }).sort((a,b)=>a.id.localeCompare(b.id));
  const events=new Map<string,Guardian[]>();
  for(const record of records){
    const row=eventFor(record);const list=events.get(key(row))??[];list.push(row);events.set(key(row),list);
  }
  if(events.size!==current.length)throw new Error(malformed);
  for(const entry of current){
    const list=events.get(key(entry));
    if(!list?.some(row=>equal(row,entry))||list.some(row=>row.updatedAt>entry.updatedAt))throw new Error(malformed);
  }
  const supportOperators=root.supportOperators.map(input=>{
    const id=openValue(input,departmentId,"support-operator",open);
    if(!isUuid(id)||supportIds.has(id)||users.get(id)?.is_service_user!==false||membershipByUser.get(id)!=="member")throw new Error(malformed);
    supportIds.add(id);return id;
  }).sort();
  return {guardians:{current,history:records},supportOperators};
}

export function protectCoreGuardianSupport(snapshot:CoreGuardianSupportSnapshot,departmentId:string,seal:(value:string)=>string) {
  const wrap=(kind:string,value:unknown)=>({sealed:seal(JSON.stringify({departmentId,kind,value}))});
  return {guardians:{
    current:snapshot.guardians.current.map(row=>wrap("guardian-current",row)),
    history:snapshot.guardians.history.map(row=>wrap("guardian-history",row)),
  },supportOperators:snapshot.supportOperators.map(id=>wrap("support-operator",id))};
}

const columns=`child_contact_id AS "childContactId",guardian_user_id AS "guardianUserId",revision,active,
  guardian_display_name AS "guardianDisplayName",actor_user_id AS "actorUserId",reason`;
export async function readLocalGuardians(db:Db,departmentId:string):Promise<Guardians> {
  const current=await db.query<Guardian>(`SELECT ${columns},to_char(updated_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "updatedAt"
    FROM privacy_consent_guardian_authorizations WHERE department_id=$1 ORDER BY child_contact_id,guardian_user_id`,[departmentId]);
  const records=await db.query<GuardianHistory>(`SELECT ${columns},id,original_child_contact_id AS "originalChildContactId",
    to_char(recorded_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "recordedAt"
    FROM privacy_consent_guardian_authorization_history WHERE department_id=$1 ORDER BY id`,[departmentId]);
  return {current:current.rows.map(guardian),history:records.rows.map(history)};
}
export async function collectCoreGuardianSupport(db:Db,departmentId:string,contacts:readonly Row[],accounts:readonly Row[],memberships:readonly Row[]) {
  const accountIds=new Set(accounts.map(row=>row.id));
  const {rows:allMembers}=await db.query<{user_id:string;support_managed:boolean}>(
    "SELECT member.user_id,account.support_managed FROM department_memberships member JOIN app_users account ON account.id=member.user_id WHERE member.department_id=$1",[departmentId]);
  const excluded=new Set(allMembers.filter(row=>!accountIds.has(row.user_id)).map(row=>row.user_id));
  const guardians=await readLocalGuardians(db,departmentId);
  return normalizeCoreGuardianSupport({guardians:{
    current:guardians.current.filter(row=>!excluded.has(row.guardianUserId)),
    history:guardians.history.filter(row=>!excluded.has(row.guardianUserId)),
  },supportOperators:allMembers.filter(row=>row.support_managed&&accountIds.has(row.user_id)).map(row=>row.user_id)},departmentId,contacts,accounts,memberships);
}

export async function validateCoreGuardianSupportTarget(db:Db,departmentId:string,version:number,source:CoreGuardianSupportSnapshot|undefined) {
  if(version<coreGuardianSupportSnapshotVersion){
    const previous=await readLocalGuardians(db,departmentId);
    if(previous.current.length||previous.history.length)throw new Error("An earlier Core snapshot cannot restore this location without losing guardian authorizations.");
  }else if(!source)throw new Error(malformed);
}
function mapGuardian<T extends Guardian|GuardianHistory>(row:T,userIdMap:Map<string,string>):T {
  return {...row,guardianUserId:userIdMap.get(row.guardianUserId)??row.guardianUserId,
    actorUserId:row.actorUserId===null?null:userIdMap.get(row.actorUserId)??row.actorUserId};
}

function historicalGuardianMappings(source:GuardianHistory[],previous:GuardianHistory[],userIdMap:Map<string,string>) {
  const mapped=new Map(userIdMap);
  const existing=new Map(previous.map(row=>[row.id,row]));
  for(const row of source){
    const prior=existing.get(row.id);if(!prior)continue;
    const guardianId=mapped.get(row.guardianUserId)??prior.guardianUserId;
    const actorId=row.actorUserId===null?null:mapped.get(row.actorUserId)??prior.actorUserId;
    const candidate={...row,childContactId:prior.childContactId,guardianUserId:guardianId,actorUserId:actorId};
    if(!equal(candidate,prior))continue;
    if(!mapped.has(row.guardianUserId))mapped.set(row.guardianUserId,guardianId);
    if(row.actorUserId&&actorId&&!mapped.has(row.actorUserId))mapped.set(row.actorUserId,actorId);
  }
  return mapped;
}

export async function restoreCoreGuardians(db:Db,departmentId:string,source:CoreGuardianSupportSnapshot|undefined,previous:Guardians,userIdMap:Map<string,string>) {
  if(!source)return 0;
  const historicalMap=historicalGuardianMappings(source.guardians.history,previous.history,userIdMap);
  const mappedCurrent=source.guardians.current.map(row=>mapGuardian(row,historicalMap));
  const mappedHistory=source.guardians.history.map(row=>mapGuardian(row,historicalMap));
  const current=new Map(mappedCurrent.map(row=>[key(row),row]));
  const storedHistory=new Map(mappedHistory.map(row=>[row.id,row]));
  if(current.size!==mappedCurrent.length)throw new Error(guardianConflict);
  const [contacts,users]=await Promise.all([
    db.query<{id:string}>("SELECT id FROM contacts WHERE department_id=$1",[departmentId]),
    db.query<{user_id:string}>("SELECT user_id FROM department_memberships WHERE department_id=$1",[departmentId]),
  ]);
  const contactIds=new Set(contacts.rows.map(row=>row.id)),userIds=new Set(users.rows.map(row=>row.user_id));
  const moved=new Map<string,string>();
  // A native duplicate merge moves the current subject while keeping the
  // history row ID and immutable original-contact provenance.
  for(const row of previous.history){
    const incoming=storedHistory.get(row.id);
    if(!incoming||equal(row,incoming))continue;
    if(!contactIds.has(row.childContactId)&&contactIds.has(incoming.childContactId)
        &&equal({...row,childContactId:incoming.childContactId},incoming)){
      if(moved.has(row.childContactId)&&moved.get(row.childContactId)!==incoming.childContactId)throw new Error(guardianConflict);
      moved.set(row.childContactId,incoming.childContactId);
    }else throw new Error(guardianConflict);
  }
  const remapContact=<T extends Guardian|GuardianHistory>(row:T):T=>({...row,childContactId:moved.get(row.childContactId)??row.childContactId});
  const localEvents=previous.history.map(remapContact);
  for(const row of localEvents)if(!storedHistory.has(row.id)&&contactIds.has(row.childContactId))storedHistory.set(row.id,row);
  const sourceEvents=new Map<string,Guardian[]>();
  for(const row of mappedHistory){const value=eventFor(row),list=sourceEvents.get(key(value))??[];list.push(value);sourceEvents.set(key(value),list);}
  for(const previousRow of previous.current){
    const row=remapContact(previousRow);
    if(!contactIds.has(row.childContactId))continue;
    const incoming=current.get(key(row));
    if(incoming){
      if(equal(row,incoming)||sourceEvents.get(key(row))?.some(event=>equal(event,row)))continue;
      throw new Error(guardianConflict);
    }
    if(row.active&&userIds.has(row.guardianUserId))throw new Error(guardianConflict);
    // If the authoritative membership was removed, retain the historical
    // authorization with an explicit system revocation.
    if(row.active){
      const {rows:[now]}=await db.query<{timestamp:string}>(
        `SELECT to_char(clock_timestamp() AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS timestamp`);
      const revoked:Guardian={...row,active:false,revision:Math.min(2147483647,row.revision+1),
        actorUserId:null,reason:"membership_removed",updatedAt:now.timestamp};
      current.set(key(revoked),revoked);
      const {updatedAt,...fields}=revoked;
      const event:GuardianHistory={...fields,id:randomUUID(),originalChildContactId:previousRow.childContactId,recordedAt:updatedAt};
      storedHistory.set(event.id,event);
    }else current.set(key(row),row);
  }
  for(const row of current.values())if(!contactIds.has(row.childContactId)||row.active&&!userIds.has(row.guardianUserId))throw new Error(malformed);
  const currentRows=[...current.values()],historyRows=[...storedHistory.values()];
  for(let offset=0;offset<currentRows.length;offset+=200)await db.query(`INSERT INTO privacy_consent_guardian_authorizations
    (department_id,child_contact_id,guardian_user_id,revision,active,guardian_display_name,actor_user_id,reason,updated_at)
    SELECT $1,row."childContactId",row."guardianUserId",row.revision,row.active,row."guardianDisplayName",row."actorUserId",row.reason,row."updatedAt"
    FROM jsonb_to_recordset($2::jsonb) row("childContactId" uuid,"guardianUserId" uuid,revision integer,active boolean,
      "guardianDisplayName" text,"actorUserId" uuid,reason text,"updatedAt" timestamptz)`,[departmentId,JSON.stringify(currentRows.slice(offset,offset+200))]);
  for(let offset=0;offset<historyRows.length;offset+=200)await db.query(`INSERT INTO privacy_consent_guardian_authorization_history
    (id,department_id,child_contact_id,original_child_contact_id,guardian_user_id,revision,active,guardian_display_name,actor_user_id,reason,recorded_at)
    SELECT row.id,$1,row."childContactId",row."originalChildContactId",row."guardianUserId",row.revision,row.active,row."guardianDisplayName",row."actorUserId",row.reason,row."recordedAt"
    FROM jsonb_to_recordset($2::jsonb) row(id uuid,"childContactId" uuid,"originalChildContactId" uuid,"guardianUserId" uuid,revision integer,active boolean,
      "guardianDisplayName" text,"actorUserId" uuid,reason text,"recordedAt" timestamptz)`,[departmentId,JSON.stringify(historyRows.slice(offset,offset+200))]);
  return currentRows.length+historyRows.length;
}

export async function restoreCoreSupportOperators(db:Db,departmentId:string,source:CoreGuardianSupportSnapshot|undefined,userIdMap:Map<string,string>) {
  const mapped=(source?.supportOperators??[]).map(id=>userIdMap.get(id));
  if(mapped.some(id=>!id)||new Set(mapped).size!==mapped.length)throw new Error(supportConflict);
  const {rows:[installation]}=await db.query<{id:string}>("SELECT installation_id AS id FROM departments WHERE id=$1",[departmentId]);
  if(!installation)throw new Error(malformed);
  const {rows:conflicts}=await db.query<{id:string}>(`SELECT account.id FROM app_users account WHERE
    (account.id=ANY($1::uuid[]) OR (account.support_managed AND EXISTS(SELECT 1 FROM department_memberships m WHERE m.user_id=account.id AND m.department_id=$2)))
    AND (account.role<>'user' OR account.is_service_user OR account.is_demo_account OR 'server_manage'=ANY(account.server_permissions)
      OR EXISTS(SELECT 1 FROM department_memberships m WHERE m.user_id=account.id AND m.role='site_admin')
      OR EXISTS(SELECT 1 FROM app_users service WHERE service.service_user_owner_id=account.id))`,[mapped,departmentId]);
  if(conflicts.length)throw new Error(supportConflict);
  if(!mapped.length)return 0;
  const {rows:changed}=await db.query<{id:string}>(
    "UPDATE app_users SET support_managed=true,api_key_hash=NULL WHERE id=ANY($1::uuid[]) AND NOT support_managed RETURNING id",[mapped]);
  for(const {id} of changed){
    await db.query("DELETE FROM auth_sessions WHERE user_id=$1",[id]);
    await db.query("DELETE FROM auth_mfa_pending WHERE user_id=$1",[id]);
    await db.query("UPDATE account_setup_invitations SET revoked_at=clock_timestamp(),revoked_by=NULL WHERE user_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL",[id]);
    await db.query("UPDATE installation_support_access_grants SET revoked_at=clock_timestamp(),revoked_by_user_id=NULL WHERE installation_id=$1 AND operator_user_id=$2 AND revoked_at IS NULL",[installation.id,id]);
    const {rows:[state]}=await db.query<{revision:number}>(`INSERT INTO installation_support_state(installation_id,revision) VALUES($1,1)
      ON CONFLICT(installation_id) DO UPDATE SET revision=installation_support_state.revision+1,updated_at=clock_timestamp() RETURNING revision`,[installation.id]);
    await db.query(`INSERT INTO installation_support_access_audit(id,installation_id,revision,action,operator_user_id,detail)
      VALUES($1,$2,$3,'operator_marked',$4,'{"source":"standby_restore"}'::jsonb)`,[randomUUID(),installation.id,state.revision,id]);
  }
  return mapped.length;
}

export async function verifyCoreGuardianSupport(db:Db,departmentId:string,version:number,source:CoreGuardianSupportSnapshot|undefined,userIdMap:Map<string,string>) {
  await validateCoreGuardianSupportTarget(db,departmentId,version,source);
  if(!source)return true;
  const local=await readLocalGuardians(db,departmentId);
  const current=new Map(local.current.map(row=>[key(row),row]));
  const historyRows=new Map(local.history.map(row=>[row.id,row]));
  const historicalMap=historicalGuardianMappings(source.guardians.history,local.history,userIdMap);
  const currentOkay=source.guardians.current.map(row=>mapGuardian(row,historicalMap)).every(row=>{const found=current.get(key(row));return found&&equal(found,row);});
  const historyOkay=source.guardians.history.map(row=>mapGuardian(row,historicalMap)).every(row=>{const found=historyRows.get(row.id);return found&&equal(found,row);});
  const supportIds=source.supportOperators.map(id=>userIdMap.get(id)??id);
  const support=await db.query("SELECT account.id FROM app_users account JOIN department_memberships member ON member.user_id=account.id WHERE member.department_id=$1 AND account.id=ANY($2::uuid[]) AND account.support_managed",[departmentId,supportIds]);
  return currentOkay&&historyOkay&&support.rowCount===supportIds.length;
}
