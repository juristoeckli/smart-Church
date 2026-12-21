import assert from "node:assert/strict";
import pg from "pg";
import { renderNotificationEmail } from "../src/modules/notifications/email-templates.ts";
import { currentServiceDutyNoticeSql } from "../src/modules/notifications/service-duty-notice.ts";
import { getHomeDutyRequests } from "../src/modules/notifications/home-duty-requests.ts";

const connectionString = process.env.DUTY_TEST_DATABASE_URL;
assert.ok(connectionString, "Set DUTY_TEST_DATABASE_URL to a disposable PostgreSQL database");
const db = new pg.Client({ connectionString });
await db.connect();
try {
  await db.query(`
    CREATE TEMP TABLE departments(id text, time_zone text);
    INSERT INTO departments VALUES ('site','UTC');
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
  for (const zone of ["Pacific/Kiritimati", "Etc/GMT+12", "Europe/Zurich"]) {
    await db.query("UPDATE departments SET time_zone=$1", [zone]);
    await db.query("UPDATE service_events SET event_date=(now() AT TIME ZONE $1)::date", [zone]);
    assert.equal((await offers()).length, 1, zone);
    await db.query("UPDATE service_events SET event_date=event_date-1 WHERE id='early'");
    assert.deepEqual(await offers(), [], zone);
    await db.query("UPDATE service_events SET event_date=event_date-1 WHERE id='late'");
    assert.deepEqual((await getHomeDutyRequests(db, "site", "user")).assignments, [], zone);
  }
  await db.query("UPDATE departments SET time_zone='UTC'; UPDATE service_events SET event_date=current_date+1");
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
  await db.query(`
    ALTER TABLE service_events ADD PRIMARY KEY(id), ADD room text;
    ALTER TABLE service_staffing_roles ADD description text, ADD send_service_request_emails boolean;
    ALTER TABLE event_position_responses ADD updated_at timestamptz DEFAULT now();
    INSERT INTO service_staffing_roles(id,department_id,send_service_request_emails) VALUES ('quiet','site',false);
    UPDATE service_events SET positions='[{"contactId":"me","name":"Audio"},
      {"contactId":"other","name":"Other"},{"contactId":"me","name":"Host","staffingRoleId":"quiet"},
      {"contactId":"me","name":"Video"},{"contactId":"me","name":"Band"}]' WHERE id='late';
    INSERT INTO event_position_responses(event_id,position_index,contact_id,status) VALUES
      ('late',0,'me','pending'),('late',1,'other','pending'),('late',2,'me','pending'),
      ('late',3,'me','accepted'),('late',4,'me','pending');
  `);
  const notice = async audience => (await db.query(currentServiceDutyNoticeSql("$1","$2","$3",audience),
    ["site","late","user"])).rows[0];
  assert.deepEqual((await notice("in-app")).duty_numbers, [1,3,5]);
  assert.deepEqual((await notice("initial-email")).duty_numbers, [1,5]);
  const reminder = await notice("unanswered-reminder");
  assert.deepEqual(reminder.duty_numbers, [1,5]);
  const origin = "https://example.org";
  const url = origin + "/#services-events/12345678-0000-4000-8000-000000000001/12345678-0000-4000-8000-000000000002/duties/" + reminder.duty_numbers.join(",");
  const message = renderNotificationEmail(reminder.title, reminder.body, origin, "en", undefined, [{ label: "Review", url }]);
  assert.ok(message.text.includes(url) && message.html.includes(url));
  await db.query("UPDATE event_position_responses SET status='declined' WHERE position_index=0");
  assert.deepEqual((await notice("in-app")).duty_numbers, [3,5]);
  console.log("PASS home duty swaps and targeted duty notices");
} finally {
  await db.end();
}
