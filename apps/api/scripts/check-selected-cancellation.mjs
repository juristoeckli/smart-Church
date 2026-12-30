import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { lockSelectedCancellations, matchesCancellationReview } from "../src/event-selected-cancellation.ts";

export async function checkSelectedCancellation(db) {
  const department = randomUUID();
  const events = ["First", "Second", "Third"].map(title => ({
    id: randomUUID(), title, eventDate: "2027-04-09", startTime: "09:15",
  }));
  const [a,b,c] = events;
  await db.query("BEGIN");
  try {
    await db.query(`CREATE TEMP TABLE service_events(id uuid, department_id uuid, title text,
      event_date date, start_time time, source_system text, cancelled_at timestamptz, updated_at timestamptz DEFAULT now())`);
    for (const row of events) await db.query("INSERT INTO service_events VALUES ($1,$2,$3,$4,$5,NULL,NULL)",
      [row.id, department, row.title, row.eventDate, row.startTime]);
    await db.query("CREATE TEMP TABLE event_registrations(event_id uuid, status text)");
    const lock = rows => lockSelectedCancellations(db, department, a.id, rows);
    assert.deepEqual(await lock([b,a]), [a.id,b.id].sort());
    const counts = [{...a,registrationCount:0},{...b,registrationCount:1}];
    await db.query("INSERT INTO event_registrations VALUES ($1,'waitlisted'),($2,'registered'),($3,'registered')",[a.id,b.id,c.id]);
    assert.deepEqual(await lock(counts), [a.id,b.id].sort());
    const withWaiting = counts.map((item,i) => ({...item,registrationWaitlistCount:i===0 ? 1 : 0}));
    assert.deepEqual(await lock(withWaiting), [a.id,b.id].sort());
    await db.query("INSERT INTO event_registrations VALUES ($1,'waitlisted')",[b.id]);
    assert.equal(await lock(withWaiting), null, "waiting list changed with registered count unchanged");
    assert.deepEqual(await lock(counts), [a.id,b.id].sort(), "legacy active-only review remains supported");
    await db.query("UPDATE event_registrations SET status='registered' WHERE event_id=$1",[a.id]);
    assert.equal(await lock(counts), null, "new registration blocks the whole selection");
    await db.query("UPDATE event_registrations SET status='cancelled'");
    assert.equal(await lock(counts), null, "withdrawal also requires fresh review");
    const { rows: reviewed } = await db.query(`SELECT id,title,event_date::text AS "eventDate",
      left(start_time::text,5) AS "startTime", extract(epoch FROM updated_at)::text AS "rosterRevision"
      FROM service_events WHERE id IN ($1,$2)`, [a.id,b.id]);
    const locked = reviewed.map(row => ({ id: row.id, roster_revision: row.rosterRevision, cancelled_at: null }));
    assert.ok(matchesCancellationReview(reviewed, [...locked].reverse()));
    assert.ok(matchesCancellationReview(reviewed, [...locked, { id: c.id, cancelled_at: new Date() }]));
    assert.ok(!matchesCancellationReview(reviewed, [...locked, { id: c.id, cancelled_at: null }]));
    assert.ok(!matchesCancellationReview(reviewed, locked.slice(1)));
    assert.ok(!matchesCancellationReview([reviewed[0], reviewed[0]], locked));
    assert.ok(!matchesCancellationReview(reviewed, [{ ...locked[0], roster_revision: "changed" }, locked[1]]));
    assert.deepEqual(await lock(reviewed), [a.id,b.id].sort());
    await db.query("UPDATE service_events SET updated_at=updated_at+interval '1 microsecond' WHERE id=$1", [b.id]);
    assert.equal(await lock(reviewed), null);
    for (const selection of [undefined, [a], [b,c], [a,a], [a,{...a,id:a.id.toUpperCase()}],
      [a,{...b,title:"Changed"}], [a,{...b,startTime:"08:00"}], [a,{...b,eventDate:"2027-04-10"}],
      [a,{...b,id:randomUUID()}]]) assert.equal(await lock(selection), null);
    for (const clause of ["source_system='churchtools'", "cancelled_at=now()", "department_id=gen_random_uuid()"]) {
      await db.query("SAVEPOINT rejection");
      await db.query("UPDATE service_events SET " + clause + " WHERE id=$1", [b.id]);
      assert.equal(await lock([a,b]), null);
      await db.query("ROLLBACK TO rejection");
    }
    console.log("PASS selected cancellation scope, sorted IDs, stale data, duplicate, foreign and protected events");
  } finally {
    await db.query("ROLLBACK");
  }
}
