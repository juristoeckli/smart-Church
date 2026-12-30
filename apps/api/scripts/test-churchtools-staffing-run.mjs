// STAFFING_TEST_DATABASE_URL=... node --import tsx scripts/test-churchtools-staffing-run.mjs
// Use a disposable PostgreSQL database. All fixture tables are session-local.
import { staffingPersonIdentity, staffingBreakdown, churchToolsAssigneeName, concealedChurchToolsAssigneeLabel } from "../src/modules/churchtools-sync/event-assignee.ts";
import { myServiceDutiesSql, staffingPrivacyLabels } from "../src/modules/church-calendar/my-service-duties.ts";
import assert from "node:assert/strict";
import { liveSegments, scheduleServicePlan, timedRunSheet } from "@smart-church/contracts";
import { createCipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import Fastify from "fastify";
import pg from "pg";
import { registerModuleRoutes } from "../src/modules/churchtools-sync/routes.ts";
import { churchToolsStaffingRef } from "../src/modules/churchtools-sync/event-staffing-repair.ts";

assert.equal(churchToolsAssigneeName({ name:"  Sound   TEAM " },"Sound Team"),"");
assert.equal(churchToolsAssigneeName({ name:"Solo" },""),"");
assert.equal(churchToolsAssigneeName({ name:"Guest" },"Band"),"Guest");
assert.equal(churchToolsAssigneeName({ personName:"Visible", person:{icon:"user-shield",domainType:"person",domainAttributes:{firstName:"Hidden"}} },"Audio"),concealedChurchToolsAssigneeLabel);
assert.equal(churchToolsAssigneeName({ person:{domainType:"group",domainAttributes:{firstName:"Hidden"}} },"Audio"),"");
assert.equal(churchToolsAssigneeName({ person:{firstName:{},lastName:"Smith"} },"Audio"),"Smith");
for (const person of [
  { first_name: "Anna", last_name: "Muster" },
  { firstname: "Anna", lastname: "Muster" },
  { firstName: " ", givenName: "Anna", familyName: "Muster" },
  { domainType: "person", domainAttributes: { first_name: "Anna", last_name: "Muster" } },
  { domainType: "person", domainAttributes: { displayName: "Anna Muster" } },
]) assert.equal(churchToolsAssigneeName({ person }, "Predigt"), "Anna Muster");
const wrappedPastor = { person: { id: 99, domain_type: "person", domain_identifier: 12,
  domain_attributes: { display_name: "Anna Muster" } } };
assert.deepEqual(staffingPersonIdentity(wrappedPastor), {id:"12"});
assert.equal(churchToolsAssigneeName(wrappedPastor, "Pastor"), "Anna Muster");
for (const mismatch of [{domainIdentifier: 13}, {domainType: "group"}]) {
  assert.deepEqual(staffingPersonIdentity({person:{...wrappedPastor.person,...mismatch}}), {conflict:true});
}
const hiddenPerson = {personName:"Private",person:{...wrappedPastor.person,domainAttributes:{displayName:"Private"},
  domain_attributes:{icon:"user-shield"}}};
assert.deepEqual(staffingPersonIdentity(hiddenPerson), {});
assert.equal(churchToolsAssigneeName(hiddenPerson, "Pastor"), concealedChurchToolsAssigneeLabel);
assert.equal(churchToolsAssigneeName({ person_name: "Guest" }, "Band"), "Guest");
assert.deepEqual(staffingPersonIdentity({person:{person_id:21}}),{id:"21"});
assert.deepEqual(staffingPersonIdentity({personId:22,person:{person_id:21}}),{conflict:true});
const shielded = { person_id: 21, person_name: "Private", person: {
  domainType: "person", domainAttributes: { icon: "user-shield", displayName: "Private" }
} };
assert.deepEqual(staffingPersonIdentity(shielded), {});
assert.equal(churchToolsAssigneeName(shielded, "Pastor"), concealedChurchToolsAssigneeLabel);
assert.deepEqual(staffingBreakdown([{positions:[
  {sourceAssigneeName:"Volunteer",sourceResponseStatus:"accepted"},
  {sourceConcealed:true,sourceAssigneeName:"Never disclosed"},
  {personId:"123",sourceResponseStatus:"pending"},{churchToolsUnresolvedAssignee:true},{}
]}]),{conflicts:1,named:1,idOnly:1,hidden:1,vacant:1,accepted:1,pending:1});
assert.deepEqual(staffingPersonIdentity({personId:12,person:{domainType:"person",domainIdentifier:"12",id:99}}),{id:"12"});
assert.deepEqual(staffingPersonIdentity({person_id:12}),{id:"12"});
assert.deepEqual(staffingPersonIdentity({personId:12,person:{id:13}}),{conflict:true});
assert.deepEqual(staffingPersonIdentity({personId:12,person:{icon:"user-shield",id:13}}),{});
assert.deepEqual(staffingPersonIdentity({personId:12,person:{domainType:"group",id:12}}),{conflict:true});
assert.deepEqual(staffingPersonIdentity({personId:Number.MAX_SAFE_INTEGER+1}),{conflict:true});
assert.ok(process.env.STAFFING_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.STAFFING_TEST_DATABASE_URL });
const updates = [];
const app = Fastify();
const [dept, event] = [randomUUID(), randomUUID()];
const instance = "https://staffing.example.test";
const originalFetch = globalThis.fetch;
const originalKey = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
const key = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", scryptSync(key, "smart-church/churchtools-sync/v1", 32), iv);
const data = Buffer.concat([cipher.update("test-token"), cipher.final()]);
const token = ["v1", iv, cipher.getAuthTag(), data].map(value => value.toString("base64url")).join(".");
const local = { name: "Audio", guestAssigneeName: "Local guest" };
const pages = [];
let initialDetailReads = 0;
const second = randomUUID();
await db.connect();
try {
  await db.query(`
    SET search_path TO pg_temp;
    CREATE TEMP TABLE bookable_resources(id uuid PRIMARY KEY, department_id uuid, name text, source_system text, source_id text);
    CREATE TEMP TABLE resource_bookings(id uuid PRIMARY KEY, department_id uuid, resource_id uuid, requested_by uuid,
      requester_actor_name text, purpose text, subtitle text, description text, starts_at timestamptz, ends_at timestamptz,
      status text, quantity integer, source_system text, source_instance_url text, source_id text, updated_at timestamptz);
    CREATE UNIQUE INDEX ON resource_bookings(department_id,source_instance_url,source_id) WHERE source_system='churchtools';
    CREATE TEMP TABLE churchtools_migration_snapshots(department_id uuid, include_person_statuses bool, include_person_locations bool, page int, total int, created_count int, updated_count int, skipped_count int, failed_count int, failed_records jsonb, complete bool, preview_at timestamptz, start_date date, end_date date);
    CREATE TEMP TABLE departments(id uuid,time_zone text);
    CREATE TEMP TABLE churchtools_migration_group_visibility(department_id uuid, instance_url text, group_id uuid, source_group_id text, source_group_guid text, source_visibility text, source_lifecycle text, public_name text);
    CREATE TEMP TABLE churchtools_migration_membership_details(department_id uuid, group_id uuid);
    CREATE TEMP TABLE churchtools_migration_group_structure(department_id uuid, group_id uuid, instance_url text, source_group_id text, source_group_guid text);
    CREATE TEMP TABLE church_groups(id uuid, department_id uuid, source_system text, source_id text);
    CREATE TEMP TABLE churchtools_migration_agenda_group_notes(department_id uuid, instance_url text, source_event_id text);
    CREATE TEMP TABLE service_events(id uuid, department_id uuid, source_system text, source_id text, title text, event_date date, start_time time, is_all_day bool, positions jsonb, cancelled_at timestamptz, updated_at timestamptz);
    CREATE TEMP TABLE churchtools_service_event_provenance(department_id uuid, event_id uuid, source_event_id text, instance_url text);
    CREATE TEMP TABLE churchtools_sync_settings(department_id uuid, instance_url text, encrypted_login_token text, enabled bool, sync_interval_minutes int, last_staffing_summary jsonb, last_sync_attempt_at timestamptz, last_sync_at timestamptz, last_sync_error text, updated_at timestamptz, people_count int, group_count int, service_count int);
    CREATE TEMP TABLE churchtools_migration_person_provenance(department_id uuid, instance_url text, source_person_id text, contact_id uuid);
    CREATE TEMP TABLE contacts(id uuid, department_id uuid, source_system text, source_id text, archived_at timestamptz);
    CREATE TEMP TABLE churchtools_migration_links(source_id text, local_record_id uuid, department_id uuid, area text);
    CREATE TEMP TABLE event_position_responses(event_id uuid, position_index int, contact_id uuid);
    CREATE TEMP TABLE event_position_swap_requests(event_id uuid, target_event_id uuid, from_position_index int, to_position_index int,
      requester_contact_id uuid, target_contact_id uuid, status text, responded_at timestamptz);
  `);
  await db.query("INSERT INTO churchtools_sync_settings VALUES($1,$2,$3,true,60)", [dept, instance, token]);
  await db.query("INSERT INTO departments VALUES($1,'Europe/Zurich')", [dept]);
  const prior = { name: "Pastor", churchToolsManaged: true, churchToolsStaffingRef: churchToolsStaffingRef(instance, "102", 41) };
  for (const [id, sourceId, roster] of [[event, "101", []], [second, "102", [local, prior]]]) {
    await db.query("INSERT INTO service_events(id, department_id, title, event_date, start_time, positions) VALUES($1,$2,$3,CURRENT_DATE,'10:00',$4)", [id, dept, "Service " + sourceId, JSON.stringify(roster)]);
    await db.query("INSERT INTO churchtools_service_event_provenance VALUES($1,$2,$3,$4)", [dept, id, sourceId, instance]);
  }
  const events = [101,102].map(id => ({ id, startDate: new Date().toISOString().slice(0,10) + "T10:00:00Z", name: "Service " + id, eventServices: [
    { id: 41, serviceId: 1, name: "Test Pastor", isAccepted: false, isValid: true },
    { id: 42, serviceId: 2, person: { domainType: "person", domainAttributes: { first_name: "Test", last_name: "Tech" } }, isValid: true },
  ] }));
  globalThis.fetch = async url => {
    const { pathname, origin, searchParams } = new URL(url);
    assert.equal(origin, instance);
    if (pathname === "/api/events") {
      const currentPage = Number(searchParams.get("page") || 1);
      pages.push(currentPage);
      const indexed = events[currentPage - 1];
      const row = currentPage === 1 && !initialDetailReads
        ? { ...indexed, eventServices: indexed.eventServices.map(slot => slot.id === 41 ? { ...slot, name: "Stale index name" } : slot) }
        : indexed;
      return Response.json({ data: [row], meta: { pagination: { currentPage, total: 2, perPage: 1 } } });
    }
    // The first detail is nonempty but omits the pastor. Only the retry has the full roster.
    if (pathname === "/api/events/101" && ++initialDetailReads === 1)
      return Response.json({data:{...events[0],eventServices:events[0].eventServices.slice(1)}});
    const responses = {
      "/api/persons": [], "/api/groups": [], "/api/resources": [],
      "/api/events/101": events[0], "/api/events/102": events[1],
      "/api/services": [{ id: 1, name: "Pastor" }, { id: 2, name: "Audio", serviceGroupName: "Production" }],
      "/api/servicegroups": [{ id: 27, name: "Production" }],
    };
    assert.ok(responses[pathname], url);
    return Response.json({ data: responses[pathname] });
  };
  const query = db.query.bind(db);
  let tick, scheduler;
  const originalInterval = globalThis.setInterval;
  // Capture the actual scheduler callback without waiting for a wall-clock interval.
  globalThis.setInterval = callback => { tick = callback; return { unref() {} }; };
  try {
    registerModuleRoutes(app, {
      realtime: { publish: (...args) => updates.push(args) },
      pool: { query, connect: async () => ({ query, release() {} }) },
      isDatabaseReady: () => true,
      resolveDepartmentId: async (request, reply, manage) => {
        assert.equal(manage, true);
        if (request.headers.admin) return dept;
        reply.code(403).send({});
        return null;
      },
      validateMutation(request, reply) {
        if (request.headers.csrf) return true;
        reply.code(403).send({});
        return false;
      },
      lockDepartmentForWrite: async () => true,
      isDepartmentWritable: async id => id === dept,
      activation: { isEnabled: () => true, onChange: () => () => {} },
      workers: { register(name, status) { if (name === "scheduler") scheduler = status; } }, replication: { register() {} },
    });
    await app.ready();
  } finally { globalThis.setInterval = originalInterval; }
  const response = await app.inject({ method: "POST", url: "/api/modules/sync/churchtools/run", headers: { admin: "yes", csrf: "yes" } });
  assert.equal(response.statusCode, 200, response.body);
  assert.ok(updates.some(([topic, site, detail]) => topic === "module:resource-scheduler:changed"
    && site === dept && detail.action === "churchtools-sync"));
  const { staffing } = response.json();
  assert.deepEqual(pages, [1, 2]);
  assert.equal(initialDetailReads, 2);
  assert.equal(staffing.eventsChecked, 2);
  assert.equal(staffing.positions, 4);
  assert.deepEqual(staffing.breakdown,{conflicts:0,named:4,idOnly:0,hidden:0,vacant:0,accepted:0,pending:2});
  assert.equal(staffing.unmatchedPositions, 1);
  assert.equal(staffing.mixedEventsForReview, 1);
  assert.equal(staffing.reviewEvents[0].id, second);
  const roster = async id => (await query("SELECT positions FROM service_events WHERE id=$1", [id])).rows[0].positions;
  assert.equal((await roster(event)).length, 2);
  assert.ok((await roster(event)).some(slot => slot.name === "Pastor" && slot.sourceAssigneeName === "Test Pastor"));
  assert.ok((await roster(event)).some(position => position.sourceAssigneeName === "Test Tech"));
  const mixed = await roster(second);
  assert.equal(mixed.length, 2);
  assert.deepEqual(mixed[0], local);
  assert.equal(mixed[1].sourceAssigneeName, "Test Pastor");
  const saved = (await query("SELECT last_staffing_summary FROM churchtools_sync_settings")).rows[0].last_staffing_summary;
  const audioRoles = [{name:"Audio",category:"Production",count:1}];
  assert.deepEqual(staffing.reviewEvents[0].roles,audioRoles);
  assert.deepEqual(saved.reviewEvents, [{ id: second, unmatched: 1, roles:audioRoles }]);
  assert.doesNotMatch(JSON.stringify(saved.reviewEvents),/Test Tech|Pastor|Local guest/);
  const filterMixed = async filter => (await app.inject({method:"GET",
    url:"/api/modules/sync/churchtools?reviewPage=1&reviewRole="+filter,headers:{admin:"yes"}})).json().staffing;
  assert.deepEqual((await filterMixed("AuD")).reviewEvents[0].roles,audioRoles);
  assert.equal((await filterMixed("AuD&reviewExactRole=true")).reviewTotal,0);
  assert.equal((await filterMixed("audio&reviewExactRole=true")).reviewTotal,1);
  assert.equal((await filterMixed("Pastor")).reviewTotal,0);
  assert.equal((await filterMixed("%25")).reviewTotal,0);
  assert.equal((await filterMixed("&reviewTeam=production")).reviewTotal,1);
  assert.equal((await filterMixed("Audio&reviewTeam=Prod")).reviewTotal,0);
  const extraRoles = [...audioRoles,{name:"Video",category:"Kids",count:1}];
  await query("UPDATE churchtools_sync_settings SET last_staffing_summary=$1::jsonb",
    [JSON.stringify({...saved,reviewEvents:[{id:second,unmatched:2,roles:extraRoles}]})]);
  assert.equal((await filterMixed("Audio&reviewTeam=Kids")).reviewTotal,0);
  assert.equal((await filterMixed("Video&reviewTeam=Kids")).reviewTotal,1);
  await query("UPDATE churchtools_sync_settings SET last_staffing_summary=$1::jsonb",[JSON.stringify(saved)]);
  console.log("PASS mixed roster review by verified service, exact team and role, partial and literal searches");
  await query("UPDATE service_events SET title='Current title' WHERE id=$1", [second]);
  const settings = async () => {
    const result = await app.inject({ method: "GET", url: "/api/modules/sync/churchtools", headers: { admin: "yes" } });
    assert.equal(result.statusCode, 200, result.body);
    return result.json().staffing;
  };
  assert.equal((await settings()).reviewEvents[0].title, "Current title");
  const retry = await app.inject({ method: "POST", url: "/api/modules/sync/churchtools/run", headers: { admin: "yes", csrf: "yes" } });
  assert.equal(retry.statusCode, 200, retry.body);
  assert.equal(retry.json().staffing.unmatchedPositions, 1);
  assert.deepEqual(await roster(second), mixed);
  assert.equal(scheduler().status, "ready");
  assert.equal(typeof tick, "function");
  const legacyMixed = structuredClone(mixed);
  delete legacyMixed[1].churchToolsStaffingRef;
  legacyMixed[1].sourceAssignmentId = "41";
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[second,JSON.stringify(legacyMixed)]);
  const priorPageCount = pages.length;
  events[1].eventServices[0].name = "Scheduled Pastor";
  delete events[1].eventServices[0].isAccepted;
  events[1].eventServices[0].is_accepted = true;
  events[0].eventServices[0].serviceGroupId = 404;
  events[0].eventServices.push({ id: 44, serviceId: 999, person: { icon: "user-shield" },
    name: "Never display this name", isValid: true });
  events[1].eventServices.push({ id: 43, service_id: 3, service_name: "Video", service_group_id: 27, name: "Video volunteer", is_valid: true });
  events[1].eventServices.push({ id: 45, service_id: 3, service_name: "Video", name: "Removed volunteer", is_valid: false });
  await query("UPDATE churchtools_sync_settings SET last_sync_attempt_at=now()-interval '2 hours', last_staffing_summary=NULL");
  tick();
  for (let attempt = 0; attempt < 150; attempt++) {
    if ((await query("SELECT last_staffing_summary FROM churchtools_sync_settings")).rows[0].last_staffing_summary) break;
    if (scheduler().error) assert.fail(scheduler().error);
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.deepEqual(pages.slice(priorPageCount), [1, 2]);
  assert.equal((await roster(second))[1].sourceAssigneeName, "Scheduled Pastor");
  assert.equal((await roster(second))[1].churchToolsStaffingRef, prior.churchToolsStaffingRef);
  assert.equal((await roster(second))[1].sourceAssignmentId, undefined);
  assert.equal((await roster(second))[1].sourceResponseStatus,"accepted");
  assert.deepEqual((await settings()).breakdown,{conflicts:0,named:5,idOnly:0,hidden:0,vacant:0,accepted:1,pending:1});
  assert.equal((await settings()).reviewEvents[0].title, "Current title");
  assert.deepEqual((await roster(second))[0], local);
  events[1].eventServices.pop();
  const scheduledRoster = await roster(second);
  assert.equal(scheduledRoster.length,3);
  assert.equal(scheduledRoster[2].name,"Video");
  assert.equal(scheduledRoster[2].category,"Production");
  assert.ok(scheduledRoster[2].churchToolsStaffingServiceRef, "missing group on a different event must not disable Video watches");
  delete events[0].eventServices[0].serviceGroupId;
  events[0].eventServices.pop();
  assert.doesNotMatch(JSON.stringify(await roster(event)), /Never display this name/);
  assert.equal(scheduledRoster[2].sourceAssigneeName,"Video volunteer");
  assert.equal((await settings()).unmatchedPositions,1,"overlapping local Audio still needs review");
  const afterAddition = await settings();
  assert.equal(afterAddition.appendedRefs,undefined);
  assert.deepEqual(afterAddition.appendedEvents[0].roleDetails,[{name:"Video",category:"Production"}]);
  assert.deepEqual(afterAddition.appendedEvents.map(({id,title,roles})=>({id,title,roles})),
    [{id:second,title:"Current title",roles:["Video"]}]);
  const storedAdditions = (await query("SELECT last_staffing_summary FROM churchtools_sync_settings")).rows[0].last_staffing_summary;
  assert.deepEqual(storedAdditions.appendedRefs,[{id:second,refs:[scheduledRoster[2].churchToolsStaffingRef]}]);
  assert.doesNotMatch(JSON.stringify(storedAdditions),/Video|Current title/);
  await query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[second]);
  assert.deepEqual((await settings()).appendedEvents,[]);
  await query("UPDATE service_events SET cancelled_at=NULL WHERE id=$1",[second]);
  console.log("PASS scheduled addition of a distinct Video role while preserving local Audio");
  tick();
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.equal(pages.length, priorPageCount + 2, "not due yet");
  const repeatRoleSync = () => app.inject({ method: "POST", url: "/api/modules/sync/churchtools/run", headers: { admin: "yes", csrf: "yes" } });
  events[1].eventServices.unshift({id: 46, service_id: 3, service_name: "Video", service_group_id: 27,
    name: "Second camera", is_valid: true, is_accepted: true});
  const expandedSync = await repeatRoleSync();
  assert.equal(expandedSync.statusCode,200,expandedSync.body);
  assert.deepEqual(expandedSync.json().staffing.appendedEvents[0].roleDetails,[{name:"Video",category:"Production"}]);
  const expandedRoster = await roster(second);
  assert.deepEqual(expandedRoster.slice(0,3), scheduledRoster);
  assert.equal(expandedRoster.length,4);
  assert.equal(expandedRoster[3].sourceAssigneeName,"Second camera");
  assert.equal(expandedRoster[3].sourceResponseStatus,"accepted");
  assert.equal((await settings()).unmatchedPositions,1);
  assert.equal((await repeatRoleSync()).statusCode,200);
  assert.deepEqual(await roster(second),expandedRoster);
  events[1].eventServices.unshift({id: 47, serviceId: 42, serviceName: "Video", serviceGroupName: "Kids",
    name: "Children's camera", isValid: true, isAccepted: false});
  const distinctTeamSync = await repeatRoleSync();
  assert.equal(distinctTeamSync.statusCode,200,distinctTeamSync.body);
  assert.deepEqual(distinctTeamSync.json().staffing.appendedEvents[0].roleDetails,[{name:"Video",category:"Kids"}]);
  const teamRoster = await roster(second);
  assert.deepEqual(teamRoster.slice(0,4), expandedRoster);
  assert.equal(teamRoster[4].sourceResponseStatus,"pending");
  assert.equal(teamRoster[4].category,"Kids");
  assert.equal((await repeatRoleSync()).statusCode,200);
  assert.deepEqual(await roster(second),teamRoster);
  events[1].eventServices.splice(0,2);
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[second,JSON.stringify(scheduledRoster)]);
  const beforeFailure = await settings();
  const savedRoster = await roster(second);
  events[1].id = events[0].id;
  const incomplete = await app.inject({ method: "POST", url: "/api/modules/sync/churchtools/run", headers: { admin: "yes", csrf: "yes" } });
  assert.equal(incomplete.statusCode, 400);
  assert.match(incomplete.json().error, /incomplete event list/);
  assert.deepEqual(await settings(), beforeFailure);
  assert.deepEqual(await roster(second), savedRoster);
  await query("UPDATE service_events SET cancelled_at=now() WHERE id=$1", [second]);
  assert.deepEqual((await settings()).reviewEvents, []);
  // The original second event is cancelled. A foreign location and an outdated
  // ChurchTools connection must not take slots or contribute to the review total.
  const visible = Array.from({ length: 53 }, (_, index) => ({
    id: randomUUID(), date: index === 52 ? 4 : index % 3, hour: 9 + index % 2, unmatched: 1 + index % 4,
  }));
  const seeded = [
    ...visible,
    { id: randomUUID(), date: 0, hour: 8, department: randomUUID(), unmatched: 1 },
    { id: randomUUID(), date: 0, hour: 8, instance: "https://previous.example.test", unmatched: 1 },
  ];
  for (const [index, row] of seeded.entries()) {
    const location = row.department ?? dept;
    await query("INSERT INTO service_events(id,department_id,title,event_date,start_time,is_all_day) VALUES($1,$2,$3,CURRENT_DATE+$4::int,make_time($5::int,0,0),false)",
      [row.id, location, "Review " + index, row.date, row.hour]);
    await query("INSERT INTO churchtools_service_event_provenance VALUES($1,$2,$3,$4)",
      [location, row.id, String(index + 300), row.instance ?? instance]);
  }
  const reviewEvents = [{ id: second, unmatched: 1 }, ...seeded.map(({ id, unmatched }) => ({ id, unmatched }))];
  await query("UPDATE churchtools_sync_settings SET last_staffing_summary=$1::jsonb WHERE department_id=$2", [
    JSON.stringify({ ...saved, reviewEvents, mixedEventsForReview: reviewEvents.length,
      unmatchedPositions: reviewEvents.reduce((sum, item) => sum + item.unmatched, 0) }), dept,
  ]);
  const expected = visible.sort((a, b) => a.date - b.date || a.hour - b.hour || a.id.localeCompare(b.id));
  const reviewPage = page => app.inject({ method: "GET", url: "/api/modules/sync/churchtools?reviewPage=" + page, headers: { admin: "yes" } });
  for (const page of [1, 2]) {
    const result = await reviewPage(page);
    assert.equal(result.statusCode, 200, result.body);
    const summary = result.json().staffing;
    assert.equal(summary.reviewTotal, expected.length);
    const entries = rows => rows.map(({ id, unmatched }) => ({ id, unmatched }));
    assert.deepEqual(entries(summary.reviewEvents), entries(expected.slice((page - 1) * 50, page * 50)));
  }
  assert.equal((await reviewPage(0)).statusCode, 400);
  const target = (await reviewPage(2)).json().staffing.reviewEvents.at(-1);
  assert.equal(target.title, "Review 52");
  const filter = "&reviewTitle=" + encodeURIComponent(target.title.toUpperCase()) + "&reviewDate=" + target.date;
  const matches = (await reviewPage("1" + filter)).json().staffing;
  assert.equal(matches.reviewTotal, 1);
  assert.deepEqual(matches.reviewEvents, [target]);
  assert.equal((await reviewPage("1&reviewTitle=%25")).json().staffing.reviewTotal, 0);
  assert.equal((await reviewPage("1&reviewTitle=Review")).json().staffing.reviewTotal, 53);
  assert.equal((await reviewPage("1&reviewDate=invalid")).statusCode, 400);
  const dates = [...new Set((await reviewPage(1)).json().staffing.reviewEvents.map(entry => entry.date))];
  const range = "&reviewDate=" + dates[1] + "&reviewThrough=" + dates[2];
  const between = (await reviewPage("1" + range)).json().staffing;
  assert.equal(between.reviewTotal,visible.filter(item => item.date === 1 || item.date === 2).length);
  assert.deepEqual([...new Set(between.reviewEvents.map(entry => entry.date))], dates.slice(1,3));
  assert.equal((await reviewPage("1&reviewThrough=" + dates[1])).statusCode,400);
  assert.equal((await reviewPage("1&reviewDate=" + dates[2] + "&reviewThrough=" + dates[1])).statusCode,400);
  const unresolvedSlot = { name:"Audio",churchToolsUnresolvedAssignee:true };
  await query("UPDATE service_events SET positions=$1 WHERE title LIKE 'Review %' OR id=$2",[JSON.stringify([
    unresolvedSlot,{...unresolvedSlot,churchToolsStaffingConcealed:true},{...unresolvedSlot,contactId:randomUUID()}
  ]),second]);
  const unresolvedPage = async (page,extra="") => {
    const result = await reviewPage(page+"&unresolved=true"+extra);
    assert.equal(result.statusCode,200,result.body);
    return result.json().staffing;
  };
  assert.equal((await unresolvedPage(1)).reviewTotal,53);
  assert.equal((await unresolvedPage(1,range)).reviewSlots,between.reviewTotal);
  const secondReviewPage = await unresolvedPage(2);
  assert.equal(secondReviewPage.reviewEvents.length,3);
  assert.equal(secondReviewPage.reviewSlots,53);
  assert.deepEqual(secondReviewPage.reviewRoles,[{name:"Audio",count:53}]);
  assert.deepEqual((await unresolvedPage(1,filter)).reviewEvents,[{...target,unmatched:1,roles:[{name:"Audio",count:1}]}]);
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[target.id,JSON.stringify([
    unresolvedSlot,unresolvedSlot,{...unresolvedSlot,name:"Pastor"},{...unresolvedSlot,name:"Private",churchToolsStaffingConcealed:true}
  ])]);
  assert.deepEqual((await unresolvedPage(1,filter)).reviewEvents[0].roles,[{name:"Audio",count:2},{name:"Pastor",count:1}]);
  assert.deepEqual((await unresolvedPage(1,filter+"&reviewRole=auD")).reviewEvents,[{...target,unmatched:2,roles:[{name:"Audio",count:2}]}]);
  const exact = await unresolvedPage(2,"&reviewRole=AuDiO&reviewExactRole=true");
  assert.deepEqual(exact.reviewRoles,[{name:"Audio",count:54}]);
  assert.equal(exact.reviewSlots,54);
  assert.equal((await unresolvedPage(1,"&reviewRole=aud&reviewExactRole=true")).reviewTotal,0);
  assert.equal((await unresolvedPage(1,"&reviewRole=private")).reviewTotal,0);
  assert.equal((await unresolvedPage(1,"&reviewRole=%25")).reviewTotal,0);
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[target.id,JSON.stringify([
    unresolvedSlot, {...unresolvedSlot,category:"Production"}, {...unresolvedSlot,category:"Kids"},
    {...unresolvedSlot,category:"Kids",churchToolsStaffingConcealed:true}
  ])]);
  const separated = await unresolvedPage(1,filter);
  assert.equal(separated.reviewRoles.length,3);
  assert.equal(separated.reviewSlots,3);
  const kids = await unresolvedPage(1,"&reviewRole=audio&reviewExactRole=true&reviewTeam=KiDs");
  assert.deepEqual(kids.reviewRoles,[{name:"Audio",category:"Kids",count:1}]);
  assert.deepEqual(kids.reviewEvents,[{...target,unmatched:1,roles:kids.reviewRoles}]);
  assert.equal((await unresolvedPage(1,filter+"&reviewTeam=")).reviewSlots,1);
  assert.equal((await unresolvedPage(1,filter+"&reviewTeam=Kid")).reviewSlots,0);
  await query("UPDATE service_events SET positions='[]' WHERE id=$1",[target.id]);
  assert.equal((await unresolvedPage(1,filter)).reviewTotal,0);
  assert.equal((await unresolvedPage(1)).reviewTotal,52);
  const refreshEvent = async (headers = {admin:"yes",csrf:"yes"}) =>
    app.inject({method:"POST",url:"/api/modules/sync/churchtools/events/"+event+"/staffing",headers});
  assert.equal((await refreshEvent({admin:"yes"})).statusCode,403);
  assert.equal((await refreshEvent({csrf:"yes"})).statusCode,403);
  const originalRoster = await roster(event);
  const pastorIndex = originalRoster.findIndex(slot => slot.name === "Pastor");
  assert.ok(pastorIndex >= 0);
  const pastorSlot = originalRoster[pastorIndex];
  const unresolvedRoster = originalRoster.map((slot,i) => i===pastorIndex ? {
    name:slot.name,churchToolsManaged:true,churchToolsStaffingRef:slot.churchToolsStaffingRef,churchToolsUnresolvedAssignee:true
  } : slot);
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[event,JSON.stringify(unresolvedRoster)]);
  events[0].eventServices[0] = {id:41,serviceId:1,personId:92401,isAccepted:false,isValid:true};
  const missing = await refreshEvent();
  assert.equal(missing.statusCode,200,missing.body);
  assert.equal(missing.json().reviewReasons.unresolved,1);
  assert.equal((await roster(event))[pastorIndex].churchToolsUnresolvedAssignee,true);
  events[0].eventServices[0].person = {domain_type:"person",domain_attributes:{first_name:"Recovered",last_name:"Pastor"}};
  const compare = headers => app.inject({method:"GET",url:"/api/modules/sync/churchtools/events/"+event+"/staffing/comparison",headers});
  assert.equal((await compare({})).statusCode,403);
  const comparison = await compare({admin:"yes"});
  assert.equal(comparison.statusCode,200,comparison.body);
  assert.match(comparison.headers["cache-control"],/no-store/);
  assert.equal(comparison.json().filled,1);
  assert.equal(comparison.json().positionsChanged,true);
  assert.equal(comparison.json().roles.find(row=>row.role==="Pastor").source,1);
  assert.doesNotMatch(comparison.body,/Recovered|92401|contactId|staffingRef|sourceAssigneeName/i);
  assert.deepEqual(await roster(event),unresolvedRoster);
  console.log("PASS read-only roster comparison, projected fill, privacy and manager access");
  const pastorCoverage = comparison.json().roles.find(row=>row.role==="Pastor").coverage;
  assert.equal(pastorCoverage.source.assigned,1);
  assert.equal(pastorCoverage.saved.unverified,1);
  assert.equal(pastorCoverage.proposed.assigned,1);
  const reviewedRefresh = headers => app.inject({method:"POST",
    url:"/api/modules/sync/churchtools/events/"+event+"/staffing/reviewed",headers});
  assert.equal((await reviewedRefresh({admin:"yes"})).statusCode,403);
  assert.equal((await reviewedRefresh({csrf:"yes"})).statusCode,403);
  const missingRevision = await reviewedRefresh({admin:"yes",csrf:"yes"});
  assert.equal(missingRevision.statusCode,409,missingRevision.body);
  assert.equal(missingRevision.json().code,"staffing_changed");
  assert.deepEqual(await roster(event),unresolvedRoster);
  const reviewedHeaders = {admin:"yes",csrf:"yes","x-staffing-revision":comparison.json().revision};
  assert.match(reviewedHeaders["x-staffing-revision"],/^[a-f0-9]{64}$/);
  events[0].eventServices[0].person.domain_attributes.first_name = "Changed";
  const changedSource = await reviewedRefresh(reviewedHeaders);
  assert.equal(changedSource.statusCode,409,changedSource.body);
  assert.equal(changedSource.json().code,"staffing_changed");
  assert.deepEqual(await roster(event),unresolvedRoster);
  events[0].eventServices[0].person.domain_attributes.first_name = "Recovered";
  const localEdit = [...unresolvedRoster,{name:"Local duty"}];
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[event,JSON.stringify(localEdit)]);
  assert.equal((await refreshEvent(reviewedHeaders)).statusCode,409);
  assert.deepEqual(await roster(event),localEdit);
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[event,JSON.stringify(unresolvedRoster)]);
  const recovered = await reviewedRefresh(reviewedHeaders);
  assert.equal((await refreshEvent(reviewedHeaders)).statusCode,409);
  console.log("PASS compared refresh rejects changed source, local edits and replay");
  assert.equal(recovered.json().filled,1,recovered.body);
  const resolvedSlot = (await roster(event))[pastorIndex];
  assert.equal(resolvedSlot.sourceAssigneeName,"Recovered Pastor");
  assert.equal(resolvedSlot.churchToolsUnresolvedAssignee,undefined);
  assert.equal(resolvedSlot.contactId,undefined);
  assert.equal(resolvedSlot.churchToolsStaffingRef,pastorSlot.churchToolsStaffingRef);
  assert.ok(!JSON.stringify(resolvedSlot).includes("92401"));
  events[0].eventServices[0].isAccepted=true;
  const changed = await refreshEvent();
  assert.equal(changed.json().responsesUpdated,1,changed.body);
  assert.equal(changed.json().status,"updated");
  assert.equal((await roster(event))[pastorIndex].sourceResponseStatus,"accepted");
  assert.equal((await refreshEvent()).json().status,"current");
  const recoveredContact = randomUUID(), duplicateContact = randomUUID();
  await query("INSERT INTO contacts VALUES ($1,$2,'churchtools','92401',null),($3,$2,'churchtools','92401',null)",[recoveredContact,dept,duplicateContact]);
  assert.equal((await refreshEvent()).json().contactsLinked,undefined);
  assert.equal((await roster(event))[pastorIndex].contactId,undefined);
  await query("UPDATE contacts SET archived_at=now() WHERE id=$1",[duplicateContact]);
  events[0].eventServices[0].person.domain_attributes.first_name = "Other";
  assert.equal((await refreshEvent()).json().contactsLinked,undefined);
  assert.equal((await roster(event))[pastorIndex].contactId,undefined);
  events[0].eventServices[0].person.domain_attributes.first_name = "Recovered";
  const linked = await refreshEvent();
  assert.equal(linked.json().contactsLinked,1,linked.body);
  assert.equal(linked.json().status,"updated");
  assert.equal((await roster(event))[pastorIndex].contactId,recoveredContact);
  assert.equal((await refreshEvent()).json().status,"current");
  const oldSlots = await roster(event);
  delete oldSlots[pastorIndex].churchToolsStaffingRef;
  delete oldSlots[pastorIndex].contactId;
  delete oldSlots[pastorIndex].sourceResponseStatus;
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[event,JSON.stringify(oldSlots)]);
  const adoptedPastor = await refreshEvent();
  assert.equal(adoptedPastor.json().contactsLinked,1,adoptedPastor.body);
  assert.equal(adoptedPastor.json().responsesUpdated,1,adoptedPastor.body);
  const refreshedPastor = (await roster(event))[pastorIndex];
  assert.equal(refreshedPastor.contactId,recoveredContact);
  assert.equal(refreshedPastor.sourceResponseStatus,"accepted");
  assert.equal(refreshedPastor.churchToolsStaffingRef,pastorSlot.churchToolsStaffingRef);
  assert.equal((await refreshEvent()).json().status,"current");
  await query("CREATE TEMP TABLE department_memberships(user_id uuid,department_id uuid,contact_id uuid); ALTER TABLE event_position_responses ADD status text");
  const viewer = randomUUID();
  await query("INSERT INTO department_memberships VALUES ($1,$2,$3)",[viewer,dept,recoveredContact]);
  const personal = async id => (await query(`SELECT ${myServiceDutiesSql} AS roles FROM service_events event WHERE event.id=$1 AND event.department_id=$2`,[event,dept,id,...staffingPrivacyLabels])).rows[0].roles;
  assert.deepEqual(await personal(viewer),[{name:"Pastor",status:"accepted"}]);
  assert.deepEqual(await personal(randomUUID()),[]);
  console.log("PASS recovered pastor appears on the linked volunteer's personal calendar only");
  for (const [isAccepted, expected, previous] of [[false,"pending","accepted"],[true,"accepted","pending"]]) {
    events[0].eventServices[0].isAccepted = isAccepted;
    const preview = await compare({admin:"yes"});
    assert.equal(preview.json().responsesUpdated,1,preview.body);
    const pastorPreview = preview.json().roles.find(row => row.role === "Pastor");
    assert.equal(pastorPreview.responseChanges,1);
    const counts = pastorPreview.coverage;
    for (const stage of ["source","saved","proposed"]) {
      assert.equal(counts[stage][expected],stage === "saved" ? 0 : 1);
      assert.equal(counts[stage][previous],stage === "saved" ? 1 : 0);
    }
    assert.doesNotMatch(preview.body,/Recovered|92401|contactId|staffingRef|sourceAssigneeName/i);
    assert.deepEqual(await personal(viewer),[{name:"Pastor",status:previous}]);
    const applied = await refreshEvent();
    assert.equal(applied.json().responsesUpdated,1,applied.body);
    const currentSlot = (await roster(event))[pastorIndex];
    assert.equal(currentSlot.contactId,recoveredContact);
    assert.equal(currentSlot.sourceResponseStatus,expected);
    assert.deepEqual(await personal(viewer),[{name:"Pastor",status:expected}]);
    assert.deepEqual(await personal(randomUUID()),[]);
    assert.equal((await refreshEvent()).json().status,"current");
  }
  console.log("PASS linked pastor confirmation changes reach personal duties only after refresh");
  console.log("PASS late contact linking, ambiguous records, changed names, archived contacts and repeat");
  unresolvedRoster[pastorIndex].sourceResponseStatus = "accepted";
  await query("UPDATE service_events SET positions=$2 WHERE id=$1",[event,JSON.stringify(unresolvedRoster)]);
  events[0].eventServices[0] = {id:41,serviceId:1,isValid:true};
  const openingPreview = (await compare({admin:"yes"})).json();
  assert.equal(openingPreview.reopened,1);
  assert.equal(openingPreview.positionsChanged,true);
  const opening = openingPreview.roles.find(row=>row.role==="Pastor").coverage;
  assert.equal(opening.source.vacant,1);
  assert.equal(opening.saved.unverified,1);
  assert.equal(opening.proposed.vacant,1);
  console.log("PASS role coverage distinguishes projected vacancies from unresolved and named assignments");
  const reopened = await refreshEvent();
  assert.equal(reopened.json().reopened,1,reopened.body);
  assert.equal(reopened.json().status,"updated");
  const vacancy = (await roster(event))[pastorIndex];
  assert.equal((await compare({admin:"yes"})).json().positionsChanged,false);
  assert.equal(vacancy.sourceResponseStatus,undefined);
  assert.equal(vacancy.churchToolsUnresolvedAssignee,undefined);
  assert.equal((await refreshEvent()).json().status,"current");
  events[0].eventServices[0] = {id:41,serviceId:1,personId:92401,isAccepted:true,isValid:true,
    person:{domainType:"person",domainIdentifier:"92402",title:"Conflicting name"}};
  const conflictPreview = await compare({admin:"yes"});
  assert.equal(conflictPreview.json().roles.find(row=>row.role==="Pastor").reviewReasons.conflicts,1);
  assert.doesNotMatch(conflictPreview.body,/Conflicting name|92401|92402|contactId/i);
  assert.deepEqual((await roster(event))[pastorIndex],vacancy);
  console.log("PASS role-level comparison reasons without leaking conflicting identities");
  const conflict = await refreshEvent();
  assert.equal(conflict.json().reviewReasons.conflicts,1,conflict.body);
  assert.equal(conflict.json().reviewReasons.unresolved,0);
  assert.equal(conflict.json().reviewRequired,1);
  const disputed = (await roster(event))[pastorIndex];
  assert.equal(disputed.churchToolsUnresolvedAssignee,true);
  assert.equal(disputed.contactId,undefined);
  assert.equal(disputed.sourceAssigneeName,undefined);
  assert.equal(disputed.sourceResponseStatus,undefined);
  assert.deepEqual(await personal(viewer),[]);
  events[0].eventServices[0].person.domainIdentifier = "92401";
  assert.equal((await refreshEvent()).json().filled,1);
  assert.equal((await roster(event))[pastorIndex].contactId,recoveredContact);
  console.log("PASS conflicting source identities held for review until corrected");
  // Restore the mixed roster replaced by the cancelled-event paging fixture.
  await query("UPDATE service_events SET cancelled_at=null, positions=$2 WHERE id=$1",[second,JSON.stringify(savedRoster)]);
  events[1].id = 102;
  events[0].eventServices[0] = {id:41,serviceId:1,personId:92401,isAccepted:true,isValid:true};
  const runRoster = async () => {
    const result = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
    assert.equal(result.statusCode,200,result.body);
    return (await roster(event)).find(slot => slot.name === "Pastor");
  };
  await query("UPDATE contacts SET archived_at=null WHERE id=$1",[duplicateContact]);
  const beforeMove = await roster(event);
  await query("UPDATE service_events SET event_date=event_date+1 WHERE id=$1",[event]);
  await runRoster();
  assert.deepEqual(await roster(event),beforeMove);
  assert.deepEqual((await settings()).movedEvents.map(row=>row.id),[event]);
  const held = (await query("SELECT last_staffing_summary FROM churchtools_sync_settings")).rows[0].last_staffing_summary;
  assert.deepEqual(held.movedEvents,[event]);
  await query("UPDATE service_events SET event_date=event_date-1 WHERE id=$1",[event]);
  assert.equal((await runRoster()).contactId,undefined);
  assert.equal((await settings()).movedEvents,undefined);
  await query("UPDATE contacts SET archived_at=now() WHERE id=$1",[duplicateContact]);
  assert.equal((await runRoster()).contactId,recoveredContact);
  const visiblePastor = events[0].eventServices[0];
  events[0].eventServices[0] = {id:41,serviceId:1,person:{icon:"user-shield"},name:"Private",isValid:true};
  await query("UPDATE service_events SET event_date=event_date+1 WHERE id=$1",[event]);
  const hiddenAfterMove = await runRoster();
  assert.equal(hiddenAfterMove.sourceAssigneeName,concealedChurchToolsAssigneeLabel);
  assert.equal(hiddenAfterMove.contactId,undefined);
  assert.deepEqual((await settings()).movedEvents.map(row=>row.id),[event]);
  await query("UPDATE service_events SET event_date=event_date-1 WHERE id=$1",[event]);
  events[0].eventServices[0] = visiblePastor;
  assert.equal((await runRoster()).contactId,recoveredContact);
  const normalSource=globalThis.fetch;
  const beforeEmpty=await roster(event);
  let shortReads = 0;
  globalThis.fetch = async url => {
    if (new URL(url).pathname !== "/api/events/101") return normalSource(url);
    shortReads++;
    return Response.json({data:{...events[0],eventServices:events[0].eventServices.slice(1)}});
  };
  events[1].eventServices[0].name = "Updated beside short roster";
  await runRoster();
  assert.equal(shortReads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.deepEqual((await settings()).missingServiceEvents.map(row => row.id), [event]);
  assert.equal((await roster(second))[1].sourceAssigneeName,"Updated beside short roster");
  globalThis.fetch=normalSource;
  await runRoster();
  assert.equal((await settings()).missingServiceCount,0);
  console.log("PASS repeated short event details preserve the roster, isolate review and recover");
  events[0].eventServices.push({ id: 46, serviceId: 999, personName: "Unknown assignment", isValid: true });
  events[1].eventServices[0].name = "Updated during missing service";
  await runRoster();
  assert.deepEqual(await roster(event), beforeEmpty);
  assert.equal((await roster(second))[1].sourceAssigneeName, "Updated during missing service");
  const missingSummary = await settings();
  assert.equal(missingSummary.missingServiceCount, 1);
  assert.deepEqual(missingSummary.missingServiceEvents.map(row => row.id), [event]);
  assert.doesNotMatch(JSON.stringify(missingSummary), /Unknown assignment/);
  events[0].eventServices.pop();
  await runRoster();
  assert.equal((await settings()).missingServiceCount, 0);
  console.log("PASS missing service isolation, saved roster preservation, review link and recovery");
  let reads=0;
  globalThis.fetch=async url=>{
    if(new URL(url).pathname==="/api/events/101"){
      reads++;
      return Response.json({data:{...events[0],eventServices:[]}});
    }
    return normalSource(url);
  };
  assert.equal((await refreshEvent()).json().status,"no_visible_staffing");
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  reads=0;
  const emptySource = globalThis.fetch;
  globalThis.fetch=async url=>{
    if(new URL(url).pathname!=="/api/events/101") return normalSource(url);
    reads++;
    return Response.json({data:{id:101}});
  };
  assert.equal((await refreshEvent()).statusCode,502);
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  reads=0;
  events[1].eventServices[0].name="Updated despite omitted roster";
  await runRoster();
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.equal((await settings()).emptyRosterConflicts,1);
  assert.ok(JSON.stringify(await roster(second)).includes("Updated despite omitted roster"));
  const listedRoles = events[0].eventServices;
  delete events[0].eventServices;
  reads=0;
  events[1].eventServices[0].name="Updated with no roster in index";
  await runRoster();
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.deepEqual((await settings()).emptyRosterEvents.map(row=>row.id),[event]);
  assert.ok(JSON.stringify(await roster(second)).includes("Updated with no roster in index"));
  globalThis.fetch=emptySource;
  reads=0;
  await runRoster();
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.deepEqual((await settings()).emptyRosterEvents.map(row=>row.id),[event]);
  reads=0;
  globalThis.fetch=async url=>{
    if(new URL(url).pathname!=="/api/events/101") return normalSource(url);
    reads++;
    return Response.json({data:{...events[0],eventServices:reads===1 ? [] : listedRoles}});
  };
  await runRoster();
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.equal((await settings()).emptyRosterConflicts,0);
  events[0].eventServices=listedRoles;
  console.log("PASS omitted staffing with and without index roles protects saved roles and allows independent event updates");
  globalThis.fetch=emptySource;
  reads=0;
  events[1].eventServices[0].name="Updated during conflict";
  await runRoster();
  assert.equal(reads,2);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.equal((await settings()).emptyRosterConflicts,1);
  await query("UPDATE service_events SET title='Renamed service' WHERE id=$1",[event]);
  const skippedEvents=(await settings()).emptyRosterEvents;
  assert.deepEqual(skippedEvents.map(({id,title,time})=>[id,title,time]),[[event,"Renamed service","10:00"]]);
  assert.match(skippedEvents[0].date,/^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await roster(second))[1].sourceAssigneeName,"Updated during conflict");
  await query("DELETE FROM churchtools_service_event_provenance WHERE event_id=$1",[event]);
  await query("UPDATE service_events SET source_system='churchtools',source_id='101' WHERE id=$1",[event]);
  await runRoster();
  assert.deepEqual((await settings()).emptyRosterEvents,skippedEvents);
  await query("UPDATE service_events SET cancelled_at=now() WHERE id=$1",[event]);
  assert.deepEqual((await settings()).emptyRosterEvents,[]);
  await query("UPDATE service_events SET cancelled_at=null WHERE id=$1",[event]);
  await query("INSERT INTO churchtools_service_event_provenance VALUES($1,$2,'101','https://previous.example.test')",[dept,event]);
  assert.deepEqual((await settings()).emptyRosterEvents,[]);
  await runRoster();
  assert.deepEqual((await settings()).emptyRosterEvents,[]);
  globalThis.fetch=normalSource;
  await runRoster();
  assert.equal((await settings()).skippedAmbiguousRoster,1);
  assert.deepEqual(await roster(event),beforeEmpty);
  assert.equal((await refreshEvent()).statusCode,404);
  await query("UPDATE churchtools_service_event_provenance SET instance_url=$2 WHERE event_id=$1",[event,instance]);
  await query("UPDATE service_events SET source_system=null,source_id=null WHERE id=$1",[event]);
  reads=0;
  globalThis.fetch=async url=>{
    if(new URL(url).pathname==="/api/events/101" && ++reads===1)
      return Response.json({data:{id:101}});
    return normalSource(url);
  };
  const retryResult=await refreshEvent();
  assert.equal(retryResult.statusCode,200,retryResult.body);
  assert.ok(["current","updated"].includes(retryResult.json().status),retryResult.body);
  assert.equal(reads,2);
  assert.equal((await roster(event)).find(slot=>slot.name==="Pastor").contactId,recoveredContact);
  reads=0;
  assert.equal((await runRoster()).contactId,recoveredContact);
  assert.equal(reads,2);
  assert.equal((await settings()).emptyRosterConflicts,0);
  assert.deepEqual((await settings()).emptyRosterEvents,[]);
  globalThis.fetch=normalSource;
  // Explicit withdrawals in the detail are authoritative even if the index lags.
  globalThis.fetch=async url=>new URL(url).pathname==="/api/events/101"
    ? Response.json({data:{...events[0],eventServices:events[0].eventServices.map(slot=>({...slot,isValid:false}))}})
    : normalSource(url);
  assert.equal(await runRoster(),undefined);
  assert.equal((await settings()).emptyRosterConflicts,0);
  globalThis.fetch=normalSource;
  assert.equal((await runRoster()).contactId,recoveredContact);
  events[0].eventServices=[];
  assert.equal(await runRoster(),undefined);
  assert.equal((await roster(event)).length,0);
  await query("ALTER TABLE service_events ADD kind text, ADD end_time time, ADD location text, ADD description text, ADD room text, ADD time_plan jsonb, ADD created_at timestamptz");
  const fresh = { id: 103, name: "New service", startDate: new Date().toISOString(), eventServices: [
    { id: 51, serviceId: 1, personId: 92401, name: "New pastor", isValid: true },
    { id: 51, serviceId: 999, name: "Unverified role", isValid: true },
  ] };
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path === "/api/events") return Response.json({ data: [fresh] });
    if (path === "/api/events/103") return Response.json({ data: fresh });
    return normalSource(url);
  };
  await runRoster();
  const newId = (await query("SELECT id FROM service_events WHERE source_id='103'")).rows[0].id;
  assert.deepEqual((await roster(newId)).map(p => p.name), ["Pastor"]);
  assert.deepEqual((await settings()).missingServiceEvents.map(row => row.id), [newId]);
  assert.equal((await roster(newId))[0].churchToolsStaffingRef, undefined);
  assert.equal((await roster(newId))[0].contactId, recoveredContact);
  await query("INSERT INTO event_position_responses(event_id, position_index, contact_id, status) VALUES ($1,0,$2,'accepted')", [newId, recoveredContact]);
  const directRoles = fresh.eventServices;
  const directFetch = globalThis.fetch;
  delete fresh.eventServices;
  reads = 0;
  globalThis.fetch = async url => {
    if (new URL(url).pathname !== "/api/events/103") return directFetch(url);
    reads++;
    return Response.json({ data: { ...fresh, eventServices: [] } });
  };
  await runRoster();
  assert.equal(reads, 2);
  assert.deepEqual((await settings()).emptyRosterEvents.map(row => row.id), [newId]);
  assert.equal((await roster(newId))[0].contactId, recoveredContact);
  globalThis.fetch = directFetch;
  fresh.eventServices = directRoles;
  fresh.eventServices[1].id = 52;
  fresh.eventServices[0].name = "Changed pastor";
  fresh.name = "Rescheduled service";
  fresh.startDate = "2026-11-29T09:00:00Z";
  fresh.endDate = "2026-11-29T10:15:00Z";
  fresh.location = "East hall";
  await runRoster();
  assert.equal((await roster(newId))[0].sourceAssigneeName, "New pastor");
  assert.deepEqual((await query("SELECT contact_id, status FROM event_position_responses WHERE event_id=$1", [newId])).rows,
    [{ contact_id: recoveredContact, status: "accepted" }]);
  const schedule = (await query("SELECT title,event_date::text AS date,start_time::text AS start,end_time::text AS finish,location FROM service_events WHERE id=$1", [newId])).rows[0];
  assert.deepEqual(schedule, { title: "Rescheduled service", date: "2026-11-29", start: "10:00:00", finish: "11:15:00", location: "East hall" });
  assert.equal((await settings()).missingServiceEvents[0].title, "Rescheduled service");
  fresh.eventServices[1].serviceName = "Band";
  await runRoster();
  assert.deepEqual((await roster(newId)).map(p => p.name), ["Pastor", "Band"]);
  assert.equal((await roster(newId))[0].sourceAssigneeName, "Changed pastor");
  assert.equal((await settings()).missingServiceCount, 0);
  console.log("PASS new event with partial staffing, stable retry, complete recovery");
  const fullDirectSource = globalThis.fetch;
  globalThis.fetch = async url => new URL(url).pathname === "/api/events/103"
    ? Response.json({data:{...fresh,eventServices:[{...fresh.eventServices[1],person:{icon:"user-shield"}}]}})
    : fullDirectSource(url);
  fresh.location = "West hall";
  await runRoster();
  const protectedDirect = await roster(newId);
  assert.deepEqual(protectedDirect.map(slot=>slot.name), ["Pastor","Band"]);
  assert.equal(protectedDirect[0].sourceAssigneeName,"Changed pastor");
  assert.doesNotMatch(JSON.stringify(protectedDirect), /Unverified role/);
  assert.equal((await query("SELECT location FROM service_events WHERE id=$1",[newId])).rows[0].location,"West hall");
  assert.deepEqual((await settings()).missingServiceEvents.map(row=>row.id),[newId]);
  globalThis.fetch = fullDirectSource;
  fresh.location = "East hall";
  await runRoster();
  assert.equal((await settings()).missingServiceCount,0);
  const localSong = randomUUID(), localArrangement = randomUUID();
  await query(`CREATE TEMP TABLE worship_songs(id uuid, department_id uuid, title text, active boolean);
    CREATE TEMP TABLE worship_song_arrangements(id uuid, song_id uuid, active boolean)`);
  await query("INSERT INTO worship_songs VALUES($1,$2,'Catalog hymn',true)",[localSong,dept]);
  await query("INSERT INTO worship_song_arrangements VALUES($1,$2,true)",[localArrangement,localSong]);
  await query("INSERT INTO churchtools_migration_links VALUES($1,$2,$3,'song'),($4,$5,$3,'song_arrangement')",
    [instance+"#17",localSong,dept,instance+"#17/19",localArrangement]);
  fresh.agenda = {items:[
    {type:"song", song:{songId:17,arrangementId:19}, duration:121},
    {type:"song", title:"Hidden", song:{songId:17}, startTimes:{"103":null}},
    {type:"song", title:"Reprise", song:{songId:17,arrangementId:999}, durationMinutes:2, startTimes:{"103":"2026-11-29T09:20:00Z"}},
    {type:"text", title:"Closing", song:{songId:17}, time:"10:45"},
  ]};
  await runRoster();
  const readPlan = async () => (await query("SELECT time_plan FROM service_events WHERE id=$1",[newId])).rows[0].time_plan;
  assert.deepEqual(await readPlan(),[
    {title:"Catalog hymn",songId:localSong,arrangementId:localArrangement,durationMinutes:3},
    {title:"Reprise",songId:localSong,arrangementUnavailable:true,durationMinutes:2,startTime:"10:20"},
    {title:"Closing",startTime:"10:45"},
  ]);
  const indexedAgenda = fresh.agenda;
  const detailedAgenda = { items: [
    {type:"text", title:"Opening", duration:90, responsible:{persons:[{service:"[Pastor]"}]},
      serviceGroupNotes:[{serviceGroupId:3,note:"Private team cue"}]},
    {type:"song", song:{songId:17,arrangementId:19}, responsible:{text:"[Band], [Pastor]"}},
    {type:"text", title:"Hidden detail",startTimes:{"103":null}},
  ] };
  const indexSource = globalThis.fetch;
  globalThis.fetch = async url => new URL(url).pathname === "/api/events/103"
    ? Response.json({data:{...fresh,agenda:detailedAgenda}}) : indexSource(url);
  await runRoster();
  const detailPlan = await readPlan();
  assert.equal(detailPlan.length,2);
  assert.equal(detailPlan[0].title,"Opening");
  assert.equal(detailPlan[0].durationMinutes,2);
  assert.equal(detailPlan[0].position,"Pastor");
  assert.deepEqual(detailPlan[1].responsiblePositions,["Band","Pastor"]);
  assert.equal(detailPlan[1].songId,localSong);
  const fullAgendaSource = globalThis.fetch;
  globalThis.fetch = async url => new URL(url).pathname === "/api/events/103"
    ? Response.json({data:{...fresh,eventServices:fresh.eventServices.slice(1),agenda:{
        items:[{...detailedAgenda.items[0],title:"Revised opening",duration:180},detailedAgenda.items[1]]
      }}}) : indexSource(url);
  await runRoster();
  assert.deepEqual(await readPlan(), [{...detailPlan[0],title:"Revised opening",durationMinutes:3},detailPlan[1]]);
  globalThis.fetch = fullAgendaSource;
  assert.doesNotMatch(JSON.stringify(detailPlan),/Private team cue|Hidden detail|Reprise/);
  delete fresh.agenda;
  await runRoster();
  assert.deepEqual(await readPlan(),detailPlan);
  fresh.startDate = "2026-11-29T23:10:00Z";
  fresh.endDate = "2026-11-30T00:30:00Z";
  detailedAgenda.eventStartPosition = 3;
  detailedAgenda.items = [
    {type:"header",title:"Preparation"},
    {type:"text",title:"Line check",duration:1200,startTimes:{"103":"2026-11-29T22:50:00Z"}},
    {type:"text",title:"Hidden check",startTimes:{"103":null}},
    {type:"header",title:"Service"},
    {type:"song",song:{songId:17},duration:180},
    {type:"text",title:"Welcome",start:"2026-11-29T23:15:00Z"},
  ];
  await runRoster();
  const phased = await readPlan();
  assert.deepEqual(phased.map(item=>item.timing),["before-service","before-service","service","service","service"]);
  assert.deepEqual(phased.map(item=>item.sourceOffsetMinutes),[undefined,-20,undefined,undefined,5]);
  assert.deepEqual(scheduleServicePlan(phased,"00:10").map(row=>[row.startTime,row.dayOffset]),
    [["23:50",-1],["23:50",-1],["00:10",0],["00:10",0],["00:15",0]]);
  assert.equal(scheduleServicePlan(phased,"09:00")[1].startTime,"08:40");
  const nestedSource = globalThis.fetch;
  fresh.agenda = { ...indexedAgenda, eventStartPosition: 0 };
  globalThis.fetch = async url => new URL(url).pathname === "/api/events/103"
    ? Response.json({data:{...fresh,agenda:undefined,agendaItems:detailedAgenda.items,eventStartPosition:3}})
    : indexSource(url);
  await runRoster();
  assert.deepEqual(await readPlan(),phased,"Flat detail items retain their own preparation boundary");
  globalThis.fetch = nestedSource;
  delete fresh.agenda;
  detailedAgenda.items[1].startTimes["103"]="23:50";
  await runRoster();
  assert.equal((await readPlan())[1].sourceOffsetMinutes,-20);
  detailedAgenda.items[1].isBeforeEvent=false;
  await runRoster();
  assert.ok((await readPlan()).every(item=>!item.timing && item.sourceOffsetMinutes===undefined));
  console.log("PASS scheduled preparation, hidden rows, midnight offsets, rescheduling and conflicting boundaries");
  detailedAgenda.eventStartPosition = 0;
  detailedAgenda.items = [
    {type:"text", title:"Medley", duration:300},
    {type:"song", song:{songId:17}, duration:0},
    {type:"song", title:"Reprise", song:{songId:17}, durationMinutes:0},
    {type:"text", title:"Prayer", duration:120},
    {type:"song", title:"Unlinked", song:{songId:999}, duration:0},
    {type:"song", title:"No duration", song:{songId:17}},
  ];
  await runRoster();
  const medley = await readPlan();
  assert.deepEqual(medley.map(item=>item.durationMinutes),[5,0,0,2,undefined,undefined]);
  assert.deepEqual(liveSegments(medley)[0],{start:0,anchor:0,end:3});
  const live = timedRunSheet({timePlan:medley,startTime:"10:00",isAllDay:false});
  assert.equal(live.find(row=>row.item.title==="Medley").end,605);
  assert.equal(live.find(row=>row.item.title==="Prayer").start,605);
  console.log("PASS linked zero-minute songs share the medley segment without advancing live timing");
  detailedAgenda.items=[];
  await runRoster();
  assert.deepEqual(await readPlan(),[]);
  globalThis.fetch = indexSource;
  fresh.agenda = indexedAgenda;
  console.log("PASS detailed agenda precedence, roles, privacy and explicit clearing");
  await query("UPDATE worship_songs SET active=false WHERE id=$1",[localSong]);
  await runRoster();
  assert.deepEqual(await readPlan(),[{title:"Song",durationMinutes:3},{title:"Reprise",durationMinutes:2,startTime:"10:20"},{title:"Closing",startTime:"10:45"}]);
  console.log("PASS scheduled agenda links, timing, hidden items and inactive catalog entries");
  await query(`ALTER TABLE service_events ADD cancelled_by uuid, ADD cancellation_reason text;
    CREATE TEMP TABLE service_event_lifecycle_audit(id uuid,department_id uuid,event_id uuid,action text,reason text)`);
  const savedDirect = await roster(newId);
  const savedMigrated = await roster(event);
  const unknown = { id: 77, serviceId: 999, isValid: true };
  let cancellationRoster = "omitted";
  const cancellationRows = [fresh, events[0]].map(row => ({ ...row, isCanceled: true, eventServices: [unknown] }));
  globalThis.fetch = async url => {
    const path = new URL(url).pathname;
    if (path === "/api/events") return Response.json({ data: cancellationRows });
    const row = cancellationRows.find(item => path === "/api/events/" + item.id);
    if (!row) return normalSource(url);
    if (!row.isCanceled || cancellationRoster === "partial") return Response.json({data:row});
    return Response.json({data:{id:row.id,isCanceled:true,eventServices:cancellationRoster === "empty" ? [] : undefined}});
  };
  const lifecycle = async () => (await query("SELECT action FROM service_event_lifecycle_audit ORDER BY action")).rows.map(row => row.action);
  await runRoster();
  await runRoster();
  assert.deepEqual(await lifecycle(), ["cancelled", "cancelled"]);
  assert.deepEqual(await roster(newId),savedDirect);
  assert.deepEqual(await roster(event),savedMigrated);
  for (cancellationRoster of ["empty","partial"]) {
    await runRoster();
    assert.deepEqual(await lifecycle(), ["cancelled", "cancelled"]);
    assert.deepEqual(await roster(newId),savedDirect);
    assert.deepEqual(await roster(event),savedMigrated);
  }
  console.log("PASS cancellations with omitted, empty and partial staffing preserve direct and migrated rosters");
  assert.equal((await settings()).missingServiceCount, 0);
  await query("UPDATE service_events SET cancelled_by=$2, cancellation_reason='Local decision' WHERE id=$1", [event, recoveredContact]);
  cancellationRows.forEach(row => row.isCanceled = false);
  await runRoster();
  await runRoster();
  assert.deepEqual(await lifecycle(), ["cancelled", "cancelled", "restored"]);
  assert.equal((await query("SELECT cancellation_reason FROM service_events WHERE id=$1",[event])).rows[0].cancellation_reason,"Local decision");
  assert.deepEqual(await roster(newId), savedDirect);
  assert.deepEqual(await roster(event), savedMigrated);
  assert.deepEqual((await settings()).missingServiceEvents.map(row => row.id), [newId]);
  cancellationRows[0].eventServices.push({ id: 51, serviceId: 1, person: { icon: "user-shield" }, name: "Private", isValid: true });
  await runRoster();
  await runRoster();
  const redacted = await roster(newId);
  assert.equal(redacted[0].sourceAssigneeName, concealedChurchToolsAssigneeLabel);
  assert.equal(redacted[0].contactId, undefined);
  assert.deepEqual(redacted[1], savedDirect[1]);
  assert.equal((await query("SELECT * FROM event_position_responses WHERE event_id=$1",[newId])).rowCount, 0);
  assert.doesNotMatch(JSON.stringify(redacted), /Changed pastor|Private/);

  // A missing index roster must not prevent a real withdrawal or a later restoration.
  const currentRoles = fresh.eventServices;
  delete fresh.eventServices;
  globalThis.fetch = async url => new URL(url).pathname === "/api/events/103"
    ? Response.json({ data: { ...fresh, eventServices: currentRoles.map(role => ({ ...role, isValid: false })) } })
    : fullDirectSource(url);
  await runRoster();
  assert.deepEqual(await roster(newId), []);
  assert.equal((await settings()).emptyRosterConflicts, 0);
  globalThis.fetch = fullDirectSource;
  fresh.eventServices = currentRoles;
  await runRoster();
  assert.deepEqual((await roster(newId)).map(slot => slot.name), ["Pastor", "Band"]);
  fresh.eventServices = [];
  await runRoster();
  assert.deepEqual(await roster(newId), []);
  assert.equal((await settings()).emptyRosterConflicts, 0);
  console.log("PASS direct withdrawals, restoration and confirmed empty staffing");
  fresh.eventServices = currentRoles;
  const catalogPages = [];
  let repeatPage = false;
  globalThis.fetch = async url => {
    const { pathname, searchParams } = new URL(url);
    if (pathname !== "/api/services" && pathname !== "/api/servicegroups") return fullDirectSource(url);
    const page = Number(searchParams.get("page"));
    const services = pathname === "/api/services";
    catalogPages.push([pathname, page]);
    const source = services
      ? [{id:2,name:"Audio"}, {id:1,name:"Pastor",service_group_id:28}]
      : [{id:27,name:"Production"}, {id:28,name:"Programme"}];
    const current = repeatPage ? 1 : page;
    return Response.json({ data: [source[current - 1]], meta: { pagination: services
      ? {currentPage:current,total:2,perPage:1} : {current_page:current,total_count:2,per_page:1} } });
  };
  await runRoster();
  const pagedRoster = await roster(newId);
  assert.deepEqual(pagedRoster.map(slot => slot.name), ["Pastor","Band"]);
  assert.equal(pagedRoster[0].category, "Programme");
  assert.equal(pagedRoster[0].contactId, recoveredContact);
  for (const path of ["/api/services","/api/servicegroups"]) {
    assert.ok(catalogPages.some(([endpoint,page]) => endpoint === path && page === 2));
  }
  repeatPage = true;
  const repeated = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
  assert.ok(repeated.statusCode >= 400, repeated.body);
  assert.deepEqual(await roster(newId), pagedRoster);
  console.log("PASS later service and group catalog pages, repeated-page protection");
  await query(`ALTER TABLE contacts ADD first_name text, ADD last_name text, ADD email text, ADD phone text,
    ADD status text, ADD updated_at timestamptz;
    ALTER TABLE churchtools_migration_membership_details ADD contact_id uuid`);
  let directoryCase = "complete";
  globalThis.fetch = async url => {
    const {pathname,searchParams} = new URL(url);
    if (pathname !== "/api/persons") return fullDirectSource(url);
    const page = Number(searchParams.get("page"));
    const data = page === 1 ? [{id:92399,firstName:"Member"}] :
      directoryCase === "missing" ? [] : directoryCase === "duplicate" ? [{id:92399}] :
      directoryCase === "malformed" ? [{}] : [{id:92401,firstName:"Pastor"}];
    return Response.json({data, meta:{pagination:{perPage:1,currentPage:page,total:2}}});
  };
  await runRoster();
  const savedDirectory = async () => (await query("SELECT id,first_name FROM contacts WHERE department_id=$1 ORDER BY id",[dept])).rows;
  const completeDirectory = await savedDirectory();
  assert.ok(completeDirectory.some(person => person.id === recoveredContact && person.first_name === "Pastor"), "Missing second-page pastor");
  assert.equal(completeDirectory.find(person => person.id === duplicateContact)?.first_name, null);
  const linkedRoster = await roster(newId);
  assert.equal(linkedRoster[0].contactId, recoveredContact);
  for (directoryCase of ["missing","duplicate","malformed"]) {
    const failed = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
    assert.ok(failed.statusCode >= 400, directoryCase);
    assert.deepEqual(await savedDirectory(), completeDirectory);
    assert.deepEqual(await roster(newId), linkedRoster);
  }
  console.log("PASS capped people pages and no cleanup on incomplete directories");
  directoryCase = "complete";
  const peopleSource = globalThis.fetch;
  await query(`ALTER TABLE church_groups ADD name text, ADD description text, ADD group_type text,
    ADD visibility text, ADD visibility_local_override boolean DEFAULT false, ADD created_at timestamptz, ADD updated_at timestamptz;
    CREATE TEMP TABLE group_members (group_id uuid, contact_id uuid, PRIMARY KEY(group_id,contact_id))`);
  let omitPage = "";
  globalThis.fetch = async url => {
    const {pathname,searchParams} = new URL(url);
    const groups = pathname === "/api/groups";
    if (!groups && pathname !== "/api/groups/32/members") return peopleSource(url);
    const page = Number(searchParams.get("page"));
    const source = groups ? [{id:31,name:"Welcome",members:[]},{id:32,name:"Speakers"}] : [{personId:92399},{personId:92401}];
    const data = omitPage === pathname && page === 2 ? [] : [source[page-1]];
    return Response.json({data,meta:{pagination:{current_page:page,total_count:2,per_page:1}}});
  };
  await runRoster();
  const linkedMembers = async () => (await query(`SELECT grp.source_id, member.contact_id
    FROM church_groups grp LEFT JOIN group_members member ON member.group_id=grp.id
    WHERE grp.department_id=$1 ORDER BY grp.source_id,member.contact_id`,[dept])).rows;
  const membersBefore = await linkedMembers();
  assert.equal(membersBefore.length,3);
  assert.ok(membersBefore.some(member => member.source_id === "32" && member.contact_id === recoveredContact));
  for (omitPage of ["/api/groups","/api/groups/32/members"]) {
    const failed = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
    assert.ok(failed.statusCode >= 400, omitPage);
    assert.deepEqual(await linkedMembers(), membersBefore);
    assert.deepEqual(await savedDirectory(), completeDirectory);
  }
  console.log("PASS incomplete groups and member pages preserve linked volunteers");
  omitPage = "";
  await query("UPDATE contacts SET archived_at=null WHERE id=$1", [duplicateContact]);
  const duplicateSync = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
  assert.equal(duplicateSync.statusCode,400);
  assert.match(duplicateSync.json().error,/Multiple active contacts/);
  assert.deepEqual(await linkedMembers(), membersBefore);
  assert.deepEqual(await savedDirectory(), completeDirectory);
  assert.deepEqual(await roster(newId), linkedRoster);
  await query("UPDATE contacts SET archived_at=now() WHERE id=$1", [duplicateContact]);
  const familySource = globalThis.fetch;
  const family = randomUUID(), localA = randomUUID(), localB = randomUUID(), unique = randomUUID();
  await query(`INSERT INTO contacts(id,department_id,email,first_name) VALUES
    ($1,$5,'family@example.org','Family'),($2,$5,'local@example.org','One'),
    ($3,$5,'LOCAL@example.org','Two'),($4,$5,'unique@example.org','Unique')`,
    [family,localA,localB,unique,dept]);
  globalThis.fetch = async url => new URL(url).pathname === "/api/persons" ? Response.json({data:[
    {id:92399,firstName:"Member"}, {id:92401,firstName:"Pastor"},
    {id:93001,email:"Family@example.org",firstName:"First"}, {id:93002,email:"family@example.org",firstName:"Second"},
    {id:93003,email:"local@example.org",firstName:"Third"}, {id:93004,email:"Unique@example.org",firstName:"Fourth"}
  ]}) : familySource(url);
  await runRoster();
  await runRoster();
  const identities = (await query("SELECT id,source_id,first_name FROM contacts WHERE department_id=$1",[dept])).rows;
  for (const id of [family, localA, localB]) assert.equal(identities.find(row => row.id === id)?.source_id,null);
  assert.equal(identities.find(row => row.id === unique)?.source_id,"93004");
  for (const id of ["93001","93002","93003","93004"]) assert.equal(identities.filter(row => row.source_id === id).length,1);
  assert.deepEqual(await linkedMembers(), membersBefore);
  console.log("PASS duplicate person links roll back and shared email addresses do not merge volunteers");
  const reviewedPerson = randomUUID(), otherChurch = randomUUID();
  await query(`INSERT INTO contacts(id,department_id,source_system,source_id,first_name) VALUES
    ($1,$3,null,null,'Local pastor'),($2,$3,'churchtools','95000','Different church')`,[reviewedPerson,otherChurch,dept]);
  await query(`INSERT INTO churchtools_migration_person_provenance(department_id,instance_url,source_person_id,contact_id)
    VALUES ($1,$2,'94000',$3),($1,'https://another.example.org','95000',$4)`,[dept,instance,reviewedPerson,otherChurch]);
  const verifiedFeed = globalThis.fetch;
  let foreignConflict = false;
  globalThis.fetch = async url => {
    const {pathname,searchParams} = new URL(url);
    if (pathname === "/api/persons") {
      const payload = await (await verifiedFeed(url)).json();
      payload.data.push({id:94000,firstName:"Remote pastor"});
      if (foreignConflict) payload.data.push({id:95000,firstName:"Unrelated person"});
      return Response.json(payload);
    }
    if (pathname === "/api/groups/32/members" && searchParams.get("page") === "2")
      return Response.json({data:[{personId:94000}],meta:{pagination:{currentPage:2,total:2,perPage:1}}});
    return verifiedFeed(url);
  };
  fresh.eventServices[0].personId = 94000;
  await runRoster();
  await runRoster();
  assert.equal((await roster(newId))[0].contactId,reviewedPerson);
  assert.ok((await linkedMembers()).some(row => row.contact_id === reviewedPerson));
  assert.equal((await query("SELECT id FROM contacts WHERE source_id='94000'")).rowCount,0);
  assert.deepEqual((await query("SELECT first_name,source_system FROM contacts WHERE id=$1",[reviewedPerson])).rows,
    [{first_name:"Local pastor",source_system:null}]);
  assert.equal((await query("SELECT first_name FROM contacts WHERE id=$1",[otherChurch])).rows[0]?.first_name,"Different church");
  await query("ALTER TABLE service_events ADD churchtools_responsible_contact_ids uuid[] DEFAULT '{}'");
  const eventAdmins = async () => (await query("SELECT churchtools_responsible_contact_ids AS ids FROM service_events WHERE id=$1",[newId])).rows[0].ids;
  fresh.event_admin_ids = [94000, "92401", 94000];
  await runRoster();
  assert.deepEqual(await eventAdmins(),[reviewedPerson, recoveredContact]);
  fresh.adminIds = [];
  await runRoster();
  assert.deepEqual(await eventAdmins(),[reviewedPerson, recoveredContact]);
  delete fresh.event_admin_ids;
  delete fresh.adminIds;
  await runRoster();
  assert.deepEqual(await eventAdmins(),[reviewedPerson, recoveredContact]);
  fresh.admin_ids = [];
  await runRoster();
  assert.deepEqual(await eventAdmins(),[]);
  console.log("PASS event administrators from verified and direct contacts, conflicting fields and explicit removal");
  fresh.eventServices.push(
    { id: 7501, name: "Guest pastor", assigneeName: "Guest Speaker", isAccepted: true },
    { id: 7502, name: "Stage audio", assignee_name: "Sound Volunteer", is_accepted: false },
    { id: 7503, name: "Stage video" }
  );
  for (let pass = 0; pass < 2; pass++) {
    await runRoster();
    const legacy = (await roster(newId)).filter(slot => ["Guest pastor", "Stage audio", "Stage video"].includes(slot.name));
    assert.deepEqual(legacy.map(slot => [slot.name, slot.sourceAssigneeName, slot.sourceResponseStatus]), [
      ["Guest pastor", "Guest Speaker", "accepted"], ["Stage audio", "Sound Volunteer", "pending"],
      ["Stage video", undefined, undefined]
    ]);
  }
  fresh.eventServices.splice(-3);
  console.log("PASS legacy role labels preserve explicit volunteers and vacancies on repeated import");
  foreignConflict = true;
  const foreignRun = await app.inject({method:"POST",url:"/api/modules/sync/churchtools/run",headers:{admin:"yes",csrf:"yes"}});
  assert.equal(foreignRun.statusCode,400);
  assert.equal((await query("SELECT first_name FROM contacts WHERE id=$1",[otherChurch])).rows[0]?.first_name,"Different church");
  console.log("PASS reviewed native volunteer reused for duties and membership, unrelated source protected");
  console.log("PASS concealed pastor cleared during incomplete sync without changing Band");
  console.log("PASS partial roster cancellation, restoration, local override and idempotent audit");
  console.log("PASS contradictory roster retry, preservation, independent event progress and genuine empty roster");
  console.log("PASS full sync resolves unique active contacts without a people feed and skips duplicates");
  console.log("PASS reopened vacancy clears obsolete acceptance and reports once");
  console.log("PASS scoped event refresh, name-only recovery, status persistence and repeat");
  console.log("PASS unresolved event paging, privacy, connection scope and recovered assignments");
  console.log("PASS manual and scheduled staffing sync, paging, mixed roster, review persistence and failed sync recovery");
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
  else process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = originalKey;
  await app.close();
  await db.end();
}
