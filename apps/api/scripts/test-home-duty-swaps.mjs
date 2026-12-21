import assert from "node:assert/strict";
import pg from "pg";
import { getHomeDutyRequests } from "../src/modules/notifications/home-duty-requests.ts";

const connectionString = process.env.DUTY_TEST_DATABASE_URL;
assert.ok(connectionString, "Set DUTY_TEST_DATABASE_URL to a disposable PostgreSQL database");
const db = new pg.Client({ connectionString });
await db.connect();
try {
  await db.query(`
    CREATE TEMP TABLE department_memberships(department_id text, user_id text, contact_id text);
    CREATE TEMP TABLE contacts(id text, department_id text, first_name text, last_name text, archived_at timestamp);
    CREATE TEMP TABLE service_events(id text, department_id text, title text, event_date date, start_time time,
      positions jsonb, cancelled_at timestamp, source_system text);
    CREATE TEMP TABLE service_staffing_roles(id text, department_id text, self_decline_allowed boolean,
      archived_at timestamp, allow_comment_on_confirmation boolean, volunteer_swap_allowed boolean);
    CREATE TEMP TABLE event_position_responses(event_id text, position_index int, contact_id text, status text);
    CREATE TEMP TABLE event_position_swap_requests(id text, event_id text, target_event_id text, requester_contact_id text,
      target_contact_id text, from_position_index int, to_position_index int, status text);
    INSERT INTO department_memberships VALUES ('site','user','me');
    INSERT INTO contacts VALUES ('me','site','Jo','Example',null), ('other','site','Sam','Example',null);
    INSERT INTO service_events VALUES
      ('early','site','Service',current_date+1,'09:00','[{"contactId":"other","name":"Host"}]'),
      ('late','site','Service',current_date+1,'11:00','[{"contactId":"me","name":"Audio"}]');
    INSERT INTO event_position_swap_requests VALUES ('offer','early','late','other','me',0,0,'pending');
  `);
  const offers = async () => (await getHomeDutyRequests(db, "site", "user")).swaps;
  const [offer] = await offers();
  assert.deepEqual([offer.sourceEventId, offer.sourceTime, offer.fromPositionName, offer.eventId, offer.time,
    offer.toPositionName, offer.canAccept], ["early", "09:00", "Host", "late", "11:00", "Audio", true]);
  await db.query(`INSERT INTO service_events
    SELECT 'duty-' || n,'site','Morning',current_date+1,'10:00','[{"contactId":"me","name":"Piano"}]'::jsonb
    FROM generate_series(1,19) n`);
  const first = await getHomeDutyRequests(db, "site", "user");
  const second = await getHomeDutyRequests(db, "site", "user", false, 2);
  assert.equal(first.assignments.length, 20);
  assert.equal(first.swaps.length, 0);
  assert.equal(first.hasMore, true);
  assert.deepEqual(second.swaps, [offer]);
  assert.equal(second.hasMore, false);
  await db.query("DELETE FROM service_events WHERE id='duty-1'");
  assert.deepEqual(await offers(), [offer]);
  await db.query(`UPDATE service_events SET positions='[{"contactId":"me","name":"Managed","churchToolsManaged":true},
    {"contactId":"me","name":"Host","category":"Welcome"}]' WHERE id='duty-2'`);
  const duties = (await getHomeDutyRequests(db, "site", "user")).assignments.filter(row => row.eventId === "duty-2");
  assert.deepEqual(duties.map(d => [d.positionIndex,d.category,d.positionName]), [[1,"Welcome","Host"]]);
  await db.query("UPDATE service_events SET department_id='elsewhere' WHERE id='early'");
  assert.deepEqual(await offers(), []);
  await db.query("UPDATE service_events SET department_id='site', cancelled_at=now() WHERE id='early'");
  assert.deepEqual(await offers(), []);
  console.log("PASS home duty swap event links and scope");
} finally {
  await db.end();
}
