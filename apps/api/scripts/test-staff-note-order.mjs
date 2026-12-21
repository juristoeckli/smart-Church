import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import pg from "pg";

if (!process.env.STAFFING_TEST_DATABASE_URL) throw Error("Use a disposable staffing test database");
const db = new pg.Client({ connectionString: process.env.STAFFING_TEST_DATABASE_URL });
await db.connect();
try {
  await db.query("BEGIN");
  const schema = "note_test_" + randomUUID().replaceAll("-", "");
  await db.query(`CREATE SCHEMA ${schema}; SET LOCAL search_path TO ${schema};
    CREATE TABLE app_users(id uuid PRIMARY KEY);
    CREATE TABLE service_events(id uuid PRIMARY KEY, positions jsonb NOT NULL);`);
  const migrate = name => db.query(readFileSync(new URL("../migrations/" + name, import.meta.url), "utf8"));
  await migrate("094_event_position_staff_notes.sql");
  const id = randomUUID();
  const tech = { name: "Audio", category: "Tech" };
  const band = { name: "Audio", category: "Band" };
  const other = { ...band, staffingRoleId: randomUUID() };
  await db.query("INSERT INTO service_events VALUES($1,$2)", [id, JSON.stringify([tech, band, other, band])]);
  for (const [index, note] of ["desk", "stage", "catalog", "backup"].entries()) {
    await db.query("INSERT INTO event_position_staff_notes(event_id,position_index,position_name,note) VALUES($1,$2,'Audio',$3)", [id,index,note]);
  }
  await migrate("232_staff_note_roster_order.sql");
  const update = roles => db.query("UPDATE service_events SET positions=$2 WHERE id=$1", [id, JSON.stringify(roles)]);
  const notes = async () => (await db.query("SELECT position_index,note FROM event_position_staff_notes WHERE event_id=$1 AND position_index IS NOT NULL ORDER BY position_index", [id])).rows.map(row => [row.position_index,row.note]);
  await update([band, tech, band, other]);
  assert.deepEqual(await notes(), [[0,"stage"],[1,"desk"],[2,"backup"],[3,"catalog"]]);
  await update([band, { ...tech, contactId: randomUUID() }, band, other]);
  assert.equal((await notes())[1][1], "desk");
  await update([other, band]);
  await update([other, band, tech, band]);
  assert.deepEqual(await notes(), [[0,"catalog"],[1,"stage"]]);
  await db.query("INSERT INTO event_position_staff_notes(event_id,position_index,position_name,note) VALUES($1,2,'Audio','new') ON CONFLICT(event_id,position_index) DO UPDATE SET note=excluded.note", [id]);
  assert.equal((await notes())[2][1], "new");
  await db.query("DELETE FROM service_events WHERE id=$1", [id]);
  assert.equal((await db.query("SELECT * FROM event_position_staff_notes")).rowCount, 0);
  console.log("PASS staff note migration, role swaps, duplicate slots, reassignment, removal, re-addition and cascade");
} finally {
  await db.query("ROLLBACK");
  await db.end();
}
