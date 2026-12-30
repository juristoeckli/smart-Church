import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { registerMultiEventStaffing } from "../src/event-multi-event-staffing.ts";
import { syncEventPositionResponses } from "../src/event-position-response-sync.ts";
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
    syncResponses:syncEventPositionResponses,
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
    const preview=async(eventIds, expectedRevision, expectedStatus=expectedRevision?409:200, confirm=false, replacement, mode, slotChoices)=>{
      const res=await app.inject({method:"POST",url:"/api/events/staffing-bulk/"+(expectedRevision?"apply":"preview"),
        payload:{contactId:replacement??contactId,staffingRoleId,eventIds,occupied:mode??(replacement?"replace":"skip"),expectedRevision,confirm,slotChoices}});
      assert.equal(res.statusCode,expectedStatus,res.body);
      return res.json();
    };
    const both=await preview([target,overlapping]);
    assert.deepEqual(both.rows.map(row=>[row.startTime,row.room,row.status]),[["00:00","Studio","ready"],["00:15","Studio","ineligible"]]);
    assert.deepEqual(both.rows[1].reasons,["batch-overlap"]);
    assert.deepEqual(both.rows[1].overlappingEventIds,[target]);
    assert.equal(both.rows[0].overlappingEventIds,undefined);
    await db.query("CREATE TEMP TABLE original_times AS SELECT id,event_date,start_time,end_time,is_all_day FROM service_events WHERE id=ANY($1::uuid[])",[[target,overlapping]]);
    await db.query("UPDATE service_events SET event_date=event_date-1,start_time='23:30',end_time='00:16' WHERE id=$1",[target]);
    const overnight=await preview([overlapping,target]);
    assert.deepEqual(overnight.rows[1].overlappingEventIds,[target]);
    assert.deepEqual(overnight.rows[1].reasons,["batch-overlap"]);
    await db.query("UPDATE service_events SET end_time='00:15' WHERE id=$1",[target]);
    assert.equal((await preview([target,overlapping])).readyCount,2);
    await db.query("UPDATE service_events SET is_all_day=true WHERE id=$1",[overlapping]);
    assert.equal((await preview([target,overlapping])).readyCount,1);
    await db.query("UPDATE service_events SET end_time='00:00' WHERE id=$1",[target]);
    assert.equal((await preview([target,overlapping])).readyCount,2);
    await db.query(`UPDATE service_events e SET event_date=t.event_date,start_time=t.start_time,end_time=t.end_time,
      is_all_day=t.is_all_day FROM original_times t WHERE e.id=t.id; DROP TABLE original_times`);
    console.log("PASS overnight bulk staffing, adjacent shifts and midnight all-day boundaries");
    const later=await preview([overlapping]);
    assert.equal(later.rows[0].overlappingEventIds,undefined);
    assert.equal(later.readyCount,1);
    assert.notEqual(later.revision,both.revision);
    await preview([overlapping],both.revision);
    await db.query("UPDATE service_events SET room='Hall' WHERE id=$1",[overlapping]);
    const stale = await preview([overlapping],later.revision);
    assert.notEqual(stale.preview.revision,later.revision);
    assert.equal(stale.preview.rows[0].room,"Hall");
    assert.deepEqual(stale.preview,await preview([overlapping]));
    console.log("PASS bulk preview overlap, subset, room and stale revision protection");
    await db.query(`
      ALTER TABLE service_events ADD IF NOT EXISTS updated_at timestamptz;
      ALTER TABLE event_position_responses ADD responded_at timestamptz, ADD last_confirmed_reminder_email_sent_at timestamptz,
        ADD last_unanswered_reminder_email_sent_at timestamptz;
      ALTER TABLE event_staffing_request_history ADD id uuid, ADD contact_name text, ADD position_index int,
        ADD position_name text, ADD origin text, ADD decline_reason text, ADD confirmation_comment text;
      ALTER TABLE service_staffing_roles ADD category text;
      ALTER TABLE department_memberships ADD permissions text[];
      ALTER TABLE app_users ADD is_service_user boolean, ADD must_change_password boolean, ADD can_change_password boolean;
      CREATE TEMP TABLE service_staffing_role_watch_jobs(department_id uuid,user_id uuid,staffing_role_id uuid,event_id uuid,
        category_key text,source_service_ref text,mode text,due_at timestamptz);
      CREATE TEMP TABLE service_staffing_role_subscriptions(department_id uuid,user_id uuid,staffing_role_id uuid,mode text);
      CREATE TEMP TABLE service_staffing_categories(department_id uuid, category_key text,member_visible boolean);
    `);
    const fresh=await preview([overlapping]);
    assert.deepEqual(await preview([overlapping],fresh.revision,200),{applied:1,skipped:0,appliedEventIds:[overlapping],skippedEventIds:[]});
    await preview([overlapping],fresh.revision);
    const assignments=await db.query("SELECT id,positions FROM service_events WHERE id=ANY($1::uuid[]) ORDER BY start_time",[[target,overlapping]]);
    assert.deepEqual(assignments.rows.map(row=>row.positions[0].contactId),[undefined,contactId]);
    const history=await db.query("SELECT event_id,status,origin FROM event_staffing_request_history WHERE contact_id=$1",[contactId]);
    assert.deepEqual(history.rows,[{event_id:overlapping,status:"pending",origin:"roster"}]);
    assert.deepEqual((await preview([target])).rows[0].reasons,["overlap"]);
    await db.query("UPDATE service_events SET start_time='03:00',end_time='04:00' WHERE id=$1",[target]);
    const direct=await preview([target],undefined,200,true);
    await preview([target],direct.revision,409,false);
    await preview([target],direct.revision,200,true);
    const replies=await db.query("SELECT event_id,status,responded_at IS NOT NULL AS answered FROM event_position_responses WHERE contact_id=$1 ORDER BY status",[contactId]);
    assert.deepEqual(replies.rows,[{event_id:target,status:"accepted",answered:true},{event_id:overlapping,status:"pending",answered:false}]);
    const replacement=randomUUID(), partner=randomUUID();
    await db.query("INSERT INTO contacts(id,department_id,first_name) VALUES($1,$2,'Replacement'),($3,$2,'Partner')",[replacement,dept,partner]);
    await db.query("UPDATE service_events SET positions=positions || $1::jsonb WHERE id=$2",
      [JSON.stringify([{name:"Video",contactId:partner}]),target]);
    await db.query("INSERT INTO event_position_responses(event_id,position_index,contact_id,status) VALUES($1,1,$2,'accepted')",[target,partner]);
    await db.query(`CREATE TEMP TABLE event_position_swap_requests(
      id uuid DEFAULT gen_random_uuid(),event_id uuid,target_event_id uuid,from_position_index int,to_position_index int,
      requester_contact_id uuid,target_contact_id uuid,status text,responded_at timestamptz)`);
    await db.query(`INSERT INTO event_position_swap_requests(event_id,target_event_id,from_position_index,to_position_index,requester_contact_id,target_contact_id,status)
      VALUES ($1,null,0,1,$3,$4,'pending'),($2,$1,1,0,$4,$3,'pending'),($1,$2,1,0,$4,$3,'pending'),($1,null,0,1,$3,$4,'declined')`,
      [target,overlapping,contactId,partner]);
    const replace=async(revision,status=200)=>preview([target],revision,status,false,replacement);
    const before=await replace();
    assert.equal(before.rows[0].pendingSwaps,2);
    assert.ok(!JSON.stringify(before).includes(partner));
    await db.query("UPDATE event_position_swap_requests SET id=gen_random_uuid() WHERE status='pending'");
    await replace(before.revision,409);
    const refreshed=await replace();
    assert.deepEqual(await replace(refreshed.revision),{applied:1,skipped:0,appliedEventIds:[target],skippedEventIds:[]});
    const changes=await db.query("SELECT status,responded_at IS NOT NULL AS answered FROM event_position_swap_requests ORDER BY status");
    assert.deepEqual(changes.rows.map(r=>[r.status,r.answered]),[["cancelled",true],["cancelled",true],["declined",false],["pending",false]]);
    const retained=await db.query("SELECT contact_id,status FROM event_position_responses WHERE event_id=$1 ORDER BY position_index",[target]);
    assert.deepEqual(retained.rows,[{contact_id:replacement,status:"pending"},{contact_id:partner,status:"accepted"}]);
    const transitions=await db.query("SELECT contact_id,status FROM event_staffing_request_history WHERE event_id=$1 ORDER BY status",[target]);
    assert.deepEqual(transitions.rows.map(r=>[r.contact_id,r.status]),[[contactId,"accepted"],[replacement,"pending"],[contactId,"reassigned"]]);
    const cover=async(revision,status=200)=>preview([target,overlapping],revision,status,false,partner,"cover");
    const pending=await cover();
    assert.equal(pending.readyCount,0);
    assert.deepEqual(pending.rows.map(r=>r.positions[0].response),["pending","pending"]);
    await db.query("UPDATE event_position_responses SET status='accepted' WHERE event_id=$1 AND position_index=0",[target]);
    await db.query("UPDATE event_position_responses SET status='declined' WHERE event_id=$1 AND position_index=0",[overlapping]);
    const offer=await cover();
    assert.deepEqual(offer.rows.map(r=>[r.status,r.positions[0].response]),[["ready","declined"],["occupied","accepted"]]);
    await db.query("UPDATE event_position_responses SET contact_id=$1 WHERE event_id=$2 AND position_index=0",[replacement,overlapping]);
    assert.equal((await cover()).readyCount,0,"a previous volunteer's decline must not allow replacement");
    await cover(offer.revision,409);
    await db.query("UPDATE event_position_responses SET contact_id=$1 WHERE event_id=$2 AND position_index=0",[contactId,overlapping]);
    assert.deepEqual(await cover((await cover()).revision),{applied:1,skipped:1,appliedEventIds:[overlapping],skippedEventIds:[target]});
    const covered=await db.query("SELECT id,positions FROM service_events WHERE id=ANY($1::uuid[]) ORDER BY start_time",[[target,overlapping]]);
    assert.deepEqual(covered.rows.map(r=>r.positions[0].contactId),[partner,replacement]);
    await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([{name:"Audio",staffingRoleId}]),target]);
    assert.equal((await cover()).readyCount,1);
    console.log("PASS cover mode fills vacancies and declined slots while preserving pending and accepted responses");
    console.log("PASS replacement preview, changed swaps, cross-event cancellation, retained responses and history");
    const audio={name:"Audio",staffingRoleId};
    const setSlots=async slots=>db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify(slots),target]);
    const choose=async index=>preview([target],undefined,200,false,undefined,"skip",[{eventId:target,positionIndex:index}]);
    await setSlots([{...audio,contactId:replacement},audio,{...audio,guestAssigneeName:"Guest"}]);
    const auto=await preview([target]);
    assert.equal(auto.rows[0].positionIndex,1);
    assert.equal(auto.readyCount,1);
    assert.equal((await choose(0)).rows[0].status,"occupied");
    assert.deepEqual((await choose(5)).rows[0].reasons,["invalid-choice"]);
    await setSlots([audio,audio]);
    await preview([target],auto.revision,409);
    assert.equal((await preview([target])).rows[0].status,"choose-slot");
    assert.equal((await choose(1)).rows[0].status,"ready");
    await setSlots([{...audio,contactId},audio]);
    const duplicate = await choose(1);
    assert.equal(duplicate.rows[0].status,"already-assigned");
    assert.equal(duplicate.rows[0].positionIndex,0);
    assert.equal(duplicate.readyCount,0);
    assert.deepEqual(duplicate.rows[0].positions.map(slot => [slot.positionIndex,slot.occupied]), [[0,true],[1,false]]);
    const explicitSlot = [{eventId:target,positionIndex:1}];
    const duplicateCover = await preview([target],undefined,200,false,undefined,"cover",explicitSlot);
    assert.equal(duplicateCover.rows[0].status,"already-assigned");
    await preview([target],duplicateCover.revision,409,false,undefined,"cover",explicitSlot);
    const unchanged = await db.query("SELECT positions FROM service_events WHERE id=$1",[target]);
    assert.deepEqual(unchanged.rows[0].positions,[{...audio,contactId},audio]);
    console.log("PASS duplicate volunteer keeps existing slot and selected vacancy unchanged");
    await setSlots([{...audio,contactId:replacement},{...audio,churchToolsStaffingConcealed:true}]);
    assert.equal((await preview([target])).rows[0].status,"occupied");
    await db.query("UPDATE event_position_responses SET status='declined' WHERE event_id=$1 AND position_index=0",[target]);
    const declined=await preview([target],undefined,200,false,undefined,"cover");
    assert.equal(declined.rows[0].positionIndex,0);
    assert.equal(declined.readyCount,1);
    await preview([target],declined.revision,200,false,undefined,"cover");
    assert.deepEqual((await preview([target])).rows[0].status,"already-assigned");
    console.log("PASS automatic single eligible slot, explicit choices, stale and duplicate protection and declined coverage");
    for (const flag of ["churchToolsStaffingConcealed","churchToolsUnresolvedAssignee"]) {
      await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([{name:"Audio",staffingRoleId,contactId,[flag]:true}]),target]);
      const protectedRow=(await preview([target])).rows[0];
      assert.deepEqual(protectedRow.reasons,["protected-slot"]);
      assert.equal(protectedRow.positions[0].contactName,undefined);
    }
    const ids=[target,overlapping];
    await db.query("UPDATE service_events SET positions=$1 WHERE id=ANY($2::uuid[])",[JSON.stringify([audio]),ids]);
    await db.query("DELETE FROM event_position_responses WHERE event_id=ANY($1::uuid[])",[ids]);
    await db.query("UPDATE service_events SET start_time='03:30',end_time='04:30' WHERE id=$1",[overlapping]);
    const initial=await preview(ids);
    const partial=await preview(ids,initial.revision,200);
    assert.deepEqual(partial,{applied:1,skipped:1,appliedEventIds:[target],skippedEventIds:[overlapping]});
    const responses=async()=> (await db.query("SELECT event_id,contact_id,status FROM event_position_responses WHERE event_id=ANY($1::uuid[])",[ids])).rows;
    assert.deepEqual(await responses(),[{event_id:target,contact_id:contactId,status:"pending"}]);
    const retry=revision=>preview(partial.skippedEventIds,revision,200,false,replacement,"skip");
    await retry((await retry()).revision);
    const saved=await responses();
    assert.equal(saved.length,2);
    assert.deepEqual(saved.find(r=>r.event_id===target),{event_id:target,contact_id:contactId,status:"pending"});
    assert.deepEqual(saved.find(r=>r.event_id===overlapping),{event_id:overlapping,contact_id:replacement,status:"pending"});
    console.log("PASS bulk apply request, confirmation, history, exclusion, replay and protected role privacy");
  } finally { await app.close(); }
}
