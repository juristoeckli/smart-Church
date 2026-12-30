// Run against a disposable local PostgreSQL cluster with CREATEDB privileges.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import Fastify from "fastify";
import pg from "pg";
import { availableClaimEvents } from "../src/event-staffing-suggestions.ts";
import { registerDutyClaimRoutes } from "../src/event-duty-claim.ts";

const url = new URL(process.env.DUTY_TEST_DATABASE_URL);
assert.ok(["127.0.0.1", "localhost"].includes(url.hostname));
const admin = new pg.Client({ connectionString: url.href });
const name = "claim_test_" + randomUUID().replaceAll("-", "");
await admin.connect();
try {
  await admin.query("CREATE DATABASE " + name);
  url.pathname = "/" + name;
  const pool = new pg.Pool({connectionString:url.href});
  const app = Fastify();
  try {
    const dir = new URL("../migrations/", import.meta.url);
    for (const file of (await readdir(dir)).filter(f=>f.endsWith(".sql")).sort()) {
      await pool.query(await readFile(new URL(file,dir),"utf8"));
    }
    // Exercise the upgrade path too, with the refresh timestamp already present.
    const upgrade = await pool.connect();
    try {
      await upgrade.query(`BEGIN;
        CREATE TEMP TABLE churchtools_sync_settings(department_id int, enabled boolean, last_sync_attempt_at timestamptz);
        CREATE TEMP TABLE resource_bookings(department_id int, source_system text);
        INSERT INTO churchtools_sync_settings VALUES (1,true,now()),(2,false,now()),(3,true,now());
        INSERT INTO resource_bookings VALUES (3,'churchtools')`);
      await upgrade.query(await readFile(new URL("231_schedule_initial_churchtools_booking_sync.sql",dir),"utf8"));
      assert.deepEqual((await upgrade.query("SELECT department_id FROM churchtools_sync_settings WHERE last_sync_attempt_at IS NULL")).rows,
        [{department_id:1}]);
    } finally {
      await upgrade.query("ROLLBACK");
      upgrade.release();
    }
    const [dept, group, role, event] = Array.from({length:4}, ()=>randomUUID());
    await pool.query("INSERT INTO departments(id,name,installation_id) SELECT $1,'Claim test',id FROM installations WHERE is_current",[dept]);
    await pool.query("INSERT INTO church_groups(id,department_id,name) VALUES($1,$2,'Team')",[group,dept]);
    await pool.query("INSERT INTO service_staffing_roles(id,department_id,name,allow_self_claim) VALUES($1,$2,'Audio',true)",[role,dept]);
    await pool.query("INSERT INTO service_staffing_role_candidate_groups(department_id,staffing_role_id,group_id,self_claim_allowed) VALUES($1,$2,$3,true)",[dept,role,group]);
    const members = [randomUUID(),randomUUID()];
    for (const id of members) {
      await pool.query("INSERT INTO app_users(id,username,display_name,role,password_hash,must_change_password) VALUES($1,$2,'Test','user','unused',false)",[id,"member"+members.indexOf(id)]);
      await pool.query("INSERT INTO contacts(id,department_id,first_name,last_name,status) VALUES($1,$2,'Test','Member','member')",[id,dept]);
      await pool.query("INSERT INTO department_memberships(user_id,department_id,contact_id,role) VALUES($1,$2,$1,'member')",[id,dept]);
      await pool.query("INSERT INTO group_members(group_id,contact_id,status) VALUES($1,$2,'active')",[group,id]);
    }
    const slots = [{name:"Welcome"},{name:"Audio",staffingRoleId:role}];
    await pool.query(`INSERT INTO service_events(id,department_id,title,event_date,start_time,end_time,location,kind,positions)
      VALUES($1,$2,'Test',current_date+10,'10:00','11:00','Hall','service',$3)`,[event,dept,JSON.stringify(slots)]);
    app.addHook("preHandler", async request => { request.authenticatedUser = { id:request.headers["x-test-user"] }; });
    // Both requests must hold separate live transactions before either can lock the event.
    let arrivals = 0;
    const barrier = Promise.withResolvers();
    const timeout = setTimeout(()=>barrier.reject(new Error("Second claim did not arrive")), 5000);
    timeout.unref();
    registerDutyClaimRoutes(app, {
      pool, available:()=>true, resolveScope:async()=>dept, validateMutation:()=>true,
      lockDepartmentForWrite:async()=>{
        if (++arrivals === 2) {
          clearTimeout(timeout);
          barrier.resolve();
        }
        await barrier.promise;
        return true;
      },
      validateQualifications:async()=>null
    });
    const claim = id => app.inject({method:"POST",url:"/api/events/"+event+"/positions/1/claim",
      headers:{"x-test-user":id},payload:{expectedPositionName:"Audio",staffingRoleId:role}});
    const results = await Promise.all(members.map(claim));
    assert.deepEqual(results.map(r=>r.statusCode).sort(),[201,409],results.map(r=>r.body).join(" "));
    const winner = members[results.findIndex(r=>r.statusCode===201)];
    const other = members.find(id=>id!==winner);
    const [overlap, adjacent, away] = [randomUUID(),randomUUID(),randomUUID()];
    await pool.query(`INSERT INTO service_events(id,department_id,title,event_date,start_time,end_time,location,kind,positions)
      VALUES ($1,$4,'Overlap',current_date+10,'10:59','11:30','Hall','service',$5),
        ($2,$4,'Adjacent',current_date+10,'11:00','12:00','Hall','service',$5),
        ($3,$4,'Overnight',current_date+11,'23:00','00:30','Hall','service',$5)`,
      [overlap,adjacent,away,dept,JSON.stringify(slots)]);
    await pool.query(`INSERT INTO event_volunteer_absences(id,department_id,contact_id,starts_on,ends_on)
      VALUES($1,$2,$3,current_date+12,current_date+12)`,[randomUUID(),dept,winner]);
    await assert.rejects(pool.query("UPDATE service_events SET end_time=start_time WHERE id=$1",[away]),
      {code:"23514",constraint:"service_events_distinct_times"});
    const candidates = [overlap,adjacent,away];
    assert.deepEqual(await availableClaimEvents(pool,dept,winner,candidates),new Set([adjacent]));
    assert.deepEqual(await availableClaimEvents(pool,dept,other,candidates),new Set(candidates));
    assert.deepEqual((await pool.query("SELECT positions FROM service_events WHERE id=$1",[event])).rows[0].positions,
      [slots[0],{...slots[1],contactId:winner}]);
    await pool.query(`INSERT INTO event_volunteer_absences(id,department_id,contact_id,starts_on,ends_on,starts_at,ends_at)
      SELECT $1,$2,$3,current_date+10,current_date+10,
        (current_date+10+time '11:30') AT TIME ZONE time_zone,
        (current_date+10+time '11:45') AT TIME ZONE time_zone FROM departments WHERE id=$2`,[randomUUID(),dept,other]);
    assert.deepEqual(await availableClaimEvents(pool,dept,other,candidates),new Set([overlap,away]));
    for (const table of ["event_position_responses","event_staffing_request_history"]) {
      const rows = await pool.query("SELECT position_index,contact_id,status FROM "+table+" WHERE event_id=$1",[event]);
      assert.deepEqual(rows.rows,[{position_index:1,contact_id:winner,status:"accepted"}]);
    }
  } finally {
    await app.close();
    await pool.end();
    await admin.query("DROP DATABASE " + name);
  }
} finally {
  await admin.end();
}
