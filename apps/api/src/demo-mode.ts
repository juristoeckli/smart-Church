import { scryptSync } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { departmentId } from "./database.js";

export const demoModeEnabled = process.env.SMART_CHURCH_DEMO_MODE === "1";
export const demoRoles = ["server_admin", "site_admin", "user"] as const;
export type DemoRole = typeof demoRoles[number];

const accounts = [
  { key: "server_admin", id: "20500000-0000-4000-8000-000000000001", username: "server-admin", email: "server-admin@demo.smart-church.test", displayName: "Server Admin", role: "server_admin", siteRole: "site_admin" },
  { key: "site_admin", id: "20500000-0000-4000-8000-000000000002", username: "site-admin", email: "site-admin@demo.smart-church.test", displayName: "Site Admin", role: "user", siteRole: "site_admin" },
  { key: "user", id: "20500000-0000-4000-8000-000000000003", username: "user", email: "user@demo.smart-church.test", displayName: "Church Member", role: "user", siteRole: "member" },
] as const;
const demoPassword = "123456";
const salt = Buffer.from("smart-church-public-demo-v1");
const passwordHash = `scrypt$${salt.toString("hex")}$${scryptSync(demoPassword, salt, 64).toString("hex")}`;
const departmentUuid = departmentId;
const demoContacts = [
  ["Anna", "Meier", "anna.meier@example.test", "member"], ["Lukas", "Keller", "lukas.keller@example.test", "member"],
  ["Sarah", "Müller", "sarah.mueller@example.test", "member"], ["David", "Frei", "david.frei@example.test", "member"],
  ["Miriam", "Weber", "miriam.weber@example.test", "member"], ["Jonas", "Schmid", "jonas.schmid@example.test", "member"],
  ["Lea", "Baumann", "lea.baumann@example.test", "member"], ["Noah", "Gerber", "noah.gerber@example.test", "member"],
  ["Elena", "Rossi", "elena.rossi@example.test", "visitor"], ["Peter", "Huber", "peter.huber@example.test", "member"],
  ["Julia", "Graf", "julia.graf@example.test", "member"], ["Samuel", "Wyss", "samuel.wyss@example.test", "visitor"],
] as const;

async function seedDemo(pool: Pool | PoolClient) {
  await pool.query<{ id: string }>(
    `INSERT INTO contacts (id, department_id, first_name, last_name, email, status)
     SELECT ('20510000-0000-4000-8000-' || lpad((ordinality)::text, 12, '0'))::uuid, $1, person.first_name, person.last_name, person.email, person.status
       FROM unnest($2::text[], $3::text[], $4::text[], $5::text[]) WITH ORDINALITY AS person(first_name,last_name,email,status,ordinality)
     ON CONFLICT (id) DO NOTHING RETURNING id`,
    [departmentUuid, demoContacts.map(p => p[0]), demoContacts.map(p => p[1]), demoContacts.map(p => p[2]), demoContacts.map(p => p[3])],
  );
  const contactIds = demoContacts.map((_, index) => `20510000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);
  for (const [index, account] of accounts.entries()) {
    const contactId = index === 0 ? null : contactIds[index - 1];
    await pool.query(
      `INSERT INTO app_users (id,email,username,display_name,first_name,last_name,password_hash,role,must_change_password,can_change_password,is_enabled,is_demo_account)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,false,false,true,true)
       ON CONFLICT (id) DO UPDATE SET password_hash=EXCLUDED.password_hash,role=EXCLUDED.role,display_name=EXCLUDED.display_name,is_enabled=true,is_demo_account=true,can_change_password=false,must_change_password=false`,
      [account.id, account.email, account.username, account.displayName, account.displayName.split(" ")[0], account.displayName.split(" ")[1], passwordHash, account.role],
    );
    await pool.query(
      `INSERT INTO department_memberships (user_id,department_id,role,contact_id)
       VALUES ($1,$2,$3,$4) ON CONFLICT (user_id,department_id) DO UPDATE SET role=EXCLUDED.role,contact_id=EXCLUDED.contact_id`,
      [account.id, departmentUuid, account.siteRole, contactId],
    );
  }
  const groupData = [
    ["Sunday Worship Team", "Plans music, readings, and Sunday service roles."],
    ["Community Groups", "Small groups meeting across the week for fellowship and study."],
    ["Welcome Team", "Greets guests and helps people feel at home."],
  ];
  const groupIds: string[] = [];
  for (const [index, [name, description]] of groupData.entries()) {
    const id = `20520000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    groupIds.push(id);
    await pool.query("INSERT INTO church_groups (id,department_id,name,description) VALUES ($1,$2,$3,$4) ON CONFLICT (id) DO NOTHING", [id, departmentUuid, name, description]);
  }
  for (let index = 0; index < contactIds.length; index += 1) {
    await pool.query("INSERT INTO group_members (group_id,contact_id) VALUES ($1,$2) ON CONFLICT DO NOTHING", [groupIds[index % groupIds.length], contactIds[index]]);
  }
  const eventTitles = ["Sunday Worship", "Community Lunch", "Midweek Bible Study", "Youth Gathering", "Church Council"];
  for (let index = 0; index < eventTitles.length; index += 1) {
    const day = new Date();
    day.setDate(day.getDate() + ((7 - day.getDay()) % 7) + index * 3);
    const date = day.toISOString().slice(0, 10);
    const kind = index === 0 ? "service" : index === 1 || index === 3 ? "community" : "meeting";
    await pool.query(
      `INSERT INTO service_events (id,department_id,title,kind,event_date,start_time,end_time,location,description)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (id) DO NOTHING`,
      [`20530000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`, departmentUuid, eventTitles[index], kind, date, index === 0 ? "10:00" : "18:30", index === 0 ? "11:30" : "20:00", index === 0 || index === 1 ? "Main Hall" : "Meeting Room 2", "Sample event for the public Smart-Church demonstration."],
    );
  }
  await pool.query("UPDATE departments SET name='Demo Church', updated_at=now() WHERE id=$1", [departmentUuid]);
}

