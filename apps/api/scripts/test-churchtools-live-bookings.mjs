import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { normalizeChurchToolsBookingHistory } from "../src/modules/churchtools-sync/booking-history.ts";
import { churchToolsBookingOccurrences, syncChurchToolsResourceBookings } from "../src/modules/churchtools-sync/live-bookings.ts";

const base = { id: 98, resourceId: 3, statusId: 2, quantity: 1, isAnonymized: false, allDay: false, title: "Band rehearsal" };
const row = (overrides, startDate, endDate) => ({ booking: { base: { ...base, ...overrides }, calculated: { startDate, endDate } } });
const normalize = (...data) => normalizeChurchToolsBookingHistory([{ data, meta: { count: data.length } }], new Set(["3"]));
const first = row({}, "2099-10-04T18:00:00+02:00", "2099-10-04T20:00:00+02:00");
const recurring = row({}, "2099-10-11T18:00:00+02:00", "2099-10-11T20:00:00+02:00");
const occurrences = churchToolsBookingOccurrences(normalize(first, recurring), "Europe/Zurich");
assert.equal(occurrences.length, 2);
assert.equal(occurrences[0].status, "approved");
assert.equal(occurrences[0].starts_at, "2099-10-04T16:00:00.000Z");
assert.notEqual(occurrences[0].source_id, occurrences[1].source_id);
const [privateBooking] = churchToolsBookingOccurrences(normalize(row({ isAnonymized: true, allDay: true, statusId: 1, title: "Hidden", description: "Secret" }, "2026-03-29", "2026-03-29")), "Europe/Zurich");
assert.equal(privateBooking.purpose, "ChurchTools booking");
assert.equal(privateBooking.description, "");
assert.equal(privateBooking.status, "requested");
assert.equal(Date.parse(privateBooking.ends_at) - Date.parse(privateBooking.starts_at), 23 * 3_600_000);
const [rejected] = churchToolsBookingOccurrences(normalize(row({ statusId: 3 }, "2099-10-04T16:00:00Z", "2099-10-04T18:00:00Z")), "Europe/Zurich");
assert.equal(rejected.status, "declined");
assert.equal(rejected.source_id, occurrences[0].source_id);

