// ABSENCE_TEST_DATABASE_URL=... node --import tsx scripts/test-team-absence-calendar.mjs
// Use a disposable PostgreSQL database. All tables are session-local.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { checkSelectedCancellation } from "./check-selected-cancellation.mjs";
import { checkStaffingRanking } from "./check-staffing-ranking.mjs";
import Fastify from "fastify";
import { registerPersonServiceWorkload } from "../src/modules/people-records/person-service-workload.ts";
import { checkServicePlanReport } from "./check-service-plan-report.mjs";
import { inflateRawSync } from "node:zlib";
import { registerModuleRoutes as registerReports } from "../src/modules/reports/routes.ts";
import { absenceConflictReport } from "../src/event-absence-conflicts.ts";
import { staffingAssignmentAvailability, staffingLineupHasUnavailableCandidates } from "../src/event-staffing-suggestions.ts";
import pg from "pg";
import { registerModuleRoutes } from "../src/modules/event-absences/routes.ts";

assert.ok(process.env.ABSENCE_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL });
import { isServerModuleEnabled, setServerModuleEnabled } from "../src/modules/module-sdk.ts";
import { registerEventVolunteerAbsenceRoutes } from "../src/event-volunteer-absences.ts";
const app = Fastify();
const reportMember = randomUUID(), dept = randomUUID(), other = randomUUID(), service = randomUUID();
await db.connect();
try {
  await checkSelectedCancellation(db);
  await db.query(`
    SET search_path TO pg_temp;
    CREATE TEMP TABLE departments(id uuid, time_zone text);
    CREATE TEMP TABLE contacts(id uuid, department_id uuid, first_name text, last_name text, archived_at timestamptz);
    CREATE TEMP TABLE event_person_absences(id uuid DEFAULT gen_random_uuid(), department_id uuid, contact_id uuid,
      starts_on date, ends_on date, status text, reason text DEFAULT 'illness', private_note text DEFAULT 'do not disclose');
    CREATE TEMP TABLE event_volunteer_absences(id uuid DEFAULT gen_random_uuid(), department_id uuid, contact_id uuid,
      starts_on date, ends_on date, starts_at timestamptz, ends_at timestamptz);
    CREATE TEMP TABLE service_events(id uuid, department_id uuid, event_date date, cancelled_at timestamptz, positions jsonb, source_system text);
    CREATE TEMP TABLE event_position_responses(event_id uuid, position_index integer, contact_id uuid, status text);
  `);
  await db.query("INSERT INTO departments VALUES($1,'Europe/Zurich'),($2,'UTC')", [dept, other]);
  const people = Array.from({ length: 30 }, () => randomUUID());
  for (const [i, id] of people.entries()) {
    const site = i === 29 ? other : dept;
    await db.query("INSERT INTO contacts VALUES($1,$2,'Test',$3,$4)", [id, site, "Staff" + String(i).padStart(2, "0"), i === 28 ? new Date() : null]);
    if (i !== 25) await db.query("INSERT INTO event_person_absences(department_id,contact_id,starts_on,ends_on,status) VALUES($1,$2,$3,$4,$5)",
      [site, id, i === 26 ? "2027-02-01" : "2026-12-31", i === 26 ? "2027-02-02" : "2027-01-01", i === 27 ? "cancelled" : "active"]);
  }
  await db.query(`INSERT INTO event_volunteer_absences(department_id,contact_id,starts_on,ends_on,starts_at,ends_at)
    VALUES ($1,$2,'2026-12-31','2027-01-01',NULL,NULL),
      ($1,$3,'2027-01-31','2027-01-31','2027-01-30T23:30:00Z','2027-01-31T01:00:00Z')`, [dept, people[0], people[25]]);
  const positions = ["Audio", "Declined", "Audio helper"].map((category,i) => ({ contactId: people[i], category, name: "Role" }));
  positions.push({contactId: people[0], category: "Video", name: "Camera"},
    {contactId: people[0], category: "Audio", name: "Monitor"});
  await db.query(`INSERT INTO service_events VALUES ($1,$2,'2027-01-18',NULL,$3),
    (gen_random_uuid(),$2,'2027-01-02',now(),$4),(gen_random_uuid(),$2,'2027-02-01',NULL,$4)`,
    [service, dept, JSON.stringify(positions), JSON.stringify([{ contactId: people[0], category: "Excluded", name: "Role" }])]);
  await db.query("INSERT INTO event_position_responses VALUES($1,1,$2,'declined')", [service, people[1]]);
  registerModuleRoutes(app, {
    pool: { query: db.query.bind(db), connect: async () => ({ query: db.query.bind(db), release() {} }) }, isDatabaseReady: () => true,
    resolveDepartmentId: async request => {
      request.activeDepartmentPermissions = request.headers.manager ? ["events_manage"] : [];
      return dept;
    },
  });
  async function read(params = {}, expected = 200, manager = true) {
    const query = new URLSearchParams({ from: "2027-01-01", to: "2027-01-31", ...params });
    const response = await app.inject({ method: "GET", url: "/api/modules/event-absences/team-calendar?" + query,
      headers: manager ? { manager: "yes" } : {} });
    assert.equal(response.statusCode, expected, response.body);
    if (expected === 200) {
      assert.match(response.headers["cache-control"], /no-store/);
      assert.doesNotMatch(response.body, /illness|do not disclose|privateNote|reason|contactId|[0-9a-f]{8}-[0-9a-f]{4}-/i);
    }
    return response.json();
  }
  await read({}, 403, false);
  for (const params of [{ page: 0 }, { to: "2027-02-01" }, { to: "2026-12-31" }, { from: "2027-02-30" }]) await read(params, 400);
  const scoped = await read({eventId:service});
  assert.deepEqual(scoped.people.map(p=>p.displayName),["Test Staff00","Test Staff02"]);
  assert.equal(scoped.total,2);
  const monitors = await read({eventId:service, category:"Audio", role:"monITOR"});
  assert.deepEqual(monitors.roles, ["Monitor","Role"]);
  assert.equal(monitors.total,1);
  assert.deepEqual(monitors.people[0].duties.map(item=>item.role),["Monitor"]);
  assert.deepEqual((await read({category:"Audio",role:"Camera"})).daily,{});
  assert.equal((await read({role:"Camera"})).total,1);
  assert.deepEqual((await read({role:"Camera"})).people[0].matchingCategories,["Video"]);
  assert.deepEqual(monitors.people[0].matchingRoles,[{category:"Audio",role:"Monitor"}]);
  assert.deepEqual((await read({role:"Camera"})).people[0].matchingRoles,[{category:"Video",role:"Camera"}]);
  assert.deepEqual(monitors.people[0].matchingCategories,["Audio"]);
  assert.equal((await read({role:"Cam"})).total,0);
  await read({role:"Camera"},403,false);
  assert.deepEqual(scoped.people[0].duties.map(duty=>duty.role),["Role","Camera","Monitor"]);
  assert.deepEqual((await read({eventId:service,category:"Video"})).people[0].duties,
    [{role:"Camera",category:"Video",accepted:false}]);
  assert.deepEqual((await read()).people[0].duties,[]);
  assert.deepEqual(scoped.daily,{"2027-01-01":2});
  assert.deepEqual((await read({eventId:service,category:"audio"})).people[0].categories,["Audio","Video"]);
  assert.equal((await read({eventId:randomUUID()})).total,0);
  await read({eventId:service},403,false);
  await read({eventId:"invalid"},400);
  const testRoles = [{contactId:people[3],name:"Pastor",sourceResponseStatus:"accepted"},
    {contactId:people[4],category:"Hidden",churchToolsStaffingConcealed:true},
    {contactId:people[5],category:"Unresolved",churchToolsUnresolvedAssignee:true}];
  await db.query("UPDATE service_events SET positions=$2 WHERE id=$1",[service,JSON.stringify(testRoles)]);
  const limited = await read({eventId:service});
  assert.deepEqual(limited.people.map(p=>p.displayName),["Test Staff03"]);
  assert.deepEqual(limited.categories,[]);
  assert.deepEqual(limited.people[0].categories,[]);
  assert.deepEqual(limited.people[0].duties,[{role:"Pastor",category:null,accepted:true}]);
  await db.query("UPDATE service_events SET positions=$2 WHERE id=$1",[service,JSON.stringify(positions)]);
  const first = await read();
  assert.equal(first.people.length, 25);
  assert.equal(first.total, 26);
  const focused = await read({awayOn:"2027-01-31"});
  assert.deepEqual(focused.people.map(person => person.displayName), ["Test Staff25"]);
  assert.equal(focused.total, first.total);
  assert.deepEqual(focused.daily, first.daily);
  assert.equal(focused.hasMore, false);
  assert.equal((await read({awayOn:"2027-01-01",category:"Video"})).people.length,1);
  assert.equal((await read({awayOn:"2027-01-31",category:"Audio"})).people.length,0);
  assert.equal((await read({awayOn:"2027-01-01",q:"Staff25"})).people.length,0);
  for (const awayOn of ["2026-12-31","2027-02-01","2027-01-32"]) await read({awayOn},400);
  await read({awayOn:"2027-01-31"},403,false);
  assert.deepEqual(first.daily, { "2027-01-01": 25, "2027-01-31": 1 });
  assert.deepEqual((await read({ page: 2 })).daily, first.daily);
  assert.deepEqual((await read({ category: "Audio" })).daily, { "2027-01-01": 1 });
  assert.deepEqual((await read({ q: "Staff25" })).daily, { "2027-01-31": 1 });
  assert.deepEqual((await read({ category: "Declined" })).daily, {});
  assert.equal(first.hasMore, true);
  assert.equal(first.people[0].absences.length, 1, "duplicate full-day rows");
  assert.deepEqual(first.categories.slice().sort(), ["Audio", "Audio helper", "Video"]);
  assert.deepEqual(first.people[0].categories.slice().sort(), ["Audio", "Video"]);
  assert.equal((await read({category:"Video"})).total,1);
  assert.equal((await read({category:"Audio"})).total,1);
  const last = await read({ page: 2 });
  assert.equal(last.people.length, 1);
  assert.equal(last.hasMore, false);
  assert.equal(last.people[0].displayName, "Test Staff25");
  assert.equal(new Date(last.people[0].absences[0].startsAtUtc).toISOString(), "2027-01-30T23:30:00.000Z");
  assert.equal((await read({ to: "2027-01-30", q: "Staff25" })).people.length, 0);
  assert.equal((await read({ from: "2027-01-31" })).people.length, 1);
  assert.deepEqual((await read({ category: "aUDio" })).people.map(p => p.displayName), ["Test Staff00"]);
  assert.deepEqual((await read({ q: "staFF15" })).people.map(p => p.displayName), ["Test Staff15"]);
  assert.equal((await read({ category: "Declined" })).people.length, 0);
  assert.equal((await read({ category: "Audio", q: "Staff15" })).people.length, 0);
  await db.query(`INSERT INTO event_volunteer_absences(department_id,contact_id,starts_on,ends_on,starts_at,ends_at)
    VALUES ($1,$2,'2027-01-03','2027-01-04','2027-01-03T22:00:00Z','2027-01-03T23:00:00Z')`, [dept, people[25]]);
  const midnight = await read({ from: "2027-01-03", to: "2027-01-03" });
  assert.equal(midnight.people[0].absences[0].endsOn, "2027-01-03");
  assert.equal((await read({ from: "2027-01-04", to: "2027-01-04" })).people.length, 0);
  await db.query(`INSERT INTO event_volunteer_absences(department_id,contact_id,starts_on,ends_on,starts_at,ends_at)
    VALUES ($1,$2,'2027-01-03','2027-01-04','2027-01-03T22:30:00Z','2027-01-04T01:00:00Z')`, [dept, people[25]]);
  assert.deepEqual((await read({from:"2027-01-03",to:"2027-01-04"})).daily, {"2027-01-03":1,"2027-01-04":1});
  await db.query(`ALTER TABLE service_events ADD updated_at timestamptz DEFAULT now(), ADD title text DEFAULT 'Staff15 event', ADD is_all_day boolean DEFAULT true,
    ADD start_time time, ADD end_time time, ADD location text DEFAULT 'Central', ADD room text DEFAULT 'Chapel';
    UPDATE service_events SET event_date='2027-01-01' WHERE event_date='2027-01-18'`);
  await db.query("ALTER TABLE departments ADD enabled_modules text[]");
  await db.query("CREATE TEMP TABLE department_memberships(department_id uuid,user_id uuid,contact_id uuid)");
  await db.query("INSERT INTO department_memberships VALUES ($1,$2,$3)", [dept,reportMember,people[0]]);
  const personal = Fastify();
  personal.addHook("onRequest", async request => { request.authenticatedUser = { id: reportMember }; });
  registerEventVolunteerAbsenceRoutes(personal,{pool:db,available:()=>true,resolveScope:async req=>req.headers.other ? other : dept});
  const own = async (month, headers={}) => {
    const response = await personal.inject({ url: "/api/events/volunteer-absences?month=" + month, headers });
    assert.equal(response.statusCode, 200, response.body);
    assert.doesNotMatch(response.body, /illness|do not disclose/);
    return response.json().conflicts;
  };
  assert.deepEqual(await own("2027-01"), [service]);
  assert.deepEqual(await own("2027-01", {other:"yes"}), []);
  assert.deepEqual(await own("2027-03"), []);
  assert.equal((await personal.inject({url:"/api/events/volunteer-absences?month=2027-13"})).statusCode,400);
  await db.query("UPDATE department_memberships SET contact_id=$1",[people[25]]);
  const night = randomUUID();
  await db.query(`INSERT INTO service_events(id,department_id,event_date,positions,is_all_day,start_time,end_time)
    VALUES($1,$2,'2027-01-30',$3,false,'23:45','00:31')`,[night,dept,JSON.stringify([{name:"Band",contactId:people[25]}])]);
  assert.deepEqual(await own("2027-01"),[night]);
  await db.query("UPDATE service_events SET end_time='00:30' WHERE id=$1",[night]);
  assert.deepEqual(await own("2027-01"),[]);
  await db.query("UPDATE service_events SET end_time='00:31' WHERE id=$1",[night]);
  await db.query("INSERT INTO event_position_responses VALUES ($1,0,$2,'declined')",[night,people[25]]);
  assert.deepEqual(await own("2027-01"),[]);
  await db.query("DELETE FROM event_position_responses WHERE event_id=$1",[night]);
  await db.query("UPDATE service_events SET positions=$2 WHERE id=$1",[night,JSON.stringify([{name:"Band",contactId:people[25],churchToolsStaffingConcealed:true}])]);
  assert.deepEqual(await own("2027-01"),[]);
  await db.query("DELETE FROM service_events WHERE id=$1",[night]);
  await personal.close();
  await db.query("DROP TABLE pg_temp.department_memberships");
  console.log("PASS scoped personal duty conflicts, timed boundaries, overnight, declined and hidden roles");
  const warnings = Fastify();
  warnings.addHook("onRequest",async request=>{request.authenticatedUser={id:reportMember};});
  registerEventVolunteerAbsenceRoutes(warnings,{pool:db,available:()=>true,validateMutation:()=>true,resolveScope:async (req,reply,manage)=>{
    if (!manage || !req.headers.manager) { reply.code(403).send(); return null; }
    return req.headers.other ? other : dept;
  }});
  const draft = (overrides={},headers={manager:"yes"}) => warnings.inject({
    method:"POST",url:"/api/events/series-availability",headers,payload:{
      dates:["2027-01-01","2027-01-04"],contactIds:[people[0],people[25]],allDay:false,startTime:"00:00",endTime:"01:00",...overrides
    }
  });
  assert.equal((await draft({},{})).statusCode,403);
  const preview = await draft();
  assert.equal(preview.statusCode,200,preview.body);
  assert.deepEqual(preview.json(),{incomplete:false,conflicts:[
    {date:"2027-01-01",contactId:people[0]},{date:"2027-01-04",contactId:people[25]}]});
  assert.deepEqual((await draft({dates:["2027-01-03"],startTime:"23:00",endTime:"01:00"})).json().conflicts,
    [{date:"2027-01-03",contactId:people[25]}]);
  assert.deepEqual((await draft({dates:["2027-01-04"],startTime:"02:00",endTime:"03:00"})).json().conflicts,[]);
  assert.deepEqual((await draft({contactIds:[people[28],people[29]]})).json(),{incomplete:true,conflicts:[]});
  assert.equal((await draft({dates:["2027-01-01","2028-01-03"]})).statusCode,400);
  assert.equal((await draft({dates:["2027-01-01","2027-01-01"]})).statusCode,400);
  const warning = headers=>warnings.inject({url:"/api/events/"+service+"/volunteer-conflicts",headers});
  assert.equal((await warning({})).statusCode,403);
  assert.deepEqual((await warning({manager:"yes",other:"yes"})).json(),{conflicts:[],incomplete:true});
  await db.query("BEGIN");
  try {
    const slots = [{name:"Audio",contactId:people[0]},{name:"Audio",contactId:people[0],sourceResponseStatus:"declined"},
      {name:"Audio",contactId:people[0]},{name:"Audio",contactId:people[0],sourceResponseStatus:"declined"}];
    await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify(slots),service]);
    await db.query("INSERT INTO event_position_responses VALUES ($1,2,$2,'declined'),($1,3,$2,'accepted')",[service,people[0]]);
    const response = await warning({manager:"yes"});
    assert.equal(response.statusCode,200,response.body);
    const own = [0,3].map(positionIndex=>({positionIndex,name:"Audio",contactId:people[0],absent:true,overlap:false}));
    assert.equal(response.json().incomplete,false);
    const revision = response.json().rosterRevision;
    assert.ok(revision);
    await db.query("UPDATE service_events SET updated_at=updated_at+interval '1 microsecond' WHERE id=$1",[service]);
    assert.notEqual((await warning({manager:"yes"})).json().rosterRevision,revision);
    assert.deepEqual(response.json().conflicts,own);
    assert.equal(response.json().unverified,false);
    for (const [item,unverified] of [
      [{name:"Open"},false], [{name:"Guest",guestAssigneeName:"Private Guest"},true],
      [{name:"Pastor",sourcePastorName:"Private Pastor"},true],
      [{name:"Unresolved",churchToolsUnresolvedAssignee:true},true],
      [{name:"Hidden",contactId:people[0],churchToolsStaffingConcealed:true},true],
      [{name:"Declined",sourceResponseStatus:"declined",sourceAssigneeName:"Private Guest"},false],
    ]) {
      await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([item]),service]);
      const checked = (await warning({manager:"yes"})).json();
      assert.equal(checked.unverified,unverified,item.name);
      assert.deepEqual(checked.unverifiedSlots,unverified ? [0] : []);
      assert.deepEqual(checked.conflicts,[]);
      assert.doesNotMatch(JSON.stringify(checked),/Private|Hidden|Unresolved/);
    }
    await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([
      {name:"Vacant"}, {name:"Guest",guestAssigneeName:"Private Guest"},
      {name:"Declined",sourceResponseStatus:"declined",sourcePastorName:"Private Pastor"},
      {name:"Unknown",churchToolsUnresolvedAssignee:true}
    ]),service]);
    const unresolved = await warning({manager:"yes"});
    assert.deepEqual(unresolved.json().unverifiedSlots,[1,3]);
    assert.doesNotMatch(unresolved.body,/Private|Guest|Unknown/);
    const enabled = isServerModuleEnabled("event-absences");
    try {
      slots.push({name:"Pastor",contactId:people[2]}, {name:"Band",contactId:people[27]},
        {name:"Video",contactId:people[28]}, {name:"Other",contactId:people[29]},
        {name:"Private",contactId:people[0],churchToolsStaffingConcealed:true},
        {name:"Unresolved",contactId:people[2],churchToolsUnresolvedAssignee:true});
      await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify(slots),service]);
      setServerModuleEnabled("event-absences",true);
      assert.deepEqual((await warning({manager:"yes"})).json().conflicts,own);
      await db.query("UPDATE departments SET enabled_modules=ARRAY['event-absences'] WHERE id=$1",[dept]);
      assert.deepEqual((await draft({allDay:true,contactIds:[people[1]]})).json(),
        {incomplete:false,conflicts:[{date:"2027-01-01",contactId:people[1]}]});
      assert.deepEqual((await warning({manager:"yes"})).json().conflicts,
        [...own,{positionIndex:4,name:"Pastor",contactId:people[2],absent:true,overlap:false}]);
      setServerModuleEnabled("event-absences",false);
      assert.deepEqual((await warning({manager:"yes"})).json().conflicts,own);
    } finally { setServerModuleEnabled("event-absences",enabled); }
    console.log("PASS team conflicts gated by site and server, merged with volunteer availability and privacy filtered");
    const duty = randomUUID();
    const roster = JSON.stringify([{name:"Audio",contactId:people[2]}]);
    await db.query("UPDATE service_events SET is_all_day=false,start_time='00:15',end_time='01:00',positions=$2 WHERE id=$1",[service,roster]);
    await db.query(`INSERT INTO service_events(id,department_id,event_date,is_all_day,start_time,end_time,positions)
      VALUES ($1,$2,'2026-12-31',false,'23:45','00:30',$3)`,[duty,dept,roster]);
    const overlaps = async () => (await warning({manager:"yes"})).json().conflicts;
    const expected = [{positionIndex:0,name:"Audio",contactId:people[2],absent:false,overlap:true,
      duties:[{eventId:duty,positionIndex:0,name:"Audio"}]}];
    assert.deepEqual(await overlaps(),expected);
    await db.query("UPDATE service_events SET end_time='00:15' WHERE id=$1",[duty]);
    assert.deepEqual(await overlaps(),[]);
    await db.query("UPDATE service_events SET event_date='2027-01-01',start_time='00:15',end_time=null WHERE id=$1",[duty]);
    assert.deepEqual(await overlaps(),expected);
    await db.query("UPDATE service_events SET start_time='01:00' WHERE id=$1",[duty]);
    assert.deepEqual(await overlaps(),[]);
    await db.query("UPDATE service_events SET is_all_day=true WHERE id=$1",[duty]);
    assert.deepEqual(await overlaps(),expected);
    await db.query("INSERT INTO event_position_responses VALUES ($1,0,$2,'declined')",[duty,people[2]]);
    assert.deepEqual(await overlaps(),[]);
    await db.query("DELETE FROM event_position_responses WHERE event_id=$1",[duty]);
    await db.query("UPDATE service_events SET positions=jsonb_set(positions,'{0,churchToolsStaffingConcealed}','true') WHERE id=$1",[duty]);
    assert.deepEqual(await overlaps(),[]);
    await db.query("UPDATE service_events SET event_date='2026-12-31',start_time='23:00',end_time='00:00' WHERE id=$1",[service]);
    await db.query("INSERT INTO event_volunteer_absences(department_id,contact_id,starts_on,ends_on) VALUES($1,$2,'2027-01-01','2027-01-01')",[dept,people[2]]);
    assert.deepEqual(await overlaps(),[]);
    await db.query("UPDATE service_events SET end_time='00:01' WHERE id=$1",[service]);
    assert.deepEqual(await overlaps(),[{positionIndex:0,name:"Audio",contactId:people[2],absent:true,overlap:false}]);
    console.log("PASS overnight volunteer overlaps, adjacent boundaries, open ends, all day, declined and hidden duties");
  } finally { await db.query("ROLLBACK"); await warnings.close(); }
  console.log("PASS event volunteer conflict slots, declined responses, local overrides and manager scope");
  const conflicts = async (filters, manager=true) => {
    const query = new URLSearchParams({from:"2027-01-01",to:"2027-01-01",page:"1",...filters});
    const result = await app.inject({method:"GET",url:"/api/modules/event-absences/role-conflicts?"+query,headers:manager?{manager:"yes"}:{}});
    assert.equal(result.statusCode,manager?200:403,result.body);
    return result.json();
  };
  assert.equal((await conflicts({q:"Staff15"})).length,5);
  assert.equal((await conflicts({calendar:"true",q:"Staff15"})).length,0);
  assert.equal((await conflicts({calendar:"true"})).length,4);
  assert.equal((await conflicts({calendar:"true",category:"audio",q:"staff00"})).length,2);
  await conflicts({calendar:"true"},false);
  await db.query("INSERT INTO event_position_responses VALUES($1,4,$2,'accepted')", [service, people[0]]);
  try {
    const snapshot = "/api/modules/event-absences/role-conflicts?from=2027-01-01&to=2027-01-01&exportDuties=true&role=Monitor&response=accepted";
    assert.equal((await app.inject({method:"GET",url:snapshot})).statusCode,403);
    const duplicate = await db.query("INSERT INTO event_person_absences(department_id,contact_id,starts_on,ends_on,status) VALUES($1,$2,'2027-01-01','2027-01-01','active') RETURNING id", [dept,people[0]]);
    assert.equal((await conflicts({role:"Monitor",response:"accepted"})).length,2);
    const exported = await app.inject({method:"GET",url:snapshot,headers:{manager:"yes"}});
    await db.query("DELETE FROM event_person_absences WHERE id=$1",[duplicate.rows[0].id]);
    assert.equal(exported.statusCode,200,exported.body);
    assert.deepEqual(exported.json().duties.map(row=>[row.role,row.roleNumber,row.responseStatus]),[["Monitor",5,"accepted"]]);
    assert.doesNotMatch(exported.body,/absence|reason|contactId|eventId|periods/i);
    const previewUrl = snapshot+"&previewLinks=true";
    assert.equal((await app.inject({method:"GET",url:previewUrl})).statusCode,403);
    const previewLinks = await app.inject({method:"GET",url:previewUrl,headers:{manager:"yes"}});
    assert.deepEqual(previewLinks.json().duties,[{...exported.json().duties[0],eventId:service,contactId:people[0]}]);
    assert.equal((await app.inject({method:"GET",url:snapshot+"&page=1",headers:{manager:"yes"}})).statusCode,400);
    const accepted = await read({eventId:service,response:"accepted"});
    assert.equal(accepted.total,1);
    assert.deepEqual(accepted.people[0].matchingCategories,["Audio"]);
    assert.deepEqual(accepted.people[0].duties.map(row=>row.role),["Monitor"]);
    assert.equal((await read({category:"Video",response:"accepted"})).total,0);
    assert.equal((await read({role:"Monitor",response:"pending"})).total,0);
    assert.deepEqual((await conflicts({calendar:"true",response:"accepted"})).map(row=>row.role),["Monitor"]);
    assert.equal((await conflicts({calendar:"true",response:"pending"})).length,3);
    assert.deepEqual((await conflicts({role:" monitor ", response:"accepted",category:"audio"})).map(row=>row.role),["Monitor"]);
    assert.equal((await conflicts({role:"Monitor",response:"pending"})).length,0);
    assert.equal((await conflicts({role:"Mon",response:"accepted"})).length,0);
    await read({response:"declined"},400);
    await db.query("UPDATE service_events SET source_system='churchtools' WHERE id=$1",[service]);
    const assigned = await read({eventId:service,response:"assigned"});
    assert.ok(assigned.people.some(person=>person.duties.some(duty=>duty.assigned && !duty.accepted)));
    const matching = await conflicts({eventId:service,calendar:"true",response:"assigned"});
    assert.ok(matching.length && matching.every(row=>row.responseStatus==="assigned"));
    assert.equal((await conflicts({eventId:service,calendar:"true",response:"pending"})).length,0);
    await db.query("UPDATE service_events SET source_system=null WHERE id=$1",[service]);
  } finally {
    await db.query("DELETE FROM event_position_responses WHERE event_id=$1 AND position_index=4",[service]);
  }
  console.log("PASS mixed volunteer response filters for calendar and conflicts");
  assert.deepEqual((await conflicts({calendar:"true",role:"MONITOR",category:"Audio"})).map(row=>row.role), ["Monitor"]);
  assert.deepEqual(await conflicts({calendar:"true",role:"Camera",category:"Audio"}),[]);
  console.log("PASS absence calendar and conflicts match category and exact role on the same assignment");
  const dayKey = scoped.people[0].dayKeys["2027-01-01"];
  assert.match(dayKey, /^[0-9a-f]{64}$/);
  assert.notEqual(dayKey, scoped.people[1].dayKeys["2027-01-01"]);
  await db.query("UPDATE contacts SET last_name='Staff00' WHERE id=$1", [people[2]]);
  try {
    const sameName = await conflicts({calendar:"true",q:"Test Staff00"});
    const exact = await conflicts({calendar:"true",q:"Test Staff00",dayKey});
    assert.ok(sameName.length > exact.length && exact.length > 0);
    assert.ok(exact.every(row => row.contactId === people[0]));
    assert.deepEqual(await conflicts({calendar:"true",dayKey:"0".repeat(64)}),[]);
    await conflicts({calendar:"true",dayKey},false);
  } finally {
    await db.query("UPDATE contacts SET last_name='Staff02' WHERE id=$1", [people[2]]);
  }
  console.log("PASS same-name conflict selection, invalid lookup and manager access");
  const grid = await read({conflicts:"true",eventId:service,role:"Monitor",category:"Audio"});
  assert.deepEqual(grid.conflicts[dayKey],[{role:"Monitor",category:"Audio",start:null,accepted:false}]);
  assert.equal(Object.keys(grid.conflicts).length,1);
  assert.deepEqual((await read({conflicts:"true",page:2})).conflicts,{});
  assert.equal((await read({eventId:service})).conflicts,undefined);
  await read({conflicts:"true"},403,false);
  console.log("PASS optional calendar conflicts use visible page keys and exclude private fields");
  const concurrentService=randomUUID();
  await db.query("INSERT INTO service_events (id,department_id,event_date,positions) VALUES ($1,$2,'2027-01-01',$3)",
    [concurrentService,dept,JSON.stringify([{contactId:people[0],category:"Audio",name:"Monitor"}])]);
  assert.equal((await conflicts({})).length,6);
  assert.equal((await conflicts({eventId:service})).length,5);
  assert.deepEqual((await conflicts({eventId:concurrentService,category:"Audio",calendar:"true"})).map(row=>row.eventId),[concurrentService]);
  assert.deepEqual(await conflicts({eventId:randomUUID()}),[]);
  await conflicts({eventId:service},false);
  await db.query("DELETE FROM service_events WHERE id=$1",[concurrentService]);
  await db.query(`INSERT INTO event_volunteer_absences(department_id,contact_id,starts_on,ends_on)
    VALUES ($1,$2,'2027-01-01','2027-01-03')`, [dept,people[0]]);
  const grouped = await conflicts({calendar:"true",category:"Audio"});
  assert.equal(grouped.length,2);
  const report = await absenceConflictReport(db,dept,"2027-01-01","2027-01-01");
  assert.equal(report.length,4);
  assert.equal(report.filter(row=>row.category==="Audio").length,2);
  assert.equal(report[0].time,"All day");
  assert.equal(report.find(row=>row.category==="Audio").reason,"illness\n-");
  assert.doesNotMatch(JSON.stringify(report),/do not disclose|contactId|absenceId|eventId/);
  assert.equal(new Set(grouped.map(row => row.roleNumber)).size,2);
  for (const row of grouped) {
    assert.deepEqual(row.periods.map(period => period.absenceEndsOn), ["2027-01-01","2027-01-03"]);
    assert.deepEqual(row.periods.map(period => period.reason), ["illness",null]);
    assert.ok(!JSON.stringify(row).includes("do not disclose"));
  }
  assert.equal((await conflicts({category:"Audio"})).length,4);
  await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify(Array(51).fill(positions[0])),service]);
  const page1 = await conflicts({calendar:"true"});
  const page2 = await conflicts({calendar:"true",page:"2"});
  assert.equal(page1.length,50);
  assert.equal(page2.length,1);
  assert.equal(page2[0].roleNumber,51);
  assert.equal(page2[0].periods.length,2);
  assert.equal(page2[0].isAllDay,true);
  assert.equal(page2[0].startTime,null);
  await db.query(`UPDATE service_events SET positions=$1,is_all_day=false,start_time='09:30',end_time='10:45' WHERE id=$2`,
    [JSON.stringify([positions[0]]),service]);
  await db.query(`INSERT INTO service_events (id,department_id,event_date,positions,is_all_day,start_time,end_time,room)
    VALUES(gen_random_uuid(),$1,'2027-01-01',$2,false,'18:00',null,'Studio')`,[dept,JSON.stringify([positions[0]])]);
  const services = await conflicts({calendar:"true"});
  assert.deepEqual(services.map(row=>[row.startTime,row.endTime,row.location,row.room]),[
    ["09:30","10:45","Central","Chapel"],["18:00",null,"Central","Studio"]]);
  assert.equal((await conflicts({q:"stuDio"})).length,2);
  assert.equal((await conflicts({q:"CENTRAL"})).length,4);
  assert.equal((await conflicts({q:"Studio",calendar:"true"})).length,0);
  // Stored day keys predate the current location time zone. UTC instants still govern timed absences.
  await db.query(`UPDATE event_volunteer_absences SET starts_on='2027-01-30',ends_on='2027-01-30'
    WHERE contact_id=$1 AND starts_on='2027-01-31'`, [people[25]]);
  await db.query(`INSERT INTO service_events (id,department_id,event_date,positions,is_all_day,start_time,end_time)
    SELECT gen_random_uuid(),$1,'2027-01-31',$2::jsonb,false,start_at,end_at FROM
      (VALUES ('00:00'::time,'00:30'::time),('00:30','01:00'),('02:00','02:30')) AS services(start_at,end_at)`,
    [dept,JSON.stringify([{contactId:people[25],name:"Audio"}])]);
  const insertOvernightServices = () => db.query(`INSERT INTO service_events (id,department_id,event_date,positions,is_all_day,start_time,end_time)
    SELECT gen_random_uuid(),$1,'2027-01-30',$2::jsonb,false,'23:45',end_at FROM
      (VALUES ('00:30'::time),('00:31'::time)) AS services(end_at) RETURNING id`,
    [dept,JSON.stringify([{contactId:people[25],name:"Audio"}])]);
  const overnightIds = await insertOvernightServices();
  const overnightRows = await conflicts({calendar:"true",from:"2027-01-30",to:"2027-01-30"});
  const ids = overnightIds.rows.map(row=>row.id);
  assert.deepEqual(overnightRows.filter(row=>ids.includes(row.eventId)).map(row=>row.endTime),["00:31"]);
  const overnightQuery = {from:"2027-01-30",to:"2027-01-30",awayOn:"2027-01-30",overlaps:"true",conflicts:"true"};
  const overnightId = overnightRows.find(row=>ids.includes(row.eventId)).eventId;
  assert.equal((await read({...overnightQuery,eventId:ids.find(id=>id!==overnightId)})).total,0);
  const overnightCalendar = await read({...overnightQuery,eventId:overnightId});
  assert.equal(overnightCalendar.overnightDate,"2027-01-31");
  assert.deepEqual(overnightCalendar.daily,{"2027-01-30":1});
  assert.equal(overnightCalendar.people[0].absences[0].startsOn,"2027-01-31");
  const dutyKey = overnightCalendar.people[0].dayKeys["2027-01-30"];
  assert.equal(overnightCalendar.conflicts[dutyKey][0].role,"Audio");
  assert.equal(overnightCalendar.conflicts[dutyKey][0].end,"00:31");
  const weekly = await read({from:"2027-01-29",to:"2027-01-31",eventId:overnightId,conflicts:"true"});
  const overnightPerson = weekly.people.find(person => person.conflictDayKeys?.["2027-01-30"] === dutyKey);
  assert.ok(overnightPerson, "Missing overnight service in multi-day conflict review");
  assert.equal(overnightPerson.dayKeys["2027-01-30"],undefined);
  assert.ok(overnightPerson.dayKeys["2027-01-31"]);
  assert.equal(weekly.conflicts[dutyKey][0].end,"00:31");
  assert.equal(weekly.people.some(person => "priorDays" in person),false);
  const boundary = await read({from:"2027-01-24",to:"2027-01-30",eventId:overnightId,conflicts:"true"});
  assert.equal(boundary.people[0]?.conflictDayKeys?.["2027-01-30"], dutyKey);
  assert.deepEqual(boundary.daily,{});
  assert.equal(boundary.absentTotal,0);
  assert.deepEqual(boundary.people[0].absences,[]);
  assert.equal(boundary.conflicts[dutyKey][0].end,"00:31");
  for (const variant of [{conflicts:"false"},{role:"Video"},{awayOn:"2027-01-30"},{eventId:ids.find(id=>id!==overnightId)}]) {
    const filtered = await read({from:"2027-01-24",to:"2027-01-30",eventId:overnightId,conflicts:"true",...variant});
    assert.equal(filtered.people.length,0);
  }
  const overnightTarget = await conflicts({calendar:"true",from:"2027-01-30",to:"2027-01-30",dayKey:dutyKey,role:"Audio",page:"1"});
  assert.deepEqual(overnightTarget.map(row => [row.eventId,row.roleNumber,row.endTime]),[[overnightId,1,"00:31"]]);
  await db.query("DELETE FROM service_events WHERE id=ANY($1::uuid[])",[ids]);
  const localConflicts = await conflicts({calendar:"true",from:"2027-01-31",to:"2027-01-31"});
  assert.deepEqual(localConflicts.map(row=>row.startTime),["00:30"]);
  const eventDay={from:"2027-01-31",to:"2027-01-31",overlaps:"true"};
  await read(eventDay,400);
  await read({...eventDay,eventId:service},404);
  const {rows:adjacent}=await db.query("SELECT id FROM service_events WHERE event_date='2027-01-31' ORDER BY start_time");
  for (const [i,{id}] of adjacent.entries()) {
    assert.equal((await read({...eventDay,eventId:id})).total,i===1?1:0);
    assert.equal((await read({...eventDay,eventId:id,overlaps:"false"})).total,1);
  }
  await db.query(`CREATE TEMP TABLE saved_report_definitions(id uuid,department_id uuid,owner_user_id uuid,
    report_key text,name text,filters jsonb,share_scope text,updated_at timestamptz DEFAULT now())`);
  const reports = Fastify();
  try {
    registerPersonServiceWorkload(reports,{pool:db},async request=>{
      request.activeDepartmentPermissions=request.headers.manager?["events_manage"]:[];
      return dept;
    });
    registerReports(reports, {
      pool: { query(sql, args) {
        // Module discovery normally checks public tables. This test uses temporary tables.
        if (sql.includes("to_regclass('public.church_calendar_appointments')") && sql.includes("AS generations"))
          return db.query(sql.replaceAll("public.church_calendar_", "pg_temp.church_calendar_"),args);
        if (sql.includes("to_regclass('public.worship_song_arrangements') IS NOT NULL AS present")) return {rows:[{present:true}]};
        if (sql.includes("AS \"absenceConflicts\"")) return {rows:[{absenceConflicts:true,eventRegistrations:true,eventServicePlan:true,worship:true}]};
        return db.query(sql,args);
      } },
      activation:{isEnabled:()=>false}, isDatabaseReady:()=>true, validateMutation:()=>true,
      resolveDepartmentId(request) {
        request.authenticatedUser={id:reportMember};
        request.activeDepartmentModulePermissions={reports:[request.headers.manage ? "manage" : "view"]};
        request.activeDepartmentPermissions=request.headers.manager ? ["events_manage",...(request.headers.people?["people_view_private"]:[])] : [];
        return dept;
      },
    });
    const url="/api/modules/reports/run?reportKey=event-absence-conflicts&from=2027-01-31&to=2027-01-31";
    assert.equal((await reports.inject({url})).statusCode,403);
    const response=await reports.inject({url,headers:{manager:"yes"}});
    assert.equal(response.statusCode,200,response.body);
    assert.match(response.headers["cache-control"],/no-store/);
    assert.equal(response.json().rows.length,1);
    assert.deepEqual(response.json().eventLinks,[localConflicts[0].eventId]);
    assert.ok(!response.json().rows[0].eventRef);
    assert.equal(response.json().rows[0].roleNumber,localConflicts[0].roleNumber);
    assert.doesNotMatch(response.body,/do not disclose|contactId|absenceId|eventId/);
    const dayUrl=url.replaceAll("2027-01-31","2027-01-01");
    async function runFiltered(filter,expected=200) {
      const result=await reports.inject({url:dayUrl+filter,headers:{manager:"yes"}});
      assert.equal(result.statusCode,expected,result.body);
      return result.json().rows;
    }
    assert.equal((await runFiltered("&dutyCategory=%20aUdIo%20&dutyPerson=staFF00")).length,2);
    assert.equal((await runFiltered("&dutyCategory=Aud")).length,0);
    assert.equal((await runFiltered("&dutyPerson=Staff15")).length,0);
    assert.equal((await runFiltered("&dutyPerson=%25")).length,0);
    await runFiltered("&dutyCategory="+"x".repeat(81),400);
    await runFiltered("&dutyPerson=foo%0Abar",400);
    await runFiltered("&dutyRole=foo%0Abar",400);
    await runFiltered("&dutyRole="+"x".repeat(161),400);
    const matchingRoles = await runFiltered("&dutyRole=%20rOlE%20&dutyCategory=Audio");
    assert.deepEqual(matchingRoles.map(row=>row.role), ["Role","Role"]);
    assert.equal((await runFiltered("&dutyRole=Rol")).length,0);
    const rosterId=randomUUID();
    await db.query(`INSERT INTO service_events (id,department_id,event_date,positions) VALUES ($1,$2,'2027-03-01',$3)`,
      [rosterId,dept,JSON.stringify([
        {name:"Pastor",sourceAssigneeName:"Alex Guest",sourceResponseStatus:"accepted"},
        {name:"Audio",category:"Tech",guestAssigneeName:"Taylor"},
        {name:"Video",category:"Tech"},
        {name:"Band",contactId:people[0],sourceResponseStatus:"pending"},
        {name:"Host",contactId:people[1],churchToolsStaffingConcealed:true},
        {name:"Keys",churchToolsUnresolvedAssignee:true},
        {name:"Speaker",sourcePastorName:"Legacy pastor"},
        {name:"Lights",contactId:"invalid"},
      ])]);
    await db.query("INSERT INTO event_position_responses VALUES($1,3,$2,'accepted')",[rosterId,people[1]]);
    await db.query(`ALTER TABLE service_events ADD PRIMARY KEY(id), ADD registration_enabled boolean DEFAULT false,
      ADD registration_capacity integer;
      CREATE TEMP TABLE event_registrations(id uuid,event_id uuid,first_name text,last_name text,email text,
        status text,registered_at timestamptz,checked_in_at timestamptz)`);
    await db.query("UPDATE service_events SET registration_enabled=true WHERE id=$1",[rosterId]);
    await db.query("INSERT INTO event_registrations VALUES(gen_random_uuid(),$1,'Test','Guest',null,'registered',now(),null)",[rosterId]);
    for(const key of ["event-registration-summary","event-registration-details"]) {
      const path="/api/modules/reports/run?reportKey="+key;
      if(key.endsWith("details")) assert.equal((await reports.inject({url:path,headers:{manager:"yes"}})).statusCode,403);
      const linked=await reports.inject({url:path,headers:{manager:"yes",people:"yes"}});
      assert.equal(linked.statusCode,200,linked.body);
      assert.deepEqual(linked.json().eventLinks,[rosterId]);
      assert.ok(!linked.json().rows[0].eventRef);
    }
    const staffing=async(filter="")=>{
      const res=await reports.inject({url:"/api/modules/reports/run?reportKey=event-staffing&from=2027-03-01&to=2027-03-01"+filter,headers:{manager:"yes"}});
      assert.equal(res.statusCode,200,res.body);
      assert.match(res.headers["cache-control"],/no-store/);
      const {rows,eventLinks} = res.json();
      if (rows.length) assert.equal(eventLinks.length,rows.length);
      assert.ok(!rows.some(row=>row.eventRef));
      if (filter==="&dutyState=unresolved") assert.deepEqual(eventLinks,[rosterId]);
      return rows;
    };
    assert.deepEqual((await staffing()).map(row=>[row.person,row.response]),[
      ["Alex Guest","confirmed"],["Taylor","assigned"],["","unfilled"],["Test Staff00","requested"],
      ["Name hidden in ChurchTools","assigned"],["Assigned in ChurchTools (name unavailable)","assigned"],
      ["Legacy pastor","assigned"],["Assigned person unavailable","requested"],
    ]);
    assert.equal((await staffing("&dutyPerson=Staff01")).length,0);
    assert.deepEqual((await staffing("&dutyCategory=tech&dutyPerson=TaY")).map(row=>row.roleNumber),[2]);
    assert.equal((await staffing("&dutyPerson=Guest")).length,1);
    assert.deepEqual((await staffing("&dutyRole=%20AuDiO%20&dutyCategory=Tech")).map(row=>row.roleNumber),[2]);
    assert.equal((await staffing("&dutyRole=Aud")).length,0);
    const roleBook = await reports.inject({url:"/api/modules/reports/run?reportKey=event-staffing&from=2027-03-01&to=2027-03-01&format=xlsx&dutyRole=Audio",headers:{manager:"yes"}});
    assert.equal(roleBook.statusCode,200);
    assert.match(worksheet(roleBook.rawPayload),/Taylor/);
    assert.doesNotMatch(worksheet(roleBook.rawPayload),/Video|Pastor|Keys/);
    await db.query(`INSERT INTO service_events(id,department_id,event_date,cancelled_at,positions)
      VALUES(gen_random_uuid(),$1,'2027-03-01',now(),$2),(gen_random_uuid(),$1,'2027-03-01',NULL,$3)`,
      [dept,JSON.stringify([{name:"Cancelled role"}]),JSON.stringify([{name:"Camera",sourceAssigneeName:"Sam",sourceResponseStatus:"declined"}])]);
    for (const [state,count] of Object.entries({cover:2,unfilled:1,requested:2,confirmed:1,declined:1,assigned:4,unresolved:1,cancelled:1})) {
      const matches=await staffing("&dutyState="+state);
      assert.equal(matches.length,count,state);
      assert.ok(matches.every(row=>row.cancelled===(state==="cancelled")));
    }
    assert.deepEqual((await staffing("&dutyState=cover&dutyCategory=Tech")).map(row=>row.role),["Video"]);
    assert.deepEqual((await staffing("&dutyState=assigned")).map(row=>row.role),["Audio","Host","Keys","Speaker"]);
    assert.deepEqual((await staffing("&dutyState=unresolved")).map(row=>row.role),["Keys"]);
    await db.query("BEGIN");
    try {
      await db.query("UPDATE service_events SET positions=$2 WHERE id=$1",[rosterId,JSON.stringify([
        {name:"Audio",contactId:people[0],churchToolsManaged:true},
        {name:"Video",contactId:people[0]},
        {name:"Host",contactId:people[1],assigneeName:" Name hidden in ChurchTools "},
        {name:"Keys",contactId:people[1],sourceAssigneeName:"Assigned in ChurchTools (name unavailable)"}
      ])]);
      assert.deepEqual((await staffing("&dutyState=requested")).map(row=>row.role),["Video"]);
      assert.deepEqual((await staffing("&dutyState=assigned")).map(row=>row.role),["Audio","Host","Keys"]);
      assert.equal((await staffing("&dutyPerson=Staff01")).length,0);
      await db.query("UPDATE service_events SET source_system='churchtools' WHERE id=$1",[rosterId]);
      assert.equal((await staffing("&dutyState=requested")).length,0);
      const workbook = await reports.inject({url:"/api/modules/reports/run?reportKey=event-staffing&from=2027-03-01&to=2027-03-01&dutyState=assigned&format=xlsx",headers:{manager:"yes"}});
      assert.equal(workbook.statusCode,200);
      const exported = worksheet(workbook.rawPayload);
      assert.match(exported,/Name hidden in ChurchTools/);
      assert.match(exported,/Assigned in ChurchTools \(name unavailable\)/);
      assert.match(exported,/Staff00/);
      assert.doesNotMatch(exported,/Staff01|requested|confirmed/);
    } finally { await db.query("ROLLBACK"); }
    await runFiltered("&dutyState=cover",400);
    const allConflicts = await runFiltered("");
    assert.ok(allConflicts.length);
    for (const state of ["requested", "confirmed", "assigned"]) {
      assert.deepEqual(await runFiltered("&dutyState="+state), allConflicts.filter(row=>row.response===state));
    }
    console.log("PASS staffing report imported names, guests, open slots, hidden assignments and stale replies");
    const save = await reports.inject({method:"POST",url:"/api/modules/reports/saved",headers:{manager:"yes",manage:"yes"},
      payload:{reportKey:"event-absence-conflicts",name:"Audio team",filters:{from:"2027-01-01",to:"2027-01-01",dutyCategory:" Audio ",dutyRole:" Role ",dutyPerson:" Staff00 "}}});
    assert.ok(save.statusCode<300,save.body);
    const saved=(await db.query("SELECT filters FROM saved_report_definitions")).rows[0];
    assert.deepEqual(saved.filters,{from:"2027-01-01",to:"2027-01-01",dutyCategory:"Audio",dutyRole:"Role",dutyPerson:"Staff00"});
    const workbook=await reports.inject({url:url+"&format=xlsx&dutyPerson=Staff25",headers:{manager:"yes"}});
    assert.equal(workbook.statusCode,200);
    assert.match(workbook.headers["cache-control"],/no-store/);
    function worksheet(zip) {
      let sheet="";
      for (let offset=0;zip.readUInt32LE(offset)===0x04034b50;) {
        const length=zip.readUInt16LE(offset+26);
        const start=offset+30+length+zip.readUInt16LE(offset+28);
        const end=start+zip.readUInt32LE(offset+18);
        if (zip.toString("utf8",offset+30,offset+30+length)==="xl/worksheets/sheet1.xml") {
          sheet=inflateRawSync(zip.subarray(start,end)).toString();
        }
        offset=end;
      }
      return sheet;
    }
    await db.query("BEGIN");
    const contactId = randomUUID();
    await db.query("INSERT INTO contacts VALUES($1,$2,'Casey','Test',null)",[contactId,dept]);
    await db.query("UPDATE service_events SET event_date=(now() AT TIME ZONE 'Europe/Zurich')::date,positions=$1 WHERE id=$2",[JSON.stringify([
      {contactId,name:"Pastor",sourceResponseStatus:"accepted"},
      {contactId,name:"Audio",sourceResponseStatus:"pending"},
      {contactId,name:"Video",sourceResponseStatus:"accepted"},
      {contactId,name:"Band",churchToolsStaffingConcealed:true},
      {contactId,name:"Host",sourceAssigneeName:"Name hidden in ChurchTools"},
      {contactId,name:"Keys",churchToolsUnresolvedAssignee:true},
      {contactId,name:"Moderation",churchToolsManaged:true},
      {contactId,name:"Lights"}
    ]),rosterId]);
    await db.query("INSERT INTO event_position_responses VALUES($1,2,$2,'declined')",[rosterId,contactId]);
    const workloadUrl="/api/people-records/"+contactId+"/service-workload";
    assert.equal((await reports.inject({url:workloadUrl})).statusCode,403);
    const workload=await reports.inject({url:workloadUrl,headers:{manager:"yes"}});
    assert.equal(workload.statusCode,200,workload.body);
    const summary=workload.json();
    assert.deepEqual(summary.assignments.map(a=>[a.role,a.status]),[["Pastor","confirmed"],["Audio","requested"],["Video","declined"],["Moderation","assigned"],["Lights","requested"]]);
    assert.deepEqual(summary.months.find(m=>m.month===summary.selectedMonth),{month:summary.selectedMonth,confirmed:1,requested:2,assigned:1,declined:1});
    await db.query("ROLLBACK");
    console.log("PASS profile workload permissions, imported responses, overrides and hidden roles");

    await checkServicePlanReport(db,reports,dept,rosterId,worksheet,people,reportMember);
    const staffingBook=await reports.inject({url:"/api/modules/reports/run?reportKey=event-staffing&from=2027-03-01&to=2027-03-01&format=xlsx",headers:{manager:"yes"}});
    assert.equal(staffingBook.statusCode,200);
    const staffingSheet=worksheet(staffingBook.rawPayload);
    assert.ok(!staffingSheet.includes(rosterId));
    assert.match(staffingSheet,/Alex Guest/);
    assert.match(staffingSheet,/Taylor/);
    assert.match(staffingSheet,/Name hidden in ChurchTools/);
    assert.match(staffingSheet,/unfilled/);
    assert.doesNotMatch(staffingSheet,/Staff01|contactId|invalid/);
    const reportServices = await insertOvernightServices();
    for (const key of ["event-staffing", "event-absence-conflicts"]) {
      const overnightUrl = url.replace("event-absence-conflicts",key).replaceAll("2027-01-31","2027-01-30")+"&dutyRole=Audio";
      const readReport = async suffix => {
        const res = await reports.inject({url:overnightUrl+suffix,headers:{manager:"yes"}});
        assert.equal(res.statusCode,200);
        return res;
      };
      const overnightTimes = (await readReport("")).json().rows.map(row=>row.time);
      assert.ok(overnightTimes.includes("23:45 - 00:31 (+1 day)"));
      assert.equal(overnightTimes.includes("23:45 - 00:30 (+1 day)"),key==="event-staffing");
      assert.ok(worksheet((await readReport("&format=xlsx")).rawPayload).includes("23:45 - 00:31 (+1 day)"));
    }
    await db.query("DELETE FROM service_events WHERE id=ANY($1::uuid[])",[reportServices.rows.map(row=>row.id)]);
    const sheet=worksheet(workbook.rawPayload);
    assert.match(sheet,/Test Staff25/);
    assert.match(sheet,/00:30 - 01:00/);
    assert.match(sheet,/2027-01-30T23:30:00.000Z/);
    assert.doesNotMatch(sheet,/do not disclose|contactId|absenceId|eventId|Test Staff00/);
    console.log("PASS restricted report access, no-store JSON and Excel worksheet content");
  } finally {await reports.close();}
  const timedReport = await absenceConflictReport(db,dept,"2027-01-31","2027-01-31");
  assert.equal(timedReport.length,1);
  assert.equal(timedReport[0].time,"00:30 - 01:00");
  assert.equal(timedReport[0].times,"2027-01-30T23:30:00.000Z - 2027-01-31T01:00:00.000Z");
  assert.equal(localConflicts[0].absenceStartsOn,"2027-01-31");
  assert.equal(localConflicts[0].periods[0].absenceEndsOn,"2027-01-31");
  assert.equal((await read({awayOn:"2027-01-31"})).people.length,1);

  const duties = await db.query("SELECT id FROM service_events WHERE event_date='2027-01-31' ORDER BY start_time");
  for (const [i, duty] of duties.rows.entries()) {
    const candidate = await staffingAssignmentAvailability(db,dept,duty.id,people[25]);
    assert.equal(candidate.absent,i===1);
    assert.equal(await staffingLineupHasUnavailableCandidates(db,dept,duty.id,[people[25]]),i===1);
  }
  const target = duties.rows[0].id, overlapping = duties.rows[1].id;
  await db.query("UPDATE service_events SET start_time='00:15' WHERE id=$1",[overlapping]);
  const checkOverlap = async (visible) => {
    assert.equal((await staffingAssignmentAvailability(db,dept,target,people[25])).overlap,visible);
    assert.equal(await staffingLineupHasUnavailableCandidates(db,dept,target,[people[25]]),visible);
    assert.equal((await absenceConflictReport(db,dept,"2027-01-31","2027-01-31")).length,visible?1:0);
    assert.equal((await conflicts({calendar:"true",from:"2027-01-31",to:"2027-01-31"})).length,visible?1:0);
  };
  await checkOverlap(true);
  for (const flags of [{churchToolsStaffingConcealed:true},{churchToolsUnresolvedAssignee:true},
    {sourcePastorName:"Name hidden in ChurchTools"},{sourceAssigneeName:"Assigned in ChurchTools (name unavailable)"}]) {
    await db.query("UPDATE service_events SET positions=$1 WHERE id=$2",[JSON.stringify([{name:"Audio",contactId:people[25],...flags}]),overlapping]);
    await checkOverlap(false);
  }
  console.log("PASS concealed and unresolved staffing excluded from overlap checks, calendar conflicts and reports");
  console.log("PASS staffing suggestions, single assignments and lineup timing at local day boundaries");
  await checkStaffingRanking(db,dept,target,overlapping);
  console.log("PASS team absence calendar access, privacy, location boundaries, paging, timed absences and category filters");
} finally {
  await app.close();
  await db.end();
}
