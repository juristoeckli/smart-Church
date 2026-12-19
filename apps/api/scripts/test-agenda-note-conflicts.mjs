// ABSENCE_TEST_DATABASE_URL=... node --import tsx scripts/test-agenda-note-conflicts.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import pg from "pg";
import { registerServiceAgendaGroupNotes } from "../src/service-agenda-group-notes.ts";

assert.ok(process.env.ABSENCE_TEST_DATABASE_URL);
const db = new pg.Client({ connectionString: process.env.ABSENCE_TEST_DATABASE_URL });
const app = Fastify();
const [dept, source, linked, item] = Array.from({ length: 4 }, () => randomUUID());
await db.connect();
try {
  await db.query(`
    CREATE TEMP TABLE service_events(id uuid, department_id uuid, shared_agenda_source_id uuid,
      agenda_locked boolean DEFAULT false, agenda_group_columns text[], time_plan jsonb,
      cancelled_at timestamptz, source_system text, positions jsonb);
    CREATE TEMP TABLE department_memberships(department_id uuid, user_id uuid, contact_id uuid);
    CREATE TEMP TABLE service_staffing_categories(department_id uuid, name text);
    CREATE TEMP TABLE service_staffing_roles(department_id uuid, category text, archived_at timestamptz);
    CREATE TEMP TABLE service_agenda_group_notes(department_id uuid, event_id uuid, agenda_item_id uuid,
      category_key text, note text, updated_at timestamptz, PRIMARY KEY(event_id,agenda_item_id,category_key));
  `);
  await db.query(`INSERT INTO service_events(id,department_id,shared_agenda_source_id,time_plan,positions)
    VALUES ($1,$2,NULL,$4,'[{"category":"Audio"}]'),($3,$2,$1,$4,'[]')`,
    [source, dept, linked, JSON.stringify([{ agendaItemId: item }])]);
  registerServiceAgendaGroupNotes(app, {
    pool: { connect: async () => ({ query: db.query.bind(db), release() {} }) },
    available: () => true, lockDepartmentForWrite: async () => true, validateMutation: () => true,
    resolveScope: async (_request, _reply, manage) => { assert.equal(manage, true); return dept; },
  });
  const write = async (event, expectedNote, note, status, expectedOwnerId = source) => {
    const response = await app.inject({ method: "PUT", url: "/api/events/" + event + "/agenda-group-notes/" + item,
      payload: { category: "audio", expectedOwnerId, expectedNote, note } });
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
  console.log("Shared run-sheet note conflict checks passed");
} finally {
  await app.close();
  await db.end();
}