// Optionally run the real SQL against a fresh embedded PostgreSQL instance.
if (process.env.SC_BOOKING_TEST_PGLITE) {
  const { PGlite } = await import(pathToFileURL(process.env.SC_BOOKING_TEST_PGLITE).href);
  const db = new PGlite();
  const department = "00000000-0000-4000-8000-000000000001";
  const resource = "00000000-0000-4000-8000-000000000002";
  const local = "00000000-0000-4000-8000-000000000003";
  const instance = "https://church.example.test";
  try {
    await db.exec(`CREATE TABLE bookable_resources(id uuid PRIMARY KEY, department_id uuid, source_system text, source_id text, intake_only boolean DEFAULT false);
      CREATE TABLE resource_bookings(id uuid PRIMARY KEY, department_id uuid, resource_id uuid REFERENCES bookable_resources(id),
        requested_by uuid, requester_actor_id uuid, requester_actor_name text, purpose text, subtitle text DEFAULT '', description text DEFAULT '',
        starts_at timestamptz, ends_at timestamptz, status text, quantity integer DEFAULT 1, lead_in_minutes integer DEFAULT 0,
        cleanup_minutes integer DEFAULT 0, is_intake_request boolean DEFAULT false, updated_at timestamptz DEFAULT now());
      CREATE TABLE resource_scheduler_settings(department_id uuid,resource_id uuid,total_units integer);`);
    await db.exec(readFileSync(new URL("../migrations/230_churchtools_resource_bookings.sql", import.meta.url), "utf8"));
    await db.exec(readFileSync(new URL("../src/modules/resource-scheduler/migrations/012_churchtools_capacity.sql", import.meta.url), "utf8"));
    await db.exec(`CREATE TRIGGER resource_booking_intake_guard BEFORE INSERT OR UPDATE OF department_id,resource_id,status,is_intake_request ON resource_bookings FOR EACH ROW EXECUTE FUNCTION enforce_resource_intake_request();
      CREATE TRIGGER resource_scheduler_capacity_check BEFORE INSERT OR UPDATE OF department_id,resource_id,starts_at,ends_at,status,quantity,lead_in_minutes,cleanup_minutes ON resource_bookings FOR EACH ROW EXECUTE FUNCTION enforce_resource_scheduler_capacity();`);
    await db.query("INSERT INTO bookable_resources(id,department_id,source_system,source_id) VALUES ($1,$2,'churchtools','3')", [resource, department]);
    await db.query(`INSERT INTO resource_bookings(id,department_id,resource_id,requested_by,purpose,starts_at,ends_at,status)
      VALUES ($1,$2,$3,$1,'Local booking','2099-10-04T16:30:00Z','2099-10-04T17:30:00Z','approved')`, [local, department, resource]);
    const sync = async (...sourceRows) => {
      await db.exec("BEGIN");
      try {
        const count = await syncChurchToolsResourceBookings(db, department, instance, ["3"], normalize(...sourceRows), "2099-10-01", "2099-10-31", "Europe/Zurich");
        await db.exec("COMMIT");
        return count;
      } catch (error) { await db.exec("ROLLBACK"); throw error; }
    };
    assert.equal(await sync(first, recurring), 2);
    const imported = () => db.query("SELECT id,purpose,status FROM resource_bookings WHERE source_system='churchtools' ORDER BY starts_at").then(result => result.rows);
    const initial = await imported();
    assert.equal(initial.length, 2);
    await sync(first, recurring);
    assert.deepEqual(await imported(), initial, "Repeated sync preserves the booking IDs");
    await assert.rejects(() => db.query(`INSERT INTO resource_bookings(id,department_id,resource_id,requested_by,purpose,starts_at,ends_at,status)
      VALUES (gen_random_uuid(),$1,$2,$3,'Conflicting request','2099-10-11T16:30:00Z','2099-10-11T17:30:00Z','requested')`, [department, resource, local]), /conflicts/);
    await sync(row({ title: "Changed", statusId: 1 }, first.booking.calculated.startDate, first.booking.calculated.endDate));
    const updated = await imported();
    assert.deepEqual(updated, [{ ...initial[0], purpose: "Changed", status: "requested" }, { ...initial[1], status: "cancelled" }]);
    assert.equal((await db.query("SELECT status FROM resource_bookings WHERE id=$1", [local])).rows[0].status, "approved");
    await db.query(`INSERT INTO resource_bookings(id,department_id,resource_id,requested_by,purpose,starts_at,ends_at,status)
      VALUES (gen_random_uuid(),$1,$2,$3,'Available again','2099-10-11T16:30:00Z','2099-10-11T17:30:00Z','requested')`, [department, resource, local]);
    const newDepartment = "00000000-0000-4000-8000-000000000004";
    const pausedDepartment = "00000000-0000-4000-8000-000000000005";
    await db.exec("CREATE TABLE churchtools_sync_settings(department_id uuid PRIMARY KEY, enabled boolean, last_sync_attempt_at timestamptz)");
    await db.query("INSERT INTO churchtools_sync_settings VALUES ($1,true,now()),($2,true,now()),($3,false,now())", [department, newDepartment, pausedDepartment]);
    await db.exec(readFileSync(new URL("../migrations/231_schedule_initial_churchtools_booking_sync.sql", import.meta.url), "utf8"));
    const scheduled = await db.query("SELECT department_id FROM churchtools_sync_settings WHERE last_sync_attempt_at IS NULL");
    assert.deepEqual(scheduled.rows, [{ department_id: newDepartment }], "Only enabled locations that have yet to import bookings are scheduled immediately");
    console.log("ChurchTools booking SQL synchronization and capacity checks passed.");
  } finally { await db.close(); }
}
console.log("ChurchTools live booking occurrence normalization passed.");