export async function initializeDemo(pool: Pool) {
  if (!demoModeEnabled) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SET LOCAL smart_church.redundancy_restore='on'");
    await client.query("CREATE TABLE IF NOT EXISTS demo_reset_state (id BOOLEAN PRIMARY KEY DEFAULT true CHECK(id), last_reset_date DATE)");
    await client.query("INSERT INTO demo_reset_state(id) VALUES(true) ON CONFLICT DO NOTHING");
    await seedDemo(client);
    await client.query("UPDATE departments SET name='Demo Church' WHERE id=$1", [departmentUuid]);
    await client.query("UPDATE demo_reset_state SET last_reset_date=(now() AT TIME ZONE 'Europe/Zurich')::date WHERE id=true AND last_reset_date IS NULL");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function resetDemo(pool: Pool) {
  if (!demoModeEnabled) return;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_advisory_xact_lock(20503000, 1)");
    await client.query("SET LOCAL smart_church.redundancy_restore='on'");
    // Clear every department-scoped table. Retry tables blocked by child rows;
    // cascading foreign keys take care of their descendants automatically.
    const tables = await client.query<{ table_name: string }>(
      `SELECT col.table_name FROM information_schema.columns col
        JOIN information_schema.tables relation ON relation.table_schema=col.table_schema AND relation.table_name=col.table_name
       WHERE col.table_schema='public' AND col.column_name='department_id' AND relation.table_type='BASE TABLE'
       ORDER BY col.table_name`,
    );
    for (let pass = 0; pass < tables.rows.length + 2; pass += 1) {
      let changed = false;
      for (const { table_name } of tables.rows) {
        await client.query("SAVEPOINT demo_delete_attempt");
        try {
          const result = await client.query(`DELETE FROM public."${table_name.replaceAll('"', '""')}" WHERE department_id=$1`, [departmentUuid]);
          changed ||= (result.rowCount ?? 0) > 0;
          await client.query("RELEASE SAVEPOINT demo_delete_attempt");
        } catch (error) {
          await client.query("ROLLBACK TO SAVEPOINT demo_delete_attempt");
          await client.query("RELEASE SAVEPOINT demo_delete_attempt");
          if ((error as { code?: string }).code !== "23503") throw error;
        }
      }
      if (!changed) break;
    }
    await client.query("DELETE FROM auth_sessions WHERE user_id IN (SELECT id FROM app_users WHERE is_demo_account)");
    // The owner confirmed that every regular account on this demo instance is disposable.
    await client.query("DELETE FROM app_users WHERE NOT is_service_user");
    await seedDemo(client);
    await client.query("INSERT INTO demo_reset_state(id,last_reset_date) VALUES(true,(now() AT TIME ZONE 'Europe/Zurich')::date) ON CONFLICT(id) DO UPDATE SET last_reset_date=EXCLUDED.last_reset_date");
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export function millisecondsUntilDemoReset(now = new Date()) {
  const local = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const [year, month, day] = local.split("-").map(Number);
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const part = (type: string) => Number(parts.find(item => item.type === type)?.value ?? 0);
  const minutes = part("hour") * 60 + part("minute");
  const targetLocalDate = minutes < 180 ? new Date(Date.UTC(year!, month! - 1, day!)) : new Date(Date.UTC(year!, month! - 1, day! + 1));
  const targetDateText = targetLocalDate.toISOString().slice(0, 10);
  const targetNoon = new Date(`${targetDateText}T12:00:00Z`);
  const targetParts = new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(targetNoon);
  const targetPart = (type: string) => Number(targetParts.find(item => item.type === type)?.value ?? 0);
  const targetOffset = Date.UTC(targetPart("year"), targetPart("month") - 1, targetPart("day"), targetPart("hour"), targetPart("minute"), targetPart("second")) - targetNoon.getTime();
  const targetUtc = Date.parse(`${targetDateText}T03:00:00Z`) - targetOffset;
  return Math.max(1_000, targetUtc - now.getTime());
}

export function demoAccountId(role: DemoRole) { return accounts.find(account => account.key === role)?.id; }
