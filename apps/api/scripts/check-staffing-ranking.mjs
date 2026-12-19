import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerMultiEventStaffing } from "../src/event-multi-event-staffing.ts";
import Fastify from "fastify";
import { registerStaffingSuggestions } from "../src/event-staffing-suggestions.ts";

export async function checkStaffingRanking(db, dept, target, overlapping) {
  await db.query(`
    ALTER TABLE contacts ADD status text DEFAULT 'member';
    ALTER TABLE church_groups ADD status text DEFAULT 'active';
    CREATE TEMP TABLE service_staffing_roles(id uuid,department_id uuid,only_assign_from_groups boolean);
    CREATE TEMP TABLE service_staffing_role_candidate_groups(department_id uuid,staffing_role_id uuid,group_id uuid);
    CREATE TEMP TABLE service_staffing_role_candidate_tags(department_id uuid,staffing_role_id uuid);
    CREATE TEMP TABLE service_volunteer_qualifications(id uuid,department_id uuid,active boolean,requires_verification boolean);
    CREATE TEMP TABLE contact_service_qualifications(department_id uuid,qualification_id uuid,contact_id uuid,verified_at timestamptz,expires_on date);
    CREATE TEMP TABLE service_duty_preferences(department_id uuid,staffing_role_id uuid,contact_id uuid,maximum_per_month int,time_preference text,spouse_preference text);
    CREATE TEMP TABLE user_relationships(relationship text,user_id uuid,related_user_id uuid);
    CREATE TEMP TABLE event_staffing_request_history(department_id uuid,event_id uuid,contact_id uuid,status text);
    CREATE FUNCTION pg_temp.smart_church_group_visible(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';
  `);
  const app = Fastify(), contactId = randomUUID();
  await db.query("UPDATE contacts SET archived_at=now() WHERE department_id=$1",[dept]);
  await db.query("INSERT INTO contacts(id,department_id,first_name) VALUES($1,$2,'Candidate')",[contactId,dept]);
  const client = {
    query: (sql,args) => db.query(sql.replaceAll("smart_church_group_visible(", "pg_temp.smart_church_group_visible("),args),
    release() {}
  };
  registerStaffingSuggestions(app,{
    pool:{ connect:async()=>client }, available:()=>true,
    resolveScope:async request=>{
      request.activeDepartmentPermissions=request.headers.manager?["events_manage"]:[];
      request.authenticatedUser={id:randomUUID()};
      return dept;
    }
  });
  const manager=randomUUID();
  registerMultiEventStaffing(app,{
    pool:{connect:async()=>client}, available:()=>true, validateMutation:()=>true,
    lockDepartmentForWrite:async()=>true, validateQualifications:async()=>null, validateCandidateGroup:async()=>null,
    resolveScope:async request=>{ request.authenticatedUser={id:manager}; return dept; }
  });
  try {
    const url="/api/events/"+target+"/staffing-suggestions?positions=0";
    assert.equal((await app.inject({url})).statusCode,403);
    for (const [flags,count] of [[{sourceResponseStatus:"accepted"},1],[{sourceResponseStatus:"pending"},1],
      [{sourceResponseStatus:"declined"},0],[{churchToolsStaffingConcealed:true},0],[{churchToolsUnresolvedAssignee:true},0]]) {
      await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([{name:"Audio",contactId,...flags}]),overlapping]);
      const res=await app.inject({url,headers:{manager:"yes"}});
      assert.equal(res.statusCode,200,res.body);
      const [candidate]=res.json().candidates;
      assert.equal(candidate.contactId,contactId);
      assert.equal(candidate.workload.currentMonth,count);
      assert.equal(candidate.reasons.some(r=>r.code==="overlapping-duty"),Boolean(count));
    }
    console.log("PASS staffing ranking access, imported responses, workload and overlap privacy");
    const staffingRoleId=randomUUID();
    await db.query("ALTER TABLE service_staffing_roles ADD archived_at timestamp; ALTER TABLE event_position_responses ADD updated_at timestamp");
    await db.query("INSERT INTO service_staffing_roles VALUES($1,$2,false,null)",[staffingRoleId,dept]);
    await db.query("UPDATE service_events SET title='Sunday',room='Studio',positions=$1 WHERE id=ANY($2::uuid[])",
      [JSON.stringify([{name:"Audio",staffingRoleId}]),[target,overlapping]]);
    const preview=async(eventIds, expectedRevision)=>{
      const res=await app.inject({method:"POST",url:"/api/events/staffing-bulk/"+(expectedRevision?"apply":"preview"),
        payload:{contactId,staffingRoleId,eventIds,occupied:"skip",expectedRevision}});
      assert.equal(res.statusCode,expectedRevision?409:200,res.body);
      return res.json();
    };
    const both=await preview([target,overlapping]);
    assert.deepEqual(both.rows.map(row=>[row.startTime,row.room,row.status]),[["00:00","Studio","ready"],["00:15","Studio","ineligible"]]);
    assert.deepEqual(both.rows[1].reasons,["batch-overlap"]);
    const later=await preview([overlapping]);
    assert.equal(later.readyCount,1);
    assert.notEqual(later.revision,both.revision);
    await preview([overlapping],both.revision);
    await db.query("UPDATE service_events SET room='Hall' WHERE id=$1",[overlapping]);
    await preview([overlapping],later.revision);
    console.log("PASS bulk preview overlap, subset, room and stale revision protection");
  } finally { await app.close(); }
}
