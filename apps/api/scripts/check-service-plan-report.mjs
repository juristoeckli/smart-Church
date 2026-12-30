import { isServerModuleEnabled, setServerModuleEnabled } from "../src/modules/module-sdk.ts";
import Fastify from "fastify";
import { archivedResponsiblesSql, confirmedResponsibleChanges } from "../src/service-responsible-counts.ts";
import { registerEventSongUsageReviewRoutes } from "../src/event-song-usage-review.ts";
import { pendingDutiesCurrent } from "../src/modules/notifications/event-staff-preview.ts";
import { loadEventStaffMail, loadStaffSongLists, staffMailActions, staffEventLinkPreview, staffDutyText } from "../src/modules/notifications/event-staff-mail.ts";
import { prepareWorshipAgendaWrite, sanitizeWorshipAgendaSongs } from "../src/worship-agenda-song-access.ts";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function checkServicePlanReport(db, reports, dept, eventId, worksheet, people, reportMember) {
  const welcomeId = randomUUID(), songCueId = randomUUID();
  const song = randomUUID(), arrangement = randomUUID(), foreign = randomUUID();
  const roster = new Map([eventId, foreign].map(id => [id, {
    title: "Same service", eventDate: "01.03.2027", startTime: id === eventId ? "00:05" : null, hasAgenda: id === eventId, staffIds: new Set([song]),
  }]));
  const links = staffMailActions(roster, [eventId, foreign], song, true, "https://example.org", dept, new Set([foreign]));
  assert.deepEqual(links.map(link => link.label), [
    "View run sheet: 01.03.2027 00:05 · Same service", "View event attachments: 01.03.2027 · Same service",
  ]);
  assert.deepEqual(staffEventLinkPreview([eventId, foreign], links), [
    { eventId, agenda: true, attachments: false },
    { eventId: foreign, agenda: false, attachments: true },
  ]);
  assert.deepEqual(staffEventLinkPreview([eventId], []), [{ eventId, agenda: false, attachments: false }]);
  console.log("PASS staff mail preview reports only generated links per event");
  const archived = await db.query(`WITH service_events AS (
    SELECT $1::uuid AS department_id,$2::uuid AS responsible_contact_id,ARRAY[$2,$3,$4]::uuid[] AS additional_responsible_contact_ids,
      ARRAY[$2,$5]::uuid[] AS churchtools_responsible_contact_ids
  ), contacts(id,department_id,archived_at) AS (VALUES
    ($2::uuid,$1::uuid,now()), ($3::uuid,$1::uuid,NULL), ($4::uuid,gen_random_uuid(),now()), ($5::uuid,$1::uuid,now()))
    SELECT CASE WHEN manager THEN ${archivedResponsiblesSql} END AS counts
    FROM service_events CROSS JOIN (VALUES(true),(false)) roles(manager) ORDER BY manager DESC`,
    [dept,randomUUID(),randomUUID(),randomUUID(),randomUUID()]);
  assert.deepEqual(archived.rows,[{counts:{local:1,synced:1}},{counts:null}]);
  const later = randomUUID();
  const scopeDb = {query:(sql,args)=>db.query(`WITH service_events AS (
    SELECT $1::uuid AS department_id,$4::uuid AS id,NULL::uuid AS responsible_contact_id,ARRAY[$5::uuid] AS additional_responsible_contact_ids
    ), contacts(id,department_id,archived_at) AS (VALUES ($5::uuid,$1::uuid,now())) `+sql,[...args,later,foreign])};
  const check = (ids, confirmedArchivedRemovals) => confirmedResponsibleChanges(scopeDb,dept,ids,{localResponsibleContactIds:[],confirmedArchivedRemovals});
  assert.equal(await check([eventId],[]),true);
  assert.equal(await check([eventId,later],[]),false);
  assert.equal(await check([eventId,later],[{eventId,count:1}]),false);
  assert.equal(await check([eventId,later],[{eventId:later,count:2}]),false);
  assert.equal(await check([eventId,later],[{eventId:later,count:1}]),true);
  assert.equal(await confirmedResponsibleChanges(scopeDb,dept,[later],{}),true);
  console.log("PASS archived responsible confirmations, stale counts, series scope and unrelated edits");
  console.log("PASS archived responsible counts, duplicate, active, foreign and member exclusion");
  await db.query(`
    ALTER TABLE service_events ADD time_plan jsonb, ADD song_usage_review jsonb;
    CREATE TEMP TABLE worship_songs(id uuid, department_id uuid, title text, default_key text, bpm int, time_signature text, authors text, ccli_number text);
    CREATE TEMP TABLE worship_song_arrangements(id uuid,song_id uuid,name text,musical_key text,bpm int,time_signature text);
    CREATE TEMP TABLE worship_song_category_settings(department_id uuid,enabled boolean);
    CREATE TEMP TABLE worship_song_category_assignments(department_id uuid,song_id uuid,category_id uuid);
    CREATE TEMP TABLE worship_song_category_member_grants(department_id uuid,category_id uuid,user_id uuid);
    CREATE TEMP TABLE worship_song_category_group_grants(department_id uuid,category_id uuid,group_id uuid);
    CREATE TEMP TABLE department_memberships(department_id uuid,user_id uuid,role text,contact_id uuid);
    CREATE TEMP TABLE app_users(id uuid,is_enabled boolean);
    CREATE TEMP TABLE church_groups(id uuid,department_id uuid);
    CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
  `);
  await db.query("INSERT INTO app_users VALUES($1,true)",[reportMember]);
  await db.query("INSERT INTO department_memberships VALUES($1,$2,'member',null)",[dept,reportMember]);
  await db.query("INSERT INTO worship_song_category_assignments VALUES($1,$2,gen_random_uuid())",[dept,song]);
  await db.query("INSERT INTO worship_songs VALUES($1,$2,'Hymn','D',90,'6/8')",[song,dept]);
  await db.query(`INSERT INTO worship_song_arrangements VALUES
    ($1,$2,'Acoustic','G',105,''),($3,gen_random_uuid(),'Other song','C',99,'3/4')`,[arrangement,song,foreign]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([
    {agendaItemId:welcomeId,title:"Welcome",responsibilityText:"[pastor]? opens with [Audio] and [Host]. [Other] follows.",position:" Pastor ",responsiblePositions:["pastor","Audio","Band","Host","Keys"],responsibleContactIds:[people[0],people[2],people[28]]},
    {agendaItemId:songCueId,title:"Opening song",songId:song,arrangementId:arrangement,notes:"Guitar intro",responsibilityText:"Song cue"},
    {title:"Reprise",songId:song,arrangementId:foreign}
  ]),eventId]);
  const run = async (suffix="") => {
    const res=await reports.inject({url:"/api/modules/reports/run?reportKey=event-service-plan&from=2027-03-01&to=2027-03-01"+suffix,headers:{manager:"yes"}});
    assert.equal(res.statusCode,200,res.body);
    return res;
  };
  await db.query("ALTER TABLE worship_songs ADD active boolean DEFAULT true, ADD default_arrangement_id uuid; ALTER TABLE worship_song_arrangements ADD active boolean DEFAULT true");
  await db.query("BEGIN");
  await db.query("UPDATE service_events SET positions=positions || $1::jsonb WHERE id=$2",[JSON.stringify([
    {contactId:people[0],name:"Second duty",sourceResponseStatus:"accepted"},
    {contactId:people[0],name:"Private",churchToolsStaffingConcealed:true},
    {contactId:people[0],name:"Declined",sourceResponseStatus:"declined"},
    {contactId:people[2],sourceAssigneeName:"Name hidden in ChurchTools"},
    {contactId:people[3],churchToolsUnresolvedAssignee:true},
    {contactId:people[4],sourceResponseStatus:"declined"},
    {contactId:people[5],sourcePastorName:"Assigned in ChurchTools (name unavailable)"}
  ]),eventId]);
  await db.query("UPDATE service_events SET start_time='00:05', end_time='01:20', location='Central', room='Chapel', is_all_day=true WHERE id=$1",[eventId]);
  for (const lock of [false,true]) {
    if (lock) await db.query("UPDATE service_events SET is_all_day=false WHERE id=$1",[eventId]);
    const mail=await loadEventStaffMail(db,dept,[eventId],lock);
    assert.deepEqual([...mail.get(eventId).staffIds],[people[0]]);
    assert.match(mail.get(eventId).eventDate, /^\d{2}\.\d{2}\.\d{4}$/);
    assert.equal(mail.get(eventId).startTime,lock ? "00:05" : null);
    assert.equal(mail.get(eventId).endTime,lock ? "01:20" : null);
    const text = staffDutyText(mail,[eventId],people[0],"en");
    assert.ok(text.includes(" · Central · Chapel"));
    assert.equal(text.includes("00:05–01:20"),lock);
    const responses = staffMailActions(mail,[eventId],people[0],false,"https://example.org",dept,undefined,"de",true);
    assert.deepEqual(responses.map(action => action.url),["https://example.org/#services-events/"+dept+"/"+eventId+"/duties"]);
    assert.equal(staffEventLinkPreview([eventId],responses)[0].duties,true);
    const duties = staffDutyText(mail,[eventId],people[0],"en");
    const targeted = staffDutyText(mail,[eventId],people[0],"en",[{ eventId, contactId:people[0], index:3, name:"Band" }]);
    assert.deepEqual(targeted.split("\n").filter(line => line.startsWith("•")), ["• Band · Awaiting response"]);
    assert.deepEqual(duties.split("\n").filter(line => line.startsWith("•")), ["• Band · Awaiting response","• Second duty · Confirmed"]);
    assert.equal(staffDutyText(mail,[eventId],people[1],"en"),"");
    assert.equal(staffDutyText(mail,[foreign],people[0],"en"),"");
  }
  await db.query("UPDATE service_events SET source_system='churchtools' WHERE id=$1",[eventId]);
  const importedMail = await loadEventStaffMail(db,dept,[eventId]);
  assert.deepEqual(staffMailActions(importedMail,[eventId],people[0],false,"https://example.org",dept,undefined,"en",true),[]);
  await db.query("UPDATE service_events SET source_system=NULL,start_time=NULL,end_time=NULL,is_all_day=true WHERE id=$1",[eventId]);
  const lists=await loadStaffSongLists(db,dept,[eventId]);
  assert.equal(lists.size,1);
  const lines = result => result.get(people[0]+":").get(eventId);
  assert.deepEqual(lines(lists),["Hymn · Acoustic · G · 105 BPM · 6/8","Hymn"]);
  const unavailable = {title:"Imported cue",songId:song,arrangementUnavailable:true};
  const hidden = sanitizeWorshipAgendaSongs([unavailable],new Set(),eventId);
  assert.equal(hidden[0].songRestricted,true);
  assert.ok(!("arrangementUnavailable" in hidden[0]));
  const save = incoming => prepareWorshipAgendaWrite(db,dept,reportMember,incoming,[{id:eventId,items:[unavailable]}]);
  const annotated = await save([{...unavailable,notes:"Check with band"}]);
  assert.deepEqual(annotated.plans[0],[{...unavailable,notes:"Check with band"}]);
  const selected = {title:unavailable.title,songId:song,arrangementId:arrangement};
  assert.deepEqual((await save([selected])).plans[0],[selected]);
  const edited = await save([{title:"Welcome"},{...hidden[0],durationMinutes:3}]);
  assert.ok(!edited.error,edited.error);
  assert.equal(edited.plans[0][1].arrangementUnavailable,true);
  assert.equal(edited.plans[0][1].songId,song);
  assert.equal(edited.plans[0][1].durationMinutes,3);
  assert.ok((await save([{...hidden[0],arrangementUnavailable:true}])).error);
  assert.ok((await save([{...unavailable,arrangementId:arrangement}])).error);
  console.log("PASS restricted agenda edits preserve unavailable arrangements without revealing them");
  await db.query("SAVEPOINT song_email_defaults");
  await db.query("UPDATE worship_songs SET default_arrangement_id=$1 WHERE id=$2",[arrangement,song]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([unavailable]),eventId]);
  assert.deepEqual(lines(await loadStaffSongLists(db,dept,[eventId])),["Hymn"]);
  await db.query("UPDATE worship_song_arrangements SET time_signature='3/4' WHERE id=$1",[arrangement]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([
    {songId:song},{songId:song,arrangementId:foreign},{songId:song,songRestricted:true},{songId:song,isSectionHeading:true}
  ]),eventId]);
  assert.deepEqual(lines(await loadStaffSongLists(db,dept,[eventId])),["Hymn · Acoustic · G · 105 BPM · 3/4","Hymn"]);
  await db.query("UPDATE worship_song_arrangements SET active=false WHERE id=$1",[arrangement]);
  assert.deepEqual(lines(await loadStaffSongLists(db,dept,[eventId])),["Hymn · D · 90 BPM · 6/8","Hymn"]);
  await db.query("ROLLBACK TO SAVEPOINT song_email_defaults");
  console.log("PASS staff email keys, BPM, meter, default and foreign arrangements, restricted songs and headings");
  const pendingDuty = [{ eventId, contactId: people[0], index: 3, name: "Band" }];
  const addresses = new Map([[people[0], [eventId]]]);
  assert.ok(pendingDutiesCurrent(pendingDuty, addresses, await loadEventStaffMail(db,dept,[eventId])));
  await db.query("DELETE FROM event_position_responses WHERE event_id=$1 AND position_index=3", [eventId]);
  await db.query("INSERT INTO event_position_responses VALUES($1,3,$2,'accepted')", [eventId,people[0]]);
  const afterReply = await loadEventStaffMail(db,dept,[eventId],true);
  assert.ok(afterReply.get(eventId).staffIds.has(people[0]));
  assert.equal(pendingDutiesCurrent(pendingDuty, addresses, afterReply), false);
  const confirmedDuty = [{ ...pendingDuty[0], expectedResponse: "accepted" }];
  assert.ok(pendingDutiesCurrent(confirmedDuty, addresses, afterReply));
  const snapshot = afterReply.get(eventId).duties.find(duty => duty.index === 3);
  const lockedTeam = [{ ...confirmedDuty[0], expectedCategory: snapshot.category?.trim() ?? "", expectedRoleId: snapshot.roleId ?? "" }];
  assert.ok(pendingDutiesCurrent(lockedTeam, addresses, afterReply));
  await db.query("SAVEPOINT switch_team");
  await db.query("UPDATE service_events SET positions=jsonb_set(positions,'{3,category}',to_jsonb('Different team'::text)) WHERE id=$1", [eventId]);
  const changedTeam = await loadEventStaffMail(db,dept,[eventId],true);
  assert.equal(pendingDutiesCurrent(lockedTeam, addresses, changedTeam), false);
  assert.ok(pendingDutiesCurrent(confirmedDuty, addresses, changedTeam));
  await db.query("ROLLBACK TO SAVEPOINT switch_team");
  const confirmationText = staffDutyText(afterReply, [eventId], people[0], "en", confirmedDuty);
  assert.match(confirmationText, /Band.*Confirmed/);
  assert.equal(confirmationText.split("\n").filter(line => line.startsWith("•")).length, 1);
  console.log("PASS pending follow-up blocked after acceptance and confirmed mail restricted to one duty");
  // Recheck the current roster under the delivery lock after a preview.
  for (const [index,remaining] of [[3,1],[8,0]]) {
    await db.query("DELETE FROM event_position_responses WHERE event_id=$1 AND position_index=$2",[eventId,index]);
    await db.query("INSERT INTO event_position_responses VALUES($1,$2,$3,'declined')",[eventId,index,people[0]]);
    const updated=await loadEventStaffMail(db,dept,[eventId],true);
    assert.equal(pendingDutiesCurrent(confirmedDuty, addresses, updated), false);
    assert.doesNotMatch(staffDutyText(updated, [eventId], people[0], "en", confirmedDuty), /Band/);
    assert.equal(updated.get(eventId).staffIds.size,remaining);
    assert.equal((await loadStaffSongLists(db,dept,[eventId])).size,remaining);
  }
  await db.query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[eventId]);
  assert.equal((await loadEventStaffMail(db,dept,[eventId],true)).size,0);
  await db.query("ROLLBACK");
  console.log("PASS staff email preview and delivery eligibility, concealed and declined duties, duplicate roles and song lists");
  const result=(await run()).json();
  assert.deepEqual(result.eventLinks,[eventId,eventId,eventId]);
  assert.deepEqual(result.songLinks,[null,song,song]);
  assert.deepEqual(result.arrangementLinks,[null,{id:arrangement},{id:null}]);
  assert.deepEqual(result.rows.map(row=>row.songReview),["","Complete metadata","Arrangement unavailable"]);
  for (const [mode, indexes] of [["songs",[1,2]],["ready",[1]],["incomplete",[2]],["unavailable",[2]],["key",[]]]) {
    const filtered = (await run("&planSong="+mode)).json();
    assert.deepEqual(filtered.rows,indexes.map(index=>result.rows[index]));
    assert.deepEqual(filtered.arrangementLinks ?? [],indexes.map(index=>result.arrangementLinks[index]));
  }
  assert.equal((await reports.inject({url:"/api/modules/reports/run?reportKey=event-service-plan&planSong=invalid",headers:{manager:"yes"}})).statusCode,400);
  const musicSheet=worksheet((await run("&planSong=unavailable&format=xlsx")).rawPayload);
  assert.match(musicSheet,/Arrangement unavailable/);
  assert.doesNotMatch(musicSheet,/Acoustic|Welcome/);
  await db.query("BEGIN");
  try {
    await db.query("UPDATE worship_songs SET default_key='',bpm=NULL,time_signature='' WHERE id=$1",[song]);
    await db.query("UPDATE worship_song_arrangements SET musical_key='',bpm=NULL WHERE id=$1",[arrangement]);
    for(const field of ["key","tempo","meter"]) {
      const missing=(await run("&planSong="+field)).json();
      assert.deepEqual(missing.rows.map(row=>row.songReview),["Missing key, tempo, meter"]);
    }
  } finally { await db.query("ROLLBACK"); }
  assert.ok(result.rows.every(row=>!("arrangementRef" in row) && !("missingArrangement" in row)));
  assert.ok(!JSON.stringify(result).includes(foreign));
  assert.deepEqual(result.cueLinks,[welcomeId,songCueId,null]);
  assert.ok(!JSON.stringify(result.rows).includes(welcomeId));
  assert.ok(!worksheet((await run("&format=xlsx")).rawPayload).includes(songCueId));
  assert.ok(!JSON.stringify(result.rows).includes(song));
  assert.equal(result.rows[0].songTitle,"");
  assert.deepEqual((await run("&dutyRole=audio&dutyCategory=Tech&dutyPerson=AYL")).json().rows,[result.rows[0]]);
  for (const filter of ["dutyRole=Aud","dutyPerson=Taylor&dutyRole=Pastor","dutyCategory=Tech&dutyPerson=Alex","dutyPerson=hidden"]) {
    assert.deepEqual((await run("&"+filter)).json().rows,[],filter);
  }
  assert.ok(!("matchesTeam" in result.rows[0]));
  assert.deepEqual(result.rows.slice(1).map(r=>[r.songTitle,r.arrangement,r.musicalKey,r.bpm,r.meter]),
    [["Hymn","Acoustic","G",105,"6/8"],["Hymn",null,null,null,null]]);
  const excel=async()=>worksheet((await run("&format=xlsx")).rawPayload);
  assert.equal(result.rows[0].instructions,"Alex Guest opens with Taylor and Name hidden in ChurchTools. [Other] follows.");
  assert.ok(!("roleNames" in result.rows[0]));
  assert.equal(result.rows[0].position,"Pastor, Audio, Band, Host, Keys");
  assert.equal(result.rows[0].responsible,"Test Staff00, Test Staff02, Alex Guest, Taylor, Name hidden in ChurchTools, Assigned in ChurchTools (name unavailable)");
  assert.equal(result.rows[0].uncoveredRoles,"");
  assert.deepEqual((await run("&dutyState=cover")).json().rows,[]);
  const sheet=await excel();
  assert.match(sheet,/Alex Guest, Taylor/);
  assert.match(sheet,/Alex Guest opens with Taylor/);
  await db.query("INSERT INTO event_position_responses VALUES($1,3,$2,'declined')",[eventId,people[0]]);
  await db.query("UPDATE service_events SET time_plan=jsonb_set(time_plan,'{0,responsibleContactIds}','[]'::jsonb) WHERE id=$1",[eventId]);
  assert.deepEqual((await run("&dutyState=cover")).json().rows.map(r=>r.uncoveredRoles),["Band"]);
  assert.deepEqual((await run("&dutyState=cover&dutyRole=Audio")).json().rows,[]);
  const declined=(await run()).json().rows[0].responsible;
  assert.ok(!declined.includes("Staff00"));
  assert.ok(declined.includes("Alex Guest"));
  await db.query("DELETE FROM event_position_responses WHERE event_id=$1 AND position_index=3 AND contact_id=$2",[eventId,people[0]]);
  await db.query("BEGIN");
  await db.query("UPDATE worship_songs SET default_arrangement_id=$1 WHERE id=$2",[arrangement,song]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([unavailable]),eventId]);
  const [cue]=(await run()).json().rows;
  assert.deepEqual([cue.songTitle,cue.arrangement,cue.musicalKey,cue.bpm,cue.meter],["Hymn",null,null,null,null]);
  assert.doesNotMatch(await excel(),/Acoustic|6\/8/);
  console.log("PASS unavailable imported arrangement keeps only the song title in staff mail and reports");
  const restrictedItem={songId:song,title:"Private hymn",position:"Secret part",responsibleContactIds:[people[0]],notes:"Secret notes",songRestricted:true};
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([{title:"Default",songId:song},restrictedItem]),eventId]);
  const linkedPlan=(await run()).json();
  const planned=linkedPlan.rows;
  assert.deepEqual(linkedPlan.arrangementLinks,[{id:arrangement},null]);
  assert.deepEqual(linkedPlan.songLinks,[song,null]);
  assert.deepEqual((await run("&planSong=songs")).json().rows,[planned[0]]);
  assert.equal(planned[0].arrangement,"Acoustic");
  assert.equal(planned[0].musicalKey,"G");
  assert.equal(planned[1].itemTitle,"Restricted song");
  assert.doesNotMatch(JSON.stringify(planned[1]),/Secret|Private hymn|Staff00|Acoustic|Hymn/);
  assert.doesNotMatch(await excel(),/Secret|Private hymn|Staff00/);
  await db.query("UPDATE service_events SET event_date='2020-03-01',time_plan=$1 WHERE id=$2",[JSON.stringify([restrictedItem,{title:"Heading",songId:song,isSectionHeading:true}]),eventId]);
  for (const key of ["worship-song-usage","worship-ccli-usage"]) {
    const response=await reports.inject({url:"/api/modules/reports/run?reportKey="+key+"&from=2020-03-01&to=2020-03-01",headers:{manager:"yes"}});
    assert.equal(response.statusCode,200,response.body);
    assert.deepEqual(response.json().rows,[]);
  }
  await db.query("ROLLBACK");
  const reviewApp=Fastify();
  registerEventSongUsageReviewRoutes(reviewApp,{pool:db,available:()=>true,
    resolveScope:async req=>{req.authenticatedUser={id:reportMember};return dept;},
    validateMutation:()=>false,lockDepartmentForWrite:async()=>false});
  await db.query("BEGIN");
  try {
    const reviewPlan=async plan=>{
      await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify(plan),eventId]);
      const response=await reviewApp.inject({url:"/api/events/"+eventId+"/song-usage-review"});
      assert.equal(response.statusCode,200,response.body);
      return response.json();
    };
    const reviewIndex=async ()=>{
      const response=await reviewApp.inject({url:"/api/events/reviews/song-usage"});
      assert.equal(response.statusCode,200,response.body);
      assert.equal(response.headers["cache-control"],"private, no-store");
      return response.json().filter(row=>row.id===eventId);
    };
    await db.query("UPDATE service_events SET event_date='2020-01-01',song_usage_review=NULL WHERE id=$1",[eventId]);
    const hidden=await reviewPlan([restrictedItem,{isSectionHeading:true,songId:song}]);
    assert.deepEqual(hidden.plannedSongIds,[]);
    assert.deepEqual(hidden.songs,[]);
    assert.deepEqual(await reviewIndex(),[]);
    const repeated=await reviewPlan([restrictedItem,{songId:song},{songId:song}]);
    assert.deepEqual(repeated.plannedSongIds,[song]);
    assert.deepEqual(repeated.songIds,[song]);
    assert.deepEqual(await reviewIndex(),[{id:eventId,reviewed:false}]);
    await db.query("UPDATE service_events SET song_usage_review=$1 WHERE id=$2",[{songIds:[]},eventId]);
    assert.deepEqual(await reviewIndex(),[{id:eventId,reviewed:true}]);
    await db.query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[eventId]);
    assert.deepEqual(await reviewIndex(),[]);
    await db.query("UPDATE service_events SET cancelled_at=NULL,event_date=current_date+10 WHERE id=$1",[eventId]);
    assert.deepEqual(await reviewIndex(),[]);
    console.log("PASS usage review excludes restricted songs and headings and counts a visible reprise once");
  } finally { await db.query("ROLLBACK"); await reviewApp.close(); }
  console.log("PASS default arrangement in plans, restricted item privacy in JSON and Excel, automatic usage exclusions");
  assert.match(sheet,/Acoustic/);
  assert.ok(!sheet.includes(eventId) && !sheet.includes(song));
  assert.doesNotMatch(sheet,/Other song/);
  await db.query("UPDATE service_events SET event_date='2020-03-01' WHERE id=$1",[eventId]);
  for (const key of ["worship-song-usage","worship-ccli-usage"]) {
    const response=await reports.inject({url:"/api/modules/reports/run?reportKey="+key+"&from=2020-03-01&to=2020-03-01",headers:{manager:"yes"}});
    assert.equal(response.statusCode,200,response.body);
    assert.deepEqual(response.json().songLinks,[song],key+response.body);
    assert.equal(response.json().rows[0].songTitle,"Hymn");
    assert.ok(!JSON.stringify(response.json().rows).includes(song));
  }
  await db.query("BEGIN");
  try {
    const unused = randomUUID();
    await db.query(`INSERT INTO worship_songs(id,department_id,title,active) VALUES
      ($1,$2,'Unused hymn',true),(gen_random_uuid(),$2,'Archived hymn',false),
      (gen_random_uuid(),gen_random_uuid(),'Foreign hymn',true)`, [unused,dept]);
    const catalog = (extra="") => reports.inject({url:"/api/modules/reports/run?reportKey=worship-ccli-usage&from=2020-03-01&to=2020-03-01&includeUnusedSongs=yes"+extra,headers:{manager:"yes"}});
    await db.query("UPDATE worship_songs SET authors='Example Writer', ccli_number='1009123' WHERE id=$1",[song]);
    const drill = async (songId, filters={}, offset=0, reviewedOnly=false) => {
      const res=await reports.inject({method:"POST",url:"/api/modules/reports/ccli-events",headers:{manager:"yes"},
        payload:{songId,offset,reviewedOnly,filters:{from:"2020-03-01",to:"2020-03-01",...filters}}});
      assert.equal(res.statusCode,200,res.body);
      return res.json().events;
    };
    assert.deepEqual((await drill(song)).map(row=>[row.id,row.reviewed]),[[eventId,false]]);
    assert.deepEqual(await drill(song,{},1),[]);
    assert.deepEqual(await drill(song,{},0,true),[]);
    assert.deepEqual(await drill(song,{from:"2019-01-01",to:"2019-12-31"}),[]);
    assert.deepEqual(await drill(unused),[]);
    await db.query("UPDATE service_events SET song_usage_review=$1 WHERE id=$2",[JSON.stringify({songIds:[unused]}),eventId]);
    assert.deepEqual(await drill(song),[]);
    assert.equal((await drill(unused,{},0,true)).length,1);
    assert.deepEqual((await drill(unused)).map(row=>[row.id,row.reviewed]),[[eventId,true]]);
    await db.query("UPDATE service_events SET song_usage_review=NULL WHERE id=$1",[eventId]);
    await db.query("ALTER TABLE saved_report_definitions ADD scheduled_result jsonb");
    const saveCcli = filters => reports.inject({method:"POST",url:"/api/modules/reports/saved",headers:{manager:"yes",manage:"yes"},
      payload:{reportKey:"worship-ccli-usage",name:"Choir usage",filters}});
    const snapshot = async (filters, report) => {
      const saved = await saveCcli(filters);
      assert.equal(saved.statusCode,201,saved.body);
      const {id} = saved.json();
      assert.deepEqual(saved.json().filters,filters);
      await db.query("UPDATE saved_report_definitions SET scheduled_result=$1 WHERE id=$2",[report.body,id]);
      const open = (suffix="") => reports.inject({url:"/api/modules/reports/saved/"+id+"/scheduled-result"+suffix,headers:{manager:"yes"}});
      assert.deepEqual((await open()).json().rows,report.json().rows);
      assert.equal((await open("?format=xlsx")).statusCode,200);
      return async () => {
        assert.equal((await saveCcli(filters)).statusCode,400);
        for (const suffix of ["","?format=xlsx"]) {
          const denied = await open(suffix);
          assert.equal(denied.statusCode,403);
          assert.doesNotMatch(denied.body,/Hymn/);
        }
      };
    };
    const enabled = isServerModuleEnabled("church-calendar");
    try {
      setServerModuleEnabled("church-calendar",true);
      const direct=randomUUID(), generated=randomUUID(), hidden=randomUUID(), archived=randomUUID(), outside=randomUUID();
      await db.query(`CREATE TEMP TABLE church_calendar_calendars(id uuid,department_id uuid,name text,scope text,archived_at timestamp);
        CREATE TEMP TABLE church_calendar_appointments(id uuid,department_id uuid,calendar_id uuid,linked_event_id uuid,archived_at timestamp);
        CREATE TEMP TABLE church_calendar_event_generations(department_id uuid,appointment_id uuid,service_event_id uuid)`);
      await db.query(`INSERT INTO church_calendar_calendars VALUES
        ($1,$6,'Direct','community',NULL),($2,$6,'Generated','community',NULL),($3,$6,'Personal','personal',NULL),
        ($4,$6,'Archived','community',now()),($5,gen_random_uuid(),'Outside','community',NULL)`,[direct,generated,hidden,archived,outside,dept]);
      const options=await reports.inject({url:"/api/modules/reports/song-calendars",headers:{manager:"yes"}});
      assert.deepEqual(options.json().map(item=>item.id),[direct,generated]);
      const scoped=id=>catalog("&songCalendarId="+id);
      for(const id of [hidden,archived,outside])assert.equal((await scoped(id)).statusCode,400);
      await db.query(`INSERT INTO church_calendar_appointments VALUES ($1,$3,$1,$4,NULL),($2,$3,$2,NULL,NULL)`,[direct,generated,dept,eventId]);
      const counts=async id=>(await scoped(id)).json().rows.map(row=>row.events);
      assert.deepEqual(await counts(direct),[1,0]);
      assert.deepEqual(await counts(generated),[0,0]);
      await db.query("INSERT INTO church_calendar_event_generations VALUES($1,$2,$4),($1,$3,$4)",[dept,direct,generated,eventId]);
      assert.deepEqual(await counts(direct),[1,0]);
      assert.deepEqual(await counts(generated),[1,0]);
      assert.deepEqual((await drill(song,{songCalendarId:generated})).map(row=>row.id),[eventId]);
      assert.equal((await drill(song,{songCalendarId:direct})).length,1);
      await db.query("UPDATE church_calendar_appointments SET archived_at=now() WHERE calendar_id=$1",[generated]);
      assert.deepEqual(await counts(generated),[0,0]);
      assert.deepEqual(await drill(song,{songCalendarId:generated}),[]);
      const checkCalendar = await snapshot({songCalendarId:direct},await scoped(direct));
      setServerModuleEnabled("church-calendar",false);
      await checkCalendar();
      assert.equal((await scoped(direct)).statusCode,400);
      console.log("PASS CCLI calendar permissions, direct links, generation, duplicates and unavailable filters");
    } finally { setServerModuleEnabled("church-calendar",enabled); }
    await db.query(`
      CREATE TEMP TABLE worship_song_categories(id uuid,department_id uuid,name text);
      ALTER TABLE department_memberships ADD permissions text[] DEFAULT '{}';
      ALTER TABLE worship_song_category_member_grants ADD permission text DEFAULT 'view';
      ALTER TABLE worship_song_category_group_grants ADD permission text DEFAULT 'view';
    `);
    const category = (await db.query("SELECT category_id FROM worship_song_category_assignments WHERE song_id=$1",[song])).rows[0].category_id;
    const deniedCategory = randomUUID();
    await db.query("INSERT INTO worship_song_categories VALUES ($1,$2,'Choir'),($3,$2,'Private')",[category,dept,deniedCategory]);
    await db.query("INSERT INTO worship_song_category_member_grants(department_id,category_id,user_id) VALUES($1,$2,$3)",[dept,category,reportMember]);
    const categories = await reports.inject({url:"/api/modules/reports/song-categories",headers:{manager:"yes"}});
    assert.deepEqual(categories.json(),[{id:category,name:"Choir"}]);
    const byCategory = "&songCategoryId="+category;
    assert.deepEqual((await catalog(byCategory)).json().songLinks,[song]);
    assert.deepEqual((await catalog(byCategory+"&missingCcli=yes")).json().rows,[]);
    assert.equal((await catalog("&songCategoryId="+deniedCategory)).statusCode,400);
    assert.equal((await catalog("&songCategoryId=bad")).statusCode,400);
    const categoryBook = worksheet((await catalog(byCategory+"&format=xlsx")).rawPayload);
    assert.match(categoryBook,/Hymn/);
    assert.doesNotMatch(categoryBook,/Unused hymn/);
    assert.deepEqual((await drill(song,{songCategoryId:category})).map(row=>row.id),[eventId]);
    const result = await catalog();
    assert.equal(result.statusCode,200,result.body);
    assert.deepEqual(result.json().songLinks,[song,unused]);
    assert.deepEqual(result.json().rows.map(row=>[row.songTitle,row.events,row.reviewedEvents]),[["Hymn",1,0],["Unused hymn",0,0]]);
    assert.ok(!result.json().rows[1].latestUse);
    for (const search of ["%20wRiTeR%20", "0091"]) {
      assert.deepEqual((await catalog("&songSearch="+search)).json().songLinks,[song]);
    }
    assert.deepEqual((await catalog("&songSearch=%25")).json().rows,[], "percent is literal");
    assert.deepEqual((await catalog("&songSearch=HYMN&missingCcli=yes")).json().songLinks,[unused]);
    assert.equal((await catalog("&songSearch="+"x".repeat(121))).statusCode,400);
    const selection = (songIds, filters={}) => reports.inject({
      method:"POST",url:"/api/modules/reports/ccli-selection?format=xlsx",headers:{manager:"yes"},
      payload:{filters:{from:"2020-03-01",to:"2020-03-01",includeUnusedSongs:"yes",...filters},songIds},
    });
    assert.equal((await selection([song],{songCategoryId:category})).statusCode,200);
    assert.equal((await selection([unused],{songCategoryId:category})).statusCode,409);
    const checkCategory = await snapshot({songCategoryId:category},await catalog(byCategory));
    await db.query("DELETE FROM worship_song_category_member_grants WHERE category_id=$1",[category]);
    await checkCategory();
    console.log("PASS CCLI saved definitions and scheduled JSON/XLSX before and after loss of access");
    assert.equal((await catalog(byCategory)).statusCode,400);
    console.log("PASS CCLI category options, access revocation, combined filters and workbook");
    const chosen = await selection([unused]);
    assert.equal(chosen.statusCode,200,chosen.body.slice(0,130));
    const selectedBook = worksheet(chosen.rawPayload);
    assert.match(selectedBook,/Unused hymn/);
    assert.doesNotMatch(selectedBook,/Example Writer|1009123/);
    assert.ok(!selectedBook.includes(unused));
    assert.equal((await selection([song,song])).statusCode,400);
    assert.equal((await selection([unused],{songSearch:"writer"})).statusCode,409);
    assert.equal((await selection([unused,randomUUID()])).statusCode,409);
    const filteredBook = worksheet((await catalog("&format=xlsx&songSearch=writer")).rawPayload);
    assert.match(filteredBook,/Example Writer/);
    assert.doesNotMatch(filteredBook,/Unused hymn/);
    const book = worksheet((await catalog("&format=xlsx")).rawPayload);
    assert.match(book,/Unused hymn/);
    assert.doesNotMatch(book,/Archived hymn|Foreign hymn/);
    await db.query("UPDATE worship_songs SET active=false WHERE id=$1",[song]);
    assert.deepEqual((await catalog()).json().songLinks,[song,unused]);
    await db.query("INSERT INTO worship_song_category_settings VALUES ($1,true)",[dept]);
    assert.deepEqual((await catalog()).json().songLinks,[unused], "uncategorized songs remain visible");
    await db.query("INSERT INTO worship_song_category_assignments VALUES($1,$2,gen_random_uuid())",[dept,unused]);
    assert.deepEqual(await drill(song),[]);
    console.log("PASS CCLI event drill, review overrides, dates, categories and calendar");
    const privateResult = await catalog();
    assert.equal(privateResult.statusCode,200,privateResult.body);
    assert.deepEqual(privateResult.json().rows,[]);
    assert.ok(!privateResult.body.includes(unused));
    assert.equal((await selection([unused])).statusCode,409);
    console.log("PASS selected CCLI workbook, duplicate rejection and rechecked category permissions");
    assert.deepEqual((await catalog("&songSearch=unused&missingCcli=yes")).json().rows,[]);
    console.log("PASS CCLI search, literal matches, missing numbers, workbook filtering and category permissions");
    assert.doesNotMatch(worksheet((await catalog("&format=xlsx")).rawPayload),/Unused hymn|Hymn/);
    console.log("PASS CCLI zero-use catalog, reviewed counts, links and XLSX privacy");
  } finally { await db.query("ROLLBACK"); }
  await db.query("UPDATE service_events SET event_date='2027-03-01' WHERE id=$1",[eventId]);
  await db.query("INSERT INTO worship_song_category_settings VALUES ($1,true)",[dept]);
  for(const text of [(await run()).body,await excel()]){
    assert.ok(!text.includes(song) && !text.includes("songLinks") && !text.includes(songCueId) && !text.includes(arrangement));
    assert.match(text,/Restricted song/);
    assert.doesNotMatch(text,/Hymn|Acoustic|Opening song|Guitar intro|Song cue|Reprise|6\/8/);
  }
  await db.query("BEGIN");
  await db.query("UPDATE service_events SET start_time='00:05',is_all_day=false,time_plan=$1 WHERE id=$2",[JSON.stringify([
    {title:"Setup",timing:"before-service",isSectionHeading:true},
    {title:"Sound check",timing:"before-service",durationMinutes:15},
    {title:"Opening",timing:"service",isSectionHeading:true,sectionDurationSeconds:125},
    {title:"Greeting",timing:"service",durationMinutes:3},
    {title:"Talk",position:"Audio",timing:"service",sourceOffsetMinutes:12,durationMinutes:15}
  ]),eventId]);
  const timed=(await run()).json().rows;
  assert.deepEqual(timed.map(r=>[r.itemNumber,r.section,r.startTime,r.sectionDuration]),[
    [null,"Setup","","Total 15 min"],[1,"Setup","-1d 23:50",""],
    [null,"Opening","","Planned 2 min 5 sec"],[2,"Opening","00:05",""],[3,"Opening","00:17",""]
  ]);
  assert.equal(timed[1].phase,"Before service");
  assert.deepEqual((await run("&dutyRole=Audio")).json().rows,[timed[4]]);
  const filteredSheet=worksheet((await run("&dutyRole=Audio&format=xlsx")).rawPayload);
  assert.match(filteredSheet,/Talk/);
  assert.doesNotMatch(filteredSheet,/Sound check|Greeting/);
  assert.ok(!("offsetMinutes" in timed[4]));
  assert.match(await excel(),/Planned 2 min 5 sec/);
  await db.query("ROLLBACK");
  console.log("PASS service plan report event links, arrangement selection, fallback and restricted Excel");
}
