// STAFFING_TEST_DATABASE_URL=... node --import tsx scripts/test-churchtools-staffing-refresh-route.mjs
// Use a disposable PostgreSQL database. All fixture tables are session-local.
import assert from "node:assert/strict";
import { createCipheriv, randomBytes, randomUUID, scryptSync } from "node:crypto";
import Fastify from "fastify";
import pg from "pg";
import { registerModuleRoutes } from "../src/modules/churchtools-sync/routes.ts";
import { concealedChurchToolsAssigneeLabel } from "../src/modules/churchtools-sync/event-assignee.ts";

assert.ok(process.env.STAFFING_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.STAFFING_TEST_DATABASE_URL });
const app = Fastify();
const [dept, event, person] = [randomUUID(), randomUUID(), randomUUID()];
const instance = "https://staffing.example.test";
const originalFetch = globalThis.fetch;
const originalKey = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
const key = process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = randomBytes(32).toString("hex");
const iv = randomBytes(12);
const cipher = createCipheriv("aes-256-gcm", scryptSync(key, "smart-church/churchtools-sync/v1", 32), iv);
const data = Buffer.concat([cipher.update("test-token"), cipher.final()]);
const token = ["v1", iv, cipher.getAuthTag(), data].map(value => value.toString("base64url")).join(".");
const local = { name: "Local", guestAssigneeName: "Local guest" };
const assignment = { id: 41, serviceId: 1, isValid: true };
const eventServices = [assignment];
const services = [{ id: 1, name: "Pastor", serviceGroupId: 1 }];
let calls = 0;
await db.connect();
try {
  await db.query(`
    SET search_path TO pg_temp;
    CREATE TEMP TABLE service_events(id uuid, department_id uuid, source_system text, source_id text, positions jsonb, cancelled_at timestamptz, updated_at timestamptz, event_date date DEFAULT CURRENT_DATE+2);
    CREATE TEMP TABLE departments(id uuid,time_zone text);
    CREATE TEMP TABLE churchtools_service_event_provenance(department_id uuid, event_id uuid, source_event_id text, instance_url text);
    CREATE TEMP TABLE churchtools_sync_settings(department_id uuid, instance_url text, encrypted_login_token text, enabled bool, sync_interval_minutes int);
    CREATE TEMP TABLE churchtools_migration_person_provenance(department_id uuid, instance_url text, source_person_id text, contact_id uuid);
    CREATE TEMP TABLE contacts(id uuid, department_id uuid, source_system text, source_id text, archived_at timestamptz);
    CREATE TEMP TABLE churchtools_migration_links(source_id text, local_record_id uuid, department_id uuid, area text);
    CREATE TEMP TABLE event_position_responses(event_id uuid, position_index int, contact_id uuid);
    CREATE TEMP TABLE event_position_swap_requests(event_id uuid, target_event_id uuid, from_position_index int, to_position_index int,
      requester_contact_id uuid, target_contact_id uuid, status text, responded_at timestamptz);
  `);
  await db.query("INSERT INTO churchtools_sync_settings VALUES($1,$2,$3,true,60)", [dept, instance, token]);
  await db.query("INSERT INTO service_events VALUES($1,$2,NULL,NULL,$3)", [event, dept, JSON.stringify([local])]);
  await db.query("INSERT INTO churchtools_service_event_provenance VALUES($1,$2,'123',$3)", [dept, event, instance]);
  await db.query("INSERT INTO contacts VALUES($1,$2,'churchtools','42')", [person, dept]);
  let detailReads = 0;
  let startDate;
  let omitRoster = false;
  let omitGuestOnce = false;
  globalThis.fetch = async url => {
    calls++;
    if (new URL(url).pathname === "/api/events/123") {
      detailReads++;
      if (omitRoster) return Response.json({ data: { id: 123 } });
      if (omitGuestOnce) {
        omitGuestOnce = false;
        return Response.json({ data: { id: 123, eventServices: eventServices.filter(slot => slot.id !== 100) } });
      }
    }
    const responses = {
      "/api/events/123": { id: 123, eventServices, startDate },
      "/api/services": services,
      "/api/servicegroups": [{ id: 1, name: "Team" }],
    };
    assert.equal(new URL(url).origin, instance);
    const data = responses[new URL(url).pathname];
    assert.ok(data, url);
    return Response.json({ data });
  };
  // Resolve the production availability probe against this isolated session's mapping table.
  const query = (sql, params) => db.query(sql.replace("public.churchtools_event_staffing_role_mappings",
    "pg_temp.churchtools_event_staffing_role_mappings"),params);
  registerModuleRoutes(app, {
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
    activation: { isEnabled: () => false, onChange: () => () => {} },
    workers: { register() {} }, replication: { register() {} },
  });
  async function refresh(headers = { admin: "yes", csrf: "yes" }, status = 200) {
    const result = await app.inject({ method: "POST", url: "/api/modules/sync/churchtools/events/" + event + "/staffing", headers });
    assert.equal(result.statusCode, status, result.body);
    return result.json();
  }
  const roster = async () => (await query("SELECT positions FROM service_events")).rows[0].positions;
  await refresh({ csrf: "yes" }, 403);
  await refresh({ admin: "yes" }, 403);
  assert.equal(calls, 0);
  assert.equal((await refresh()).imported, 1);
  assert.equal((await roster())[1].contactId, undefined);
  const initialRoster = await roster();
  for (const service of [
    { id: 1, title: "Pastor", serviceGroup: { title: "Team" } },
    { id: 1, name: "Pastor", serviceGroupName: "Team" },
  ]) {
    assignment.service = service;
    const before = calls;
    const inline = await refresh();
    assert.equal(inline.status, "current");
    assert.equal(inline.catalog, "complete");
    assert.equal(calls - before, 1, "complete nested service data needs only the event request");
    assert.deepEqual(await roster(), initialRoster);
  }
  for (const service of [
    { id: 1, name: "Pastor", serviceGroupId: 1 },
    { id: 1, name: "Pastor", serviceGroup: { id: "1" } },
  ]) {
    assignment.service = service;
    const before = calls;
    const grouped = await refresh();
    assert.equal(grouped.status, "current");
    assert.equal(grouped.catalog, "complete");
    assert.equal(calls - before, 2, "only event and service groups needed");
    assert.deepEqual(await roster(), initialRoster);
  }
  assignment.service = { id: 1, name: "Pastor", serviceGroupId: 404 };
  assert.equal((await refresh()).catalog, "limited");
  const { churchToolsStaffingServiceRef: watchRef, ...savedRole } = initialRoster[1];
  assert.ok(watchRef);
  assert.deepEqual(await roster(), [initialRoster[0], savedRole], "keep the role but suspend unverified watches");
  delete assignment.service;
  assert.equal((await refresh()).catalog, "complete");
  assert.deepEqual(await roster(), initialRoster, "restore verified watch metadata");
  const serviceRef = (await roster())[1].churchToolsStaffingServiceRef;
  assert.ok(serviceRef);
  const role = randomUUID(), subscriber = randomUUID(), restricted = randomUUID();
  await db.query(`
    ALTER TABLE service_events ADD is_all_day boolean DEFAULT false, ADD start_time time DEFAULT '10:00';
    CREATE TEMP TABLE churchtools_event_staffing_role_mappings(department_id uuid,instance_url text,source_service_ref text,staffing_role_id uuid);
    CREATE TEMP TABLE service_staffing_roles(department_id uuid,id uuid,category text,archived_at timestamptz);
    CREATE TEMP TABLE service_staffing_role_subscriptions(department_id uuid,user_id uuid,staffing_role_id uuid,mode text);
    CREATE TEMP TABLE service_staffing_role_watch_jobs(department_id uuid,user_id uuid,staffing_role_id uuid,event_id uuid,
      category_key text,source_service_ref text,mode text,due_at timestamptz);
    CREATE TEMP TABLE service_staffing_categories(department_id uuid,category_key text,member_visible boolean);
    CREATE TEMP TABLE department_memberships(department_id uuid,user_id uuid,role text,permissions text[]);
    CREATE TEMP TABLE app_users(id uuid,is_enabled boolean,is_service_user boolean,must_change_password boolean,can_change_password boolean);
  `);
  await query("INSERT INTO churchtools_event_staffing_role_mappings VALUES($1,$2,$3,$4)",[dept,instance,serviceRef,role]);
  await query("INSERT INTO service_staffing_roles VALUES($1,$2,'Team',NULL)",[dept,role]);
  await query("INSERT INTO departments VALUES($1,'Europe/Zurich')",[dept]);
  await query("INSERT INTO service_staffing_categories VALUES($1,'team',false)",[dept]);
  for (const id of [subscriber,restricted]) {
    await query("INSERT INTO app_users VALUES($1,true,false,false,true)",[id]);
    await query("INSERT INTO department_memberships VALUES($1,$2,$3,'{}')",[dept,id,id===subscriber?"site_admin":"member"]);
    await query("INSERT INTO service_staffing_role_subscriptions VALUES($1,$2,$3,'instant')",[dept,id,role]);
  }
  const jobs = async () => (await query("SELECT user_id,event_id,source_service_ref FROM service_staffing_role_watch_jobs")).rows;
  Object.assign(assignment, { personId: 42, isAccepted: true,
    person: { domainType: "person", domainIdentifier: "42", domainAttributes: { name: "Fixture Pastor" } } });
  const update = await refresh();
  assert.equal(update.sourcePositions, 1);
  assert.equal(update.savedPositions, (await roster()).length);
  assert.equal(update.filled, 1);
  assert.equal(update.status, "updated");
  assert.deepEqual(await jobs(),[{user_id:subscriber,event_id:event,source_service_ref:serviceRef}]);
  const filled = await roster();
  assert.equal(filled.length, 2);
  assert.equal(filled[1].contactId, person);
  assert.equal(filled[1].sourceAssigneeName, "Fixture Pastor");
  assert.equal((await refresh()).status, "current");
  assert.deepEqual(await roster(), filled);
  delete assignment.person;
  Object.assign(assignment, { personId: 43, personName: "A different person" });
  const conflict = await refresh();
  assert.equal(conflict.status, "review_required");
  assert.equal(conflict.reviewReasons.assigneeChanged, 1);
  assert.equal(JSON.stringify(conflict).includes("A different person"), false);
  assert.equal((await roster())[1].contactId, person);
  assignment.person = { icon: "user-shield" };
  assert.equal((await refresh()).redacted, 1);
  const hidden = await roster();
  assert.deepEqual(hidden[0], local);
  assert.equal(hidden[1].contactId, undefined);
  assert.equal(hidden[1].sourceAssigneeName, concealedChurchToolsAssigneeLabel);
  assert.equal((await refresh()).status, "current");
  delete assignment.person;
  Object.assign(assignment, { personId: 42, personName: "Fixture Pastor" });
  const visible = await refresh();
  assert.equal(visible.filled, 1);
  assert.equal(visible.status, "updated");
  assert.deepEqual(await roster(), filled);
  assert.equal((await refresh()).status, "current");
  assert.equal((await jobs()).length,1,"repeat, conflicts, concealment and visibility restoration stay silent");
  assignment.isAccepted=false;
  assert.equal((await refresh()).responsesUpdated,1);
  assert.equal((await jobs()).length,2);
  await query("UPDATE service_staffing_roles SET archived_at=now()");
  assignment.isAccepted=true;
  assert.equal((await refresh()).responsesUpdated,1);
  assert.equal((await jobs()).length,2,"retired role does not notify");
  const team = ["Pastor", "Band", "Audio", "Video", "Moderation"];
  for (const [index, name] of team.entries()) {
    const id = 42 + index;
    const slot = index ? { id: 41 + index, serviceId: 1 + index, isValid: true, isAccepted: true } : assignment;
    if (index) {
      services.push({ id: index + 1, name, serviceGroupId: 1 });
      eventServices.push(slot);
    }
    delete slot.personName;
    slot.personId = id;
    slot.person = { domainType: "person", domainIdentifier: String(id), domainAttributes: { name: "Fixture " + name } };
  }
  assert.equal((await refresh()).sourcePositions, team.length);
  const complete = await roster();
  assert.equal(complete.length, team.length + 1);
  assert.deepEqual(complete[0], local);
  for (const name of team) {
    const position = complete.find(row => row.name === name);
    assert.equal(position?.sourceAssigneeName, "Fixture " + name);
    assert.equal(position.contactId, name === "Pastor" ? person : undefined);
  }
  await refresh();
  assert.deepEqual(await roster(), complete);
  assert.equal((await refresh()).managedBefore, undefined, "local slot does not trigger shortage");
  const savedDay = (await query("SELECT event_date::text AS day FROM service_events")).rows[0].day;
  await query("UPDATE service_events SET event_date='2026-11-29'");
  const path = "/api/modules/sync/churchtools/events/"+event+"/staffing";
  const previewDate = async () => (await app.inject({method:"GET",url:path+"/comparison",headers:{admin:"yes"}})).json();
  startDate = "2026-11-28T23:30:00Z";
  assert.equal((await previewDate()).dateMismatch, undefined);
  startDate = "2026-11-29T23:30:00Z";
  const moved = await previewDate();
  assert.deepEqual(moved.dateMismatch, {sourceDate:"2026-11-30",savedDate:"2026-11-29"});
  assert.equal((await refresh(undefined,409)).code,"staffing_date_changed");
  const apply = () => app.inject({method:"POST",url:path+"/reviewed",headers:{admin:"yes",csrf:"yes","x-staffing-revision":moved.revision}});
  startDate = "2026-12-01T10:00:00Z";
  assert.equal((await apply()).statusCode,409);
  startDate = "2026-11-29T23:30:00Z";
  await query("UPDATE service_events SET event_date='2026-11-28'");
  assert.equal((await apply()).statusCode,409);
  await query("UPDATE service_events SET event_date='2026-11-29'");
  assert.equal((await apply()).statusCode,200);
  assert.deepEqual(await roster(),complete);
  await query("UPDATE service_events SET event_date=$1",[savedDay]);
  startDate = undefined;
  const removedSlot = eventServices.pop();
  const shortPreview = await app.inject({method:"GET",url:"/api/modules/sync/churchtools/events/"+event+"/staffing/comparison",headers:{admin:"yes"}});
  assert.equal(shortPreview.statusCode, 200, shortPreview.body);
  assert.equal(shortPreview.json().sourceEventId, "123");
  omitRoster = true;
  const omitted = await app.inject({method:"GET",url:"/api/modules/sync/churchtools/events/"+event+"/staffing/comparison",headers:{admin:"yes"}});
  omitRoster = false;
  assert.equal(omitted.statusCode, 502);
  assert.equal(omitted.json().code, "roster_omitted");
  assert.equal(omitted.json().sourceEventId, "123");
  assert.equal(shortPreview.json().managedBefore, team.length);
  assert.equal(shortPreview.json().sourcePositions, team.length - 1);
  const shortRefresh = await refresh();
  assert.equal(shortRefresh.managedBefore, team.length);
  assert.equal(shortRefresh.status, "review_required");
  assert.deepEqual(shortRefresh.roleShortages, [{ category:"Team", role:team.at(-1), count:1 }]);
  assert.deepEqual(await roster(), complete);
  eventServices.push(removedSlot);
  console.log("PASS nested ChurchTools names for pastor, band, audio, video and moderation survive repeated refresh");
  const guests = ["Guest speaker", "Guest vocals", "Sound desk", "Camera operator", "Guest host"];
  for (const [index, label] of guests.entries()) {
    services.push({ id: index + 10, name: team[index], serviceGroupId: 1 });
    eventServices.push({ id: 100 + index, serviceId: index + 10, isValid: true,
      [index % 2 ? "assignee_name" : "assigneeName"]: label });
  }
  assert.equal((await refresh()).sourcePositions, team.length + guests.length);
  const expanded = await roster();
  for (const [index, label] of guests.entries()) {
    const slot = expanded.find(position => position.sourceAssigneeName === label);
    assert.equal(slot?.name, team[index]);
    assert.equal(slot.contactId, undefined);
  }
  await refresh();
  assert.deepEqual(await roster(), expanded);
  const guestSpeaker = eventServices.find(slot => slot.id === 100);
  const beforeRetry = detailReads;
  omitGuestOnce = true;
  guestSpeaker.person = { domainAttributes: { icon: "user-shield" } };
  await refresh();
  assert.equal(detailReads - beforeRetry, 2, "retry a shorter mixed roster to recover the concealed guest");
  const privateRoster = await roster();
  assert.deepEqual(privateRoster[0], local);
  assert.equal(JSON.stringify(privateRoster).includes(guests[0]), false);
  assert.equal(privateRoster.filter(slot => slot.sourceAssigneeName === concealedChurchToolsAssigneeLabel).length, 1);
  assert.equal(privateRoster.find(slot => slot.contactId === person)?.name, "Pastor");
  delete guestSpeaker.person;
  await refresh();
  assert.deepEqual(await roster(), expanded);
  eventServices.push({ id: 205, name: "Guest pastor", assigneeName: "Visiting speaker", isAccepted: true },
    { id: 206, name: "Stage audio", assignee_name: "Sound volunteer", isAccepted: false });
  for (let pass = 0; pass < 2; pass++) {
    await refresh();
    const updated = await roster();
    assert.deepEqual(updated[0], local);
    assert.equal(updated.length, expanded.length + 2);
    assert.equal(updated.find(row => row.name === "Guest pastor")?.sourceAssigneeName, "Visiting speaker");
    assert.equal(updated.find(row => row.name === "Stage audio")?.sourceAssigneeName, "Sound volunteer");
  }
  console.log("PASS standalone staffing names without person IDs remain unlinked on refresh");
  console.log("PASS manual refresh queues mapped changes for eligible subscribers only");
  console.log("PASS newly visible ChurchTools pastor after concealment and idempotent refresh");
  console.log("PASS mounted staffing refresh, permissions, fill, repeat, concealment and local slot preservation");
} finally {
  globalThis.fetch = originalFetch;
  if (originalKey === undefined) delete process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY;
  else process.env.SMART_CHURCH_SYNC_ENCRYPTION_KEY = originalKey;
  await app.close();
  await db.end();
}
