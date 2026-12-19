// From apps/api, use an empty disposable PostgreSQL database:
// REPORT_TEST_DATABASE_URL=... node --import tsx scripts/test-report-anniversaries.mjs
import assert from "node:assert/strict";
import Fastify from "fastify";
import pg from "pg";
import { registerModuleRoutes } from "../src/modules/reports/routes.ts";

assert.ok(process.env.REPORT_TEST_DATABASE_URL, "Provide an empty test database");
const db = new pg.Client({ connectionString: process.env.REPORT_TEST_DATABASE_URL });
const app = Fastify();
await db.connect();
try {
  await db.query("BEGIN");
  // Catalog discovery checks public.people_record_person_dates explicitly.
  await db.query(`
    CREATE TABLE public.people_record_person_dates (
      contact_id int, department_id int, date_kind text, date_value date
    );
    CREATE TEMP TABLE contacts AS
      SELECT i id, 1 department_id, i::text first_name, 'Example' last_name
      FROM generate_series(1,2003) i;
    CREATE TEMP TABLE saved_report_definitions (
      id uuid, department_id int, owner_user_id int, report_key text, name text,
      filters jsonb, share_scope text, updated_at timestamp DEFAULT now(),
      schedule_days int, notify_when_ready boolean, next_run_at timestamp,
      last_run_at timestamp, last_run_status text, run_history jsonb
    );
    INSERT INTO public.people_record_person_dates
      SELECT id, department_id, 'wedding_anniversary',
        CASE id WHEN 2003 THEN (CURRENT_DATE + 10 - interval '5 years')::date
                WHEN 2002 THEN CURRENT_DATE
                ELSE (CURRENT_DATE + 3 - interval '4 years')::date END
      FROM contacts;
  `);
  registerModuleRoutes(app, {
    pool: db, isDatabaseReady: () => true, validateMutation: () => true,
    resolveDepartmentId: async request => {
      request.authenticatedUser = { id: 2 };
      request.activeDepartmentRole = "site_admin";
      return 1;
    },
  });
  const base = "/api/modules/reports";
  const reportKey = "upcoming-anniversaries";
  const payload = { reportKey, name: "Milestones", filters: { milestones: "5" } };
  const saved = await app.inject({ method: "POST", url: base + "/saved", payload });
  assert.equal(saved.statusCode, 201, saved.body);
  const [item] = (await app.inject(base + "/saved")).json();
  assert.equal(item.id, saved.json().id);
  assert.deepEqual(item.filters, payload.filters);
  const url = base + "/run?" + new URLSearchParams({ reportKey: item.reportKey, ...item.filters });
  const response = await app.inject(url);
  assert.equal(response.statusCode, 200, response.body);
  const result = response.json();
  assert.deepEqual(result.columns.map(column => column.key), ["person", "nextDate", "years"]);
  assert.equal(result.rows.length, 1);
  assert.equal(result.rows[0].person, "2003 Example");
  assert.equal(result.rows[0].years, 5);
  assert.equal((await app.inject(base + "/run?reportKey=" + reportKey)).json().rows.length, 2000);
  assert.equal((await app.inject(url.replace("milestones=5", "milestones=3"))).statusCode, 400);
  const workbook = await app.inject(url + "&format=xlsx");
  assert.equal(workbook.statusCode, 200);
  assert.equal(workbook.rawPayload.subarray(0, 2).toString(), "PK");
} finally {
  await app.close();
  await db.query("ROLLBACK");
  await db.end();
}
