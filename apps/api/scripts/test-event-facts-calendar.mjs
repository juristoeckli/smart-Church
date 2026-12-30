// Run with node --import tsx against a disposable PostgreSQL database.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import pg from "pg";
import { registerServiceEventFactsRoutes } from "../src/service-event-facts.ts";
import { setServerModuleEnabled } from "../src/modules/module-sdk.ts";

assert.ok(process.env.ABSENCE_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL });
const app = Fastify();
const department = randomUUID(), actor = randomUUID(), calendar = randomUUID();
const ids = Array.from({ length: 4 }, () => randomUUID());
await db.connect();
try {
  await db.query(`BEGIN;
    CREATE TEMP TABLE departments(id uuid,time_zone text,enabled_modules text[]);
    CREATE TEMP TABLE church_calendar_event_generations(appointment_id uuid,department_id uuid,occurrence_start timestamp,service_event_id uuid);
    CREATE TEMP TABLE church_calendar_calendars(id uuid,department_id uuid,name text,scope text,owner_user_id uuid,group_id uuid,archived_at timestamp);
    CREATE TEMP TABLE church_calendar_appointments(id uuid,calendar_id uuid,department_id uuid,title text,starts_at timestamp,all_day boolean,
      linked_event_id uuid,tags text[],recurrence jsonb,signup_group_id uuid,internal_only boolean,archived_at timestamp,time_zone text);
    CREATE TEMP TABLE church_calendar_appointment_exceptions(appointment_id uuid,original_start timestamp,overrides jsonb,cancelled boolean);
    CREATE TEMP TABLE church_calendar_extra_dates(appointment_id uuid,starts_at timestamp);
    CREATE TEMP TABLE church_groups(id uuid,department_id uuid,status text,source_system text,name text,public_signup_enabled boolean,public_signup_token text);
    CREATE TEMP TABLE department_memberships(user_id uuid,contact_id uuid,department_id uuid);
    CREATE TEMP TABLE group_members(group_id uuid,contact_id uuid,status text);
    CREATE SCHEMA calendar_link_fixture;
    SET LOCAL search_path TO pg_temp,calendar_link_fixture;
    CREATE FUNCTION calendar_link_fixture.smart_church_group_visible(uuid,uuid,uuid) RETURNS boolean LANGUAGE sql AS 'SELECT false';

    CREATE TEMP TABLE service_events(id uuid, department_id uuid, event_date date, recorded_facts jsonb, cancelled_at timestamptz);
    CREATE TEMP TABLE service_event_fact_definitions(id uuid, department_id uuid, kind text, label text, unit text,
      options jsonb, archived_at timestamp, sort_order integer);`);
  for (const [i, date] of ["2024-02-29", "2023-02-01", "2024-02-10", "2024-02-11"].entries()) {
    await db.query("INSERT INTO service_events VALUES ($1,$2,$3,$4,$5)", [
      ids[i], department, date, { visitors: i + 1 }, i === 3 ? new Date() : null,
    ]);
  }
  await db.query("ALTER TABLE service_events ADD title text DEFAULT 'Service', ADD attendance_recorded_at timestamptz, ADD attendance_adults int DEFAULT 0, ADD attendance_children int DEFAULT 0");
  const privateId = randomUUID(), own = randomUUID(), recurring = randomUUID();
  await db.query("INSERT INTO departments VALUES ($1,'UTC',ARRAY['church-calendar'])", [department]);
  await db.query(`INSERT INTO church_calendar_calendars VALUES
    ($1,$2,'Shared','community',null),($3,$2,'Private','personal',$4),($5,$2,'Mine','personal',$6)`,
    [calendar, department, privateId, randomUUID(), own, actor]);
  for (const [cal, index, date] of [[calendar,0,"2024-02-29"], [calendar,0,"2024-02-29"],
      [calendar,1,"2023-02-01"], [calendar,3,"2024-02-11"], [privateId,2,"2024-02-10"], [own,2,"2024-02-10"]]) {
    await db.query(`INSERT INTO church_calendar_appointments
      (id,calendar_id,department_id,starts_at,linked_event_id) VALUES (gen_random_uuid(),$1,$2,$3,$4)`,
      [cal,department,date,ids[index]]);
  }
  await db.query(`INSERT INTO church_calendar_appointments
    (id,calendar_id,department_id,starts_at,recurrence) VALUES ($1,$2,$3,'2024-02-03 09:00',$4)`,
    [recurring,calendar,department,{ frequency: "weekly", count: 3 }]);
  await db.query(`INSERT INTO church_calendar_appointment_exceptions VALUES
    ($1,'2024-02-10 09:00',$2,true)`,[recurring,{ linkedEventId: ids[2] }]);
  app.addHook("onRequest", async request => { request.authenticatedUser = { id: actor }; });
  registerServiceEventFactsRoutes(app, { pool: db, available: () => true, resolveScope: async () => department, validateMutation: () => true });
  async function counts(filter, expected = 200) {
    const response = await app.inject("/api/events/recorded-facts-summary?period=2024-02" + (filter ? "&calendarIds=" + filter : ""));
    assert.equal(response.statusCode, expected, response.body);
    return response.json().periods?.map(row => row.visitors);
  }
  async function checkExport(filter, expected) {
    const response = await app.inject("/api/events/recorded-facts-export?from=2023-02-01&to=2024-02-29&calendarIds=" + filter);
    assert.equal(response.statusCode, 200, response.body);
    assert.match(response.headers["content-type"], /text\/csv/);
    const rows = response.body.trim().split(/\r?\n/).slice(1);
    assert.deepEqual(rows.map(row => ids.findIndex(id => row.includes(id))), expected);
  }
  setServerModuleEnabled("church-calendar", false);
  assert.deepEqual(await counts(), ["4", "2"]);
  await counts(calendar, 404);
  await counts("invalid", 400);
  await counts(Array(21).fill(calendar).join(","), 400);
  setServerModuleEnabled("church-calendar", true);
  assert.deepEqual(await counts(randomUUID()), [null, null]);
  assert.deepEqual(await counts(calendar + "," + randomUUID()), ["1", "2"]);
  assert.deepEqual(await counts(privateId), [null, null]);
  assert.deepEqual(await counts(own), ["3", null]);
  assert.deepEqual(await counts(calendar + "," + privateId), ["1", "2"]);
  assert.deepEqual(await counts(calendar + "," + own), ["4", "2"]);
  const reviewUrl = "/api/events/recorded-facts-review?eventIds=";
  const markedUrl = "/api/events/recorded-facts-export?from=2023-02-01&to=2024-02-29&eventIds=";
  for (const invalid of ["", "invalid", Array(101).fill(ids[0]).join(",")]) {
    assert.equal((await app.inject(markedUrl + invalid)).statusCode, 400);
    assert.equal((await app.inject(reviewUrl + invalid)).statusCode, 400);
  }
  await db.query("UPDATE service_events SET recorded_facts=$1 WHERE id=$2", [
    { visitors: 3, firstTimeVisitors: 1, collection: { amount: "123.45", currency: "CHF" } }, ids[2],
  ]);
  const marked = await app.inject(markedUrl + [ids[2], ids[2], ids[3], randomUUID()].join(","));
  assert.equal(marked.headers["x-event-selection"], "marked");
  assert.equal(marked.body.trim().split(/\r?\n/).length, 2);
  assert.ok(marked.body.includes(ids[2]));
  assert.match(marked.body, /123\.45.*CHF/);
  const outside = randomUUID(), empty = randomUUID(), custom = randomUUID();
  await db.query(`INSERT INTO service_events(id,department_id,event_date,recorded_facts,title) VALUES
    ($1,$2,'2024-02-14','{"visitors":99}','Other location'),($3,$4,'2024-02-12',NULL,'Missing facts')`,
    [outside, randomUUID(), empty, department]);
  await db.query("INSERT INTO service_event_fact_definitions(id,department_id,kind,label,unit) VALUES ($1,$2,'number','Meals','plates')", [custom, department]);
  await db.query("UPDATE service_events SET recorded_facts=recorded_facts || $1::jsonb WHERE id=$2",
    [{ custom: { [custom]: "87" } }, ids[2]]);
  const boundary = [ids[2], outside, empty, ids[3], ...Array.from({length: 96}, () => randomUUID())];
  const attendanceUrl = markedUrl + encodeURIComponent(boundary.join(",")) + "&includeEmpty=true&includeAttendance=true";
  for (const adults of [23, 0]) {
    await db.query("UPDATE service_events SET attendance_recorded_at=now(), attendance_adults=$1, attendance_children=$2 WHERE id=$3", [adults, adults ? 7 : 0, ids[2]]);
    const review = await app.inject(reviewUrl + [ids[2], outside, empty, ids[2], randomUUID()].join(","));
    assert.equal(review.statusCode, 200);
    assert.equal(review.headers["cache-control"], "no-store");
    assert.deepEqual(review.json().events.sort((a,b) => a.id.localeCompare(b.id)), [
      { id: ids[2], visitors: 3, attendance: adults ? adults + 7 : 0, adults, children: adults ? 7 : 0 },
      { id: empty, visitors: null, attendance: null, adults: null, children: null },
    ].sort((a,b) => a.id.localeCompare(b.id)));
    const result = await app.inject(attendanceUrl);
    assert.equal(result.statusCode, 200, result.body);
    const [header, ...lines] = result.body.trim().split(/\r?\n/);
    assert.ok(header.endsWith('"Attendance adults","Attendance children","Attendance total"'));
    assert.equal(lines.length, 2);
    assert.ok(lines.find(row => row.includes(empty)).endsWith(',"","",""'));
    assert.ok(lines.find(row => row.includes(ids[2])).endsWith(adults ? ',"23","7","30"' : ',"0","0","0"'));
  }
  await db.query("UPDATE service_events SET attendance_recorded_at=now(), attendance_adults=9, attendance_children=4 WHERE id=ANY($1)", [[empty, outside, ids[3]]]);
  async function attendance(filter = "") {
    const res = await app.inject("/api/events/recorded-facts-summary?period=2024-02" + (filter ? "&calendarIds=" + filter : ""));
    assert.equal(res.statusCode, 200, res.body);
    return res.json().periods.map(row => row.attendance);
  }
  const missing = { events: 1, recorded: 0, adults: null, children: null, total: null };
  assert.deepEqual(await attendance(), [{ events: 3, recorded: 2, adults: "9", children: "4", total: "13" }, missing]);
  assert.deepEqual(await attendance(calendar), [missing, missing]);
  assert.deepEqual((await attendance(own))[0], { events: 1, recorded: 1, adults: "0", children: "0", total: "0" });
  assert.deepEqual((await attendance(privateId))[0], { ...missing, events: 0 });
  for (const includeEmpty of [true, false]) {
    const result = await app.inject(markedUrl + encodeURIComponent(boundary.join(",")) + "&includeEmpty=" + includeEmpty);
    assert.equal(result.statusCode, 200, result.body);
    assert.equal(result.body.trim().split(/\r?\n/).length, includeEmpty ? 3 : 2);
    assert.equal(result.body.includes(empty), includeEmpty);
    assert.ok(!result.body.includes(outside) && !result.body.includes(ids[3]));
    assert.ok(!result.body.includes("Attendance total"));
    assert.match(result.body, /Meals \(plates\)/);
    assert.match(result.body, /CHF.*87/);
  }
  await checkExport(calendar + "&eventIds=" + [ids[2], ids[0]].join(","), [0]);
  await checkExport(privateId, []);
  await checkExport(calendar + "," + privateId, [1, 0]);
  await checkExport(calendar + "," + own, [1, 2, 0]);
  await db.query("UPDATE church_calendar_appointment_exceptions SET cancelled=false");
  await checkExport(calendar, [1, 2, 0]);
  assert.deepEqual(await counts(calendar), ["4", "2"]);
  await db.query("UPDATE church_calendar_appointments SET recurrence=$1 WHERE id=$2", [{ frequency: "weekly", count: 1 }, recurring]);
  assert.deepEqual(await counts(calendar), ["1", "2"]);
  await db.query("UPDATE church_calendar_calendars SET archived_at=now() WHERE id=$1", [calendar]);
  assert.deepEqual(await counts(calendar), [null, null]);
  await checkExport(calendar, []);
  await db.query("ALTER TABLE service_events ADD source_system text, ADD updated_at timestamptz");
  const saveCount = (id, expected, adults = 20) => app.inject({ method:"PUT", url:"/api/events/" + id + "/attendance",
    payload:{ adults, children:0, expected } });
  await db.query("UPDATE service_events SET attendance_recorded_at=NULL WHERE id=$1", [empty]);
  assert.equal((await saveCount(empty,null,0)).statusCode,200);
  const stale = await saveCount(empty,null);
  assert.equal(stale.statusCode,409);
  assert.deepEqual(stale.json().current,{ adults:0, children:0 });
  assert.equal((await saveCount(empty,stale.json().current)).json().attendanceAdults,20);
  assert.equal((await saveCount(empty,{ adults:20,children:1 })).statusCode,409);
  assert.equal((await saveCount(empty,{ adults:20 })).statusCode,400);
  assert.equal((await saveCount(outside,undefined)).statusCode,404);
  await db.query("UPDATE service_events SET source_system='churchtools' WHERE id=$1",[empty]);
  assert.equal((await saveCount(empty,undefined)).statusCode,404);
  await db.query("UPDATE service_events SET source_system=NULL,cancelled_at=now() WHERE id=$1",[empty]);
  assert.equal((await saveCount(empty,undefined)).statusCode,404);
  const edits = Fastify();
  const writer = new pg.Client({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL });
  await writer.connect();
  try {
    await writer.query(`CREATE TEMP TABLE service_events(id uuid, department_id uuid, recorded_facts jsonb,
      cancelled_at timestamptz, source_system text, fact_definition_ids uuid[], built_in_fact_keys text[])`);
    await writer.query("INSERT INTO service_events(id,department_id) VALUES ($1,$2)", [ids[0],department]);
    const pool = { query: writer.query.bind(writer), connect: async () => ({query:writer.query.bind(writer),release() {}}) };
    registerServiceEventFactsRoutes(edits, {pool, available:()=>true, resolveScope:async()=>department,
      validateMutation:()=>true,lockDepartmentForWrite:async()=>true});
    const url = "/api/events/"+ids[0]+"/recorded-facts";
    const read = async () => (await edits.inject(url)).json();
    async function put(payload, status) {
      const res = await edits.inject({method:"PUT",url,payload});
      assert.equal(res.statusCode,status,res.body);
      return res.json();
    }
    const original = await read();
    assert.match(original.revision,/^[a-f0-9]{64}$/);
    const saved = await put({expectedRevision:original.revision,visitors:40,collection:{currency:"CHF",amount:"99.50"}},200);
    assert.notEqual(saved.revision,original.revision);
    assert.deepEqual(await read(),saved);
    const stale = await put({expectedRevision:original.revision,visitors:42},409);
    assert.equal(stale.code,"facts_changed");
    assert.deepEqual(stale.current,saved);
    assert.deepEqual(await read(),saved);
    const next = await put({...saved.facts,visitors:42,expectedRevision:saved.revision},200);
    assert.equal(next.facts.collection.amount,"99.50");
    await writer.query("UPDATE service_events SET built_in_fact_keys=ARRAY['visitors']");
    await put({expectedRevision:next.revision,visitors:45},409);
    assert.equal((await read()).facts.visitors,42);
  } finally { await edits.close(); await writer.end(); }
  console.log("PASS CSV, calendar ownership, recurrence, cancellation, duplicate links, leap day and invalid filters");
} finally {
  await app.close();
  await db.query('ROLLBACK');
  await db.end();
}
