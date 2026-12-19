import type {PoolClient} from "pg";
import {isDeepStrictEqual} from "node:util";

type Db=Pick<PoolClient,"query">;
type Row=Record<string,unknown>;
const columns="id,department_id,contact_id,user_id,recipient_hash,policy_revision,status,attempt_count,created_at,next_attempt_at,claimed_at,completed_at";
const keys=columns.split(",");
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const statuses=["pending","claimed","sent","skipped","failed","uncertain"] as const;
const isId=(value:unknown):value is string=>typeof value==="string"&&uuid.test(value);
function timestamp(value:unknown){
  const date=value instanceof Date?value:typeof value==="string"?new Date(value):null;
  if(!date||!Number.isFinite(date.getTime()))throw new Error("A privacy notice timestamp is invalid.");
  const iso=date.toISOString();
  if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(iso)||(typeof value==="string"&&value!==iso))throw new Error("A privacy notice timestamp is not canonical.");
  return iso;
}
export function privacyNoticeRows(version:number,input:unknown):Row[]{
  if(version<7){
    if(input!==undefined)throw new Error("An older Email Delivery snapshot contains unsupported privacy notice jobs.");
    return [];
  }
  if(!Array.isArray(input)||input.length>100_000)throw new Error("The privacy notice queue is invalid or exceeds supported limits.");
  const subjects=new Set<string>(),ids=new Set<string>();
  return input.map(raw=>{
    if(!raw||typeof raw!=="object"||Array.isArray(raw)||Object.keys(raw).length!==keys.length||!keys.every(key=>Object.hasOwn(raw,key)))throw new Error("A privacy notice job is invalid.");
    const row=raw as Row;
    const {id,department_id,contact_id,user_id,recipient_hash,policy_revision,status,attempt_count}=row;
    if(!isId(id)||!isId(department_id)||!(contact_id===null||isId(contact_id))||!(user_id===null||isId(user_id))
      ||(contact_id===null)===(user_id===null)||typeof recipient_hash!=="string"||!/^[0-9a-f]{64}$/.test(recipient_hash)
      ||typeof policy_revision!=="number"||!Number.isInteger(policy_revision)||policy_revision<1||policy_revision>2147483647
      ||typeof attempt_count!=="number"||!Number.isInteger(attempt_count)||attempt_count<0||attempt_count>8
      ||!(statuses as readonly unknown[]).includes(status))throw new Error("A privacy notice job has invalid metadata.");
    const key=department_id+":"+(contact_id===null?"user:"+user_id:"contact:"+contact_id);
    if(ids.has(id)||subjects.has(key))throw new Error("The privacy notice queue contains duplicate jobs.");
    ids.add(id);subjects.add(key);
    const created_at=timestamp(row.created_at),next_attempt_at=timestamp(row.next_attempt_at);
    const claimed_at=row.claimed_at===null?null:timestamp(row.claimed_at);
    const completed_at=row.completed_at===null?null:timestamp(row.completed_at);
    if((status==="pending"||status==="claimed")!==(completed_at===null)
      ||(status==="claimed"&&(!claimed_at||attempt_count===0))
      ||(status==="pending"&&(claimed_at!==null||attempt_count>=8))
      ||next_attempt_at<created_at||(claimed_at!==null&&claimed_at<created_at)||(completed_at!==null&&completed_at<created_at))
      throw new Error("A privacy notice job has invalid delivery state.");
    return {id,department_id,contact_id,user_id,recipient_hash,policy_revision,status,attempt_count,created_at,next_attempt_at,claimed_at,completed_at};
  }).sort((a,b)=>String(a.id).localeCompare(String(b.id)));
}
export async function loadPrivacyNoticeRows(client:Db,departmentId:string){
  const {rows}=await client.query(`SELECT ${columns} FROM privacy_notice_jobs WHERE department_id=$1 ORDER BY id LIMIT 100001`,[departmentId]);
  return privacyNoticeRows(7,rows);
}
export function mappedPrivacyNoticeRows(rows:Row[],departmentId:string,map:Map<string,string>=new Map()){
  return rows.map(row=>({...row,department_id:departmentId,user_id:typeof row.user_id==="string"?(map.get(row.user_id)??row.user_id):null}));
}
export async function protectPrivacyNoticeRows(client:Db,departmentId:string,version:number,rows:Row[]){
  const existing=await loadPrivacyNoticeRows(client,departmentId);
  if(version<7&&existing.length)throw new Error("The older Email Delivery snapshot omits existing privacy notice jobs.");
  const incoming=new Map(rows.map(row=>[row.id,row]));
  for(const previous of existing){
    const next=incoming.get(previous.id);
    if(!next)continue; // A deleted source subject can remove its job.
    if(previous.status!=="pending"&&previous.status!=="claimed"&&(next.status==="pending"||next.status==="claimed"))
      throw new Error("The privacy notice snapshot would resubmit a terminal delivery.");
    if(previous.recipient_hash!==next.recipient_hash||previous.created_at!==next.created_at||previous.policy_revision!==next.policy_revision)
      throw new Error("The privacy notice snapshot changes an existing job's identity.");
  }
}
export async function restorePrivacyNoticeRows(client:Db,departmentId:string,rows:Row[],userIdMap:Map<string,string>){
  const mapped=mappedPrivacyNoticeRows(rows,departmentId,userIdMap);
  await client.query("DELETE FROM privacy_notice_jobs WHERE department_id=$1",[departmentId]);
  if(mapped.length)await client.query(`INSERT INTO privacy_notice_jobs(${columns})
      SELECT ${columns} FROM jsonb_to_recordset($1::jsonb) AS row(id uuid,department_id uuid,contact_id uuid,user_id uuid,
      recipient_hash text,policy_revision integer,status text,attempt_count integer,created_at timestamptz,next_attempt_at timestamptz,claimed_at timestamptz,completed_at timestamptz)`,
    [JSON.stringify(mapped)]);
}
export async function verifyPrivacyNoticeRows(client:Db,departmentId:string,rows:Row[],userIdMap?:Map<string,string>){
  return isDeepStrictEqual(mappedPrivacyNoticeRows(rows,departmentId,userIdMap),await loadPrivacyNoticeRows(client,departmentId));
}
