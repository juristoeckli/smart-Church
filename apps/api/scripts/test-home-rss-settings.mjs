// Run with HOME_RSS_TEST_DATABASE_URL pointing to disposable PostgreSQL:
// node --import tsx scripts/test-home-rss-settings.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import Fastify from "fastify";
import pg from "pg";
import { registerHomeWelcome } from "../src/modules/notifications/home-welcome.ts";

assert.ok(process.env.HOME_RSS_TEST_DATABASE_URL, "Provide a disposable PostgreSQL database");
const db = new pg.Client({ connectionString: process.env.HOME_RSS_TEST_DATABASE_URL });
const app = Fastify();
const actor = randomUUID(), first = randomUUID(), second = randomUUID();
const query = db.query.bind(db);
const pool = { query, connect: async () => ({ query, release() {} }) };
const path = "/api/modules/notifications/home-welcome";
const feeds = Array.from({ length: 4 }, (_, i) => ({ label: "Feed " + i, url: "https://example.org/feed/" + i }));
app.addHook("onRequest", async request => {
  request.authenticatedUser = { id: actor };
  request.activeDepartmentRole = request.headers.role;
});
registerHomeWelcome(app, {
  getPool: () => pool,
  department: async request => request.headers.site,
  validateMutation: () => true,
  lockDepartmentForWrite: async () => true,
});
async function call(payload, status = 200, headers = {}) {
  const response = await app.inject({ method: payload ? "PUT" : "GET", url: path, payload,
    headers: { role: "site_admin", site: first, ...headers } });
  assert.equal(response.statusCode, status, response.body);
  return response.json();
}

await db.connect();
try {
  await query(`
    CREATE TEMP TABLE departments(id uuid PRIMARY KEY);
    CREATE TEMP TABLE app_users(id uuid PRIMARY KEY, is_enabled boolean, is_service_user boolean,
      must_change_password boolean, can_change_password boolean);
    CREATE TEMP TABLE department_memberships(department_id uuid, user_id uuid, role text);
  `);
  await query("INSERT INTO departments VALUES ($1),($2)", [first, second]);
  await query("INSERT INTO app_users VALUES ($1,true,false,false,true)", [actor]);
  await query("INSERT INTO department_memberships VALUES ($1,$2,'site_admin')", [first, actor]);
  const dir = new URL("../src/modules/notifications/migrations/", import.meta.url);
  const files = await readdir(dir);
  for (const prefix of ["012_", "017_", "018_", "031_"]) {
    const name = files.find(file => file.startsWith(prefix));
    assert.ok(name, prefix);
    const sql = await readFile(new URL(name, dir), "utf8");
    await query(sql.replace("CREATE TABLE IF NOT EXISTS", "CREATE TEMP TABLE"));
  }
  assert.deepEqual((await call()).feeds, []);
  await call({ heading: "Hello", subtitle: "Welcome" });
  const saved = await call({ feeds });
  assert.deepEqual(saved.feeds, feeds);
  assert.equal(saved.heading, "Hello");
  await call({ links: [{ label: "Website", url: "https://example.org/" }] });
  assert.deepEqual((await call()).feeds, feeds);
  assert.deepEqual((await call(undefined, 200, { site: second })).feeds, []);
  const member = await call(undefined, 200, { role: "member" });
  assert.ok(!("feeds" in member));
  assert.ok(!JSON.stringify(member).includes(feeds[0].url));
  await call({ feeds: [] }, 403, { role: "member" });
  await call({ feeds: [] }, 403, { authorization: "Bearer fixture" });
  await call({ feeds: [] }, 403, { site: second });
  await call({ feeds: [...feeds, { label: "Fifth", url: "https://example.org/another" }] }, 400);
  for (const url of ["http://example.org/feed", "https://user:pass@example.org/feed", "https://127.0.0.1/feed"]) {
    await call({ feeds: [{ label: "Invalid", url }] }, 400);
  }
  assert.deepEqual((await call()).feeds, feeds);
  await call({ heading: "", subtitle: "", links: [] });
  assert.deepEqual((await call()).feeds, feeds);
  await call({ feeds: [] });
  assert.deepEqual((await call()).feeds, []);
  assert.equal((await query("SELECT * FROM overview_location_welcome")).rowCount, 0);
  console.log("Home RSS settings passed");
} finally {
  await app.close();
  await db.end();
}
