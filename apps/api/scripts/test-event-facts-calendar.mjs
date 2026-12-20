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
  await db.query(`SET search_path TO pg_temp;
    CREATE TEMP TABLE service_events(id uuid, department_id uuid, event_date date, recorded_facts jsonb, cancelled_at timestamptz);
    CREATE TEMP TABLE service_event_fact_definitions(id uuid, department_id uuid, kind text);`);
  for (const [i, date] of ["2024-02-29", "2023-02-01", "2024-02-10", "2024-02-11"].entries()) {
    await db.query("INSERT INTO service_events VALUES ($1,$2,$3,$4,$5)", [
      ids[i], department, date, { visitors: i + 1 }, i === 3 ? new Date() : null,
    ]);
  }
  // Stand in for the optional calendar schema. Exercise the real aggregation and route.
  const pool = { async query(sql, args) {
    if (sql.includes("to_regclass")) return { rows: [{ ready: true }] };
    if (sql.includes("church_calendar_appointments")) {
      assert.equal(args[0], department);
      assert.equal(args[2], actor);
      assert.deepEqual(args.slice(6), ["2023-02-01", "2024-02-29"]);
      return { rows: args[5].includes(calendar) ? [0, 1, 3, 0].map(i => ({ eventId: ids[i], extra: true })) : [] };
    }
    return db.query(sql, args);
  }};
  app.addHook("onRequest", async request => { request.authenticatedUser = { id: actor }; });
  registerServiceEventFactsRoutes(app, { pool, available: () => true, resolveScope: async () => department });
  async function counts(filter, expected = 200) {
    const response = await app.inject("/api/events/recorded-facts-summary?period=2024-02" + (filter ? "&calendarIds=" + filter : ""));
    assert.equal(response.statusCode, expected, response.body);
    return response.json().periods?.map(row => row.visitors);
  }
  setServerModuleEnabled("church-calendar", false);
  assert.deepEqual(await counts(), ["4", "2"]);
  await counts(calendar, 404);
  await counts("invalid", 400);
  await counts(Array(21).fill(calendar).join(","), 400);
  setServerModuleEnabled("church-calendar", true);
  assert.deepEqual(await counts(randomUUID()), [null, null]);
  assert.deepEqual(await counts(calendar + "," + randomUUID()), ["1", "2"]);
  console.log("PASS calendar comparison, empty results, leap day, cancelled events and invalid filters");
} finally {
  await app.close();
  await db.end();
}
