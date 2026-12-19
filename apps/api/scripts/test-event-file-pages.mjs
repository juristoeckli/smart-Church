import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
  registerServiceEventFilesRoutes(app,{pool:db,available:()=>true,resolveScope:async req=>{
    req.authenticatedUser={id:user};req.activeDepartmentPermissions=["events_manage"];return dept;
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
  console.log("PASS event file paging, duplicate titles, attachment visibility, search and restricted files");
} finally {
  await db.query("ROLLBACK");
  await db.end();
  await app.close();
}
