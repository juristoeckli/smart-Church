import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { identifiableAssignment } from "../src/modules/churchtools-sync/visible-staffing.ts";
import Fastify from "fastify";
import { Client } from "pg";
import { registerServiceEventFilesRoutes } from "../src/service-event-files.ts";

if (!process.env.FILE_TEST_DATABASE_URL) throw Error("Supply an empty test database.");
const db = new Client({connectionString:process.env.FILE_TEST_DATABASE_URL});
const dept=randomUUID(), event=randomUUID(), user=randomUUID();
const app=Fastify();
await db.connect();
try {
  await db.query(`BEGIN;
    CREATE TABLE public.wiki_pages(id uuid,department_id uuid,status text,audience text,audience_group_id uuid);
    CREATE TABLE public.wiki_page_files(page_id uuid,department_id uuid,file_id uuid,managers_only boolean);
    CREATE FUNCTION public.smart_church_group_visible(uuid,uuid,uuid) RETURNS boolean LANGUAGE SQL AS 'SELECT false';
    CREATE TEMP TABLE service_events(id uuid,department_id uuid,cancelled_at timestamp,source_system text,positions jsonb);
    CREATE TEMP TABLE stored_files(id uuid,department_id uuid,title text,file_name text,file_size int,deleted_at timestamp);
    CREATE TEMP TABLE service_event_files(department_id uuid,event_id uuid,file_id uuid);
    CREATE TEMP TABLE department_memberships(contact_id uuid,department_id uuid,user_id uuid);
    CREATE TEMP TABLE contacts(id uuid,department_id uuid,archived_at timestamp);
    CREATE TEMP TABLE event_position_responses(event_id uuid,position_index int,contact_id uuid,status text);
    CREATE TEMP TABLE group_members(contact_id uuid,group_id uuid,status text);`);
  await db.query("INSERT INTO service_events VALUES ($1,$2,NULL,NULL,'[]')",[event,dept]);
  await db.query("INSERT INTO stored_files SELECT gen_random_uuid(),$1,'Chart',n||'.pdf',1,NULL FROM generate_series(1,103) n",[dept]);
  await db.query("INSERT INTO service_event_files SELECT department_id,$1,id FROM stored_files WHERE file_name='1.pdf'",[event]);
  await db.query("INSERT INTO wiki_page_files SELECT gen_random_uuid(),department_id,id,true FROM stored_files WHERE file_name='2.pdf'");
  registerServiceEventFilesRoutes(app,{pool:{
    query:db.query.bind(db),
    connect:async()=>({release(){},query:(sql,args)=>db.query(
      ({BEGIN:"SAVEPOINT mutation",COMMIT:"RELEASE SAVEPOINT mutation",ROLLBACK:"ROLLBACK TO SAVEPOINT mutation"})[sql] ?? sql,args)})
  },validateMutation:()=>true,lockDepartmentForWrite:async()=>true,available:()=>true,resolveScope:async (req,reply,manage)=>{
    if(manage && req.headers.volunteer){reply.code(403).send();return null;}
    req.authenticatedUser={id:user};req.activeDepartmentPermissions=req.headers.volunteer ? [] : ["events_manage"];return dept;
  }});
  async function read(query,status=200){
    const result=await app.inject({url:"/api/events/"+event+"/files?"+query});
    assert.equal(result.statusCode,status,result.body);
    return result.json();
  }
  const first=await read(""),last=await read("page=2");
  assert.equal(first.available.length,100);
  assert.equal(first.hasMore,true);
  assert.equal(last.hasMore,false);
  assert.deepEqual(last.attached.map(f=>f.fileName),["1.pdf"]);
  const files=new Set([...first.available,...last.available].map(f=>f.fileName));
  assert.equal(files.size,101);
  assert.ok(!files.has("2.pdf")&&!files.has("1.pdf"));
  assert.equal((await read("search=103.PDF")).available.length,1);
  await read("page=0",400);
  await db.query(`ALTER TABLE service_events ADD title text DEFAULT 'Service', ADD event_date date DEFAULT CURRENT_DATE,
    ADD kind text DEFAULT 'service', ADD start_time time DEFAULT '10:00', ADD is_all_day boolean DEFAULT false;
    ALTER TABLE service_event_files ADD attached_by uuid, ADD PRIMARY KEY(department_id,event_id,file_id)`);
  const other=randomUUID(),file=first.available[0].id;
  await db.query("INSERT INTO service_events(id,department_id) VALUES ($1,$2)",[other,dept]);
  const path="/api/events/"+event+"/files/";
  const {reviewHash}= (await app.inject({url:path+"same-day-events"})).json();
  const submit=(eventIds,headers={})=>app.inject({url:path+file+"/same-day/selected",method:"POST",headers,payload:{reviewHash,eventIds}});
  for(const ids of [[],[other,other],[other,randomUUID()]]) assert.equal((await submit(ids)).statusCode,400);
  assert.ok([403,404].includes((await submit([other],{volunteer:"yes"})).statusCode));
  const saved=await submit([other]);
  assert.equal(saved.statusCode,200,saved.body);
  assert.equal(saved.json().eventCount,1);
  assert.equal(saved.json().addedCount,1);
  assert.equal((await submit([other])).json().addedCount,0);
  const review=await app.inject({url:path+"same-day-events?fileId="+file});
  assert.equal(review.statusCode,200,review.body);
  assert.equal(review.json().reviewHash,reviewHash);
  assert.deepEqual(review.json().events.filter(e=>e.alreadyAttached).map(e=>e.id),[other]);
  const hidden=(await db.query("SELECT id FROM stored_files WHERE file_name='2.pdf'")).rows[0].id;
  assert.equal((await app.inject({url:path+"same-day-events?fileId="+hidden})).statusCode,404);
  await db.query("UPDATE service_events SET title='Changed' WHERE id=$1",[other]);
  assert.equal((await submit([event])).statusCode,409);
  assert.deepEqual((await db.query("SELECT event_id FROM service_event_files WHERE file_id=$1",[file])).rows,[{event_id:other}]);
  console.log("PASS selected same-day attachments");
  const contactId=randomUUID();
  await db.query("ALTER TABLE stored_files ADD file_data bytea DEFAULT decode('616263','hex')");
  await db.query("INSERT INTO contacts VALUES ($1,$2,NULL)",[contactId,dept]);
  await db.query("INSERT INTO department_memberships VALUES ($1,$2,$3)",[contactId,dept,user]);
  async function checkAccess(positions,expected){
    await db.query("UPDATE service_events SET positions=$1",[JSON.stringify(positions)]);
    const url="/api/events/"+event+"/files", headers={volunteer:"yes"};
    const list=await app.inject({url,headers});
    assert.equal(list.statusCode,expected,list.body);
    const download=await app.inject({url:url+"/"+first.attached[0].id+"/download",headers});
    assert.equal(download.statusCode,expected,download.body);
    if(expected===200){
      assert.deepEqual(list.json().available,[]);
      assert.deepEqual(list.json().attached,first.attached);
      assert.equal(download.body,"abc");
    }
  }
  assert.equal(identifiableAssignment({contactId}),true);
  await checkAccess([],404);
  await checkAccess([{contactId}],200);
  for(const hidden of [{churchToolsStaffingConcealed:true},{churchToolsUnresolvedAssignee:true},
    {sourceAssigneeName:"Name hidden in ChurchTools"},{sourcePastorName:" Assigned in ChurchTools (name unavailable) "},
    {assigneeName:"Name hidden in ChurchTools"},{sourceResponseStatus:"declined"}]){
    assert.equal(identifiableAssignment({contactId,...hidden}), Boolean(hidden.sourceResponseStatus));
    await checkAccess([{contactId,...hidden}],404);
  }
  await checkAccess([{contactId,churchToolsStaffingConcealed:true},{contactId}],200);
  await db.query("INSERT INTO event_position_responses VALUES ($1,1,$2,'declined')",[event,contactId]);
  await checkAccess([{contactId,churchToolsStaffingConcealed:true},{contactId}],404);
  assert.deepEqual((await read("")).attached,first.attached);
  await db.query("UPDATE service_events SET cancelled_at=now()");
  await checkAccess([{contactId}],404);
  console.log("PASS volunteer file listing and downloads, hidden assignments, declines and cancellation");
  console.log("PASS event file paging, duplicate titles, attachment visibility, search and restricted files");
} finally {
  await db.query("ROLLBACK");
  await db.end();
  await app.close();
}
