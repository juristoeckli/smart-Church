// ABSENCE_TEST_DATABASE_URL=... node --import tsx scripts/test-agenda-note-conflicts.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import pg from "pg";
import { registerServiceAgendaGroupNotes } from "../src/service-agenda-group-notes.ts";

assert.ok(process.env.ABSENCE_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL });
const schema = "agenda_test_" + randomUUID().replaceAll("-", "");
const pool = new pg.Pool({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL,
  max: 2, options: "-c search_path=" + schema + " -c statement_timeout=5000" });
const app = Fastify();
const [dept, source, linked, item] = Array.from({ length: 4 }, () => randomUUID());
await db.connect();
await db.query("CREATE SCHEMA " + schema);
try {
  await db.query(`
    SET search_path TO ${schema};
    CREATE TABLE service_events(id uuid, department_id uuid, shared_agenda_source_id uuid,
      agenda_locked boolean DEFAULT false, agenda_group_columns text[], time_plan jsonb,
      cancelled_at timestamptz, source_system text, positions jsonb);
    CREATE TABLE department_memberships(department_id uuid, user_id uuid, contact_id uuid);
    CREATE TABLE service_staffing_categories(department_id uuid, name text);
    CREATE TABLE service_staffing_roles(department_id uuid, category text, archived_at timestamptz);
    CREATE TABLE service_agenda_group_notes(department_id uuid, event_id uuid, agenda_item_id uuid,
      category_key text, note text, updated_at timestamptz, PRIMARY KEY(event_id,agenda_item_id,category_key));
  `);
  await db.query(`INSERT INTO service_events(id,department_id,shared_agenda_source_id,time_plan,positions)
    VALUES ($1,$2,NULL,$4,'[{"category":"Audio"}]'),($3,$2,$1,$4,'[]')`,
    [source, dept, linked, JSON.stringify([{ agendaItemId: item }])]);
  let synchronize = false;
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const participants = new Set();
  const actor = randomUUID();
  app.addHook("onRequest", async request => {
    request.authenticatedUser = { id: actor };
    request.activeDepartmentPermissions = ["events_manage"];
  });
  registerServiceAgendaGroupNotes(app, {
    pool, available: () => true, validateMutation: () => true,
    lockDepartmentForWrite: async client => {
      if (synchronize) {
        participants.add((await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
        if (participants.size === 2) release();
        const timer = setTimeout(release, 5000);
        await gate;
        clearTimeout(timer);
      }
      return true;
    },
    resolveScope: async () => dept,
  });
  const write = async (event, expectedNote, note, status, expectedOwnerId = source) => {
    const response = await app.inject({ method: "PUT", url: "/api/events/" + event + "/agenda-group-notes/" + item,
      payload: { category: "audio", expectedOwnerId, expectedNote, note } });
    if (synchronize) return response;
    assert.equal(response.statusCode, status, response.body);
    return response.json();
  };
  await write(source, null, "Original", 200);
  await write(linked, "Original", "Revised", 200);
  assert.equal((await write(source, "Original", "", 409)).currentNote, "Revised");
  assert.equal((await write(linked, null, "Draft", 409)).currentNote, "Revised");
  assert.equal("currentNote" in await write(linked, null, "Draft", 409, linked), false);
  await write(source, "Revised", "", 200);
  assert.equal((await write(linked, "Revised", "Draft", 409)).currentNote, null);
  await write(linked, null, "Draft", 200);
  assert.deepEqual((await db.query("SELECT event_id,note FROM service_agenda_group_notes")).rows,
    [{ event_id: source, note: "Draft" }]);
  synchronize = true;
  const responses = await Promise.all([write(source, "Draft", "First"), write(linked, "Draft", "Second")]);
  assert.equal(participants.size, 2);
  const [saved, conflict] = responses.sort((a, b) => a.statusCode - b.statusCode);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(conflict.statusCode, 409, conflict.body);
  assert.equal(conflict.json().currentNote, saved.json().note);
  assert.deepEqual((await db.query("SELECT event_id,note FROM service_agenda_group_notes")).rows,
    [{ event_id: source, note: saved.json().note }]);
  synchronize = false;
  const song = randomUUID(), category = randomUUID();
  await db.query(`
    ALTER TABLE department_memberships ADD COLUMN role text DEFAULT 'member';
    CREATE TABLE app_users(id uuid, is_enabled boolean);
    CREATE TABLE worship_songs(id uuid, department_id uuid);
    CREATE TABLE worship_song_category_settings(department_id uuid, enabled boolean);
    CREATE TABLE worship_song_category_assignments(department_id uuid, song_id uuid, category_id uuid);
    CREATE TABLE worship_song_category_member_grants(department_id uuid, category_id uuid, user_id uuid);
    CREATE TABLE worship_song_category_group_grants(department_id uuid, category_id uuid, group_id uuid);
    CREATE TABLE church_groups(department_id uuid,id uuid);
    CREATE TABLE group_members(group_id uuid,contact_id uuid,status text);
    CREATE TABLE contacts(id uuid,department_id uuid,archived_at timestamptz);
    CREATE TABLE churchtools_migration_agenda_group_notes(department_id uuid,event_id uuid,instance_url text,
      source_event_id text,source_group_id text,agenda_item_id uuid,group_label text,note text);
    CREATE TABLE churchtools_service_event_provenance(department_id uuid,event_id uuid,instance_url text,source_event_id text);
    CREATE TABLE churchtools_sync_settings(department_id uuid,instance_url text,enabled boolean);
    CREATE TABLE churchtools_migration_person_provenance(department_id uuid,instance_url text,source_person_id text,contact_id uuid);
  `);
  await db.query("INSERT INTO department_memberships(department_id,user_id) VALUES ($1,$2)",[dept,actor]);
  await db.query("INSERT INTO app_users VALUES ($1,true)",[actor]);
  await db.query("INSERT INTO worship_songs VALUES ($1,$2)",[song,dept]);
  await db.query("INSERT INTO worship_song_category_settings VALUES ($1,true)",[dept]);
  await db.query("INSERT INTO worship_song_category_assignments VALUES ($1,$2,$3)",[dept,song,category]);
  await db.query("INSERT INTO churchtools_sync_settings VALUES ($1,'demo',true)",[dept]);
  await db.query("INSERT INTO churchtools_service_event_provenance VALUES ($1,$2,'demo','1')",[dept,source]);
  await db.query("INSERT INTO churchtools_migration_agenda_group_notes VALUES ($1,$2,'demo','1','2',$3,'Audio','Imported')",[dept,source,item]);
  await db.query("UPDATE service_events SET time_plan=$1 WHERE id=$2",[JSON.stringify([{agendaItemId:item,songId:song}]),source]);
  const read = async event => {
    const response = await app.inject({method:"GET",url:"/api/events/"+event+"/agenda-group-notes"});
    assert.equal(response.statusCode,200,response.body);
    assert.ok(!response.body.includes(song));
    return response.json();
  };
  for (const id of [source,linked]) {
    const hidden = await read(id);
    assert.deepEqual(hidden.notes,[]);
    assert.equal(hidden.importedNotes,undefined);
    assert.ok(!("currentNote" in await write(id,"stale","overwrite",403)));
  }
  await db.query("INSERT INTO worship_song_category_member_grants VALUES ($1,$2,$3)",[dept,category,actor]);
  assert.equal((await read(source)).importedNotes[0].note,"Imported");
  assert.equal((await read(linked)).notes[0].note,saved.json().note);
  await write(linked,saved.json().note,"Allowed",200);
  console.log("PASS shared and imported song note access, permission changes and simultaneous writes");
} finally {
  await app.close();
  await pool.end();
  try {
    await db.query("DROP SCHEMA " + schema + " CASCADE");
  } finally {
    await db.end();
  }
}
