import assert from "node:assert/strict";
import { calendarLinksForService } from "../src/modules/church-calendar/service-event-calendar-index.ts";

import { bookingCoverage } from "../src/modules/church-calendar/booking-choices.ts";

const reservation = { starts_at: new Date("2026-12-06T09:00Z"), ends_at: new Date("2026-12-06T11:00Z") };
const coverage = (start, end) => bookingCoverage(reservation, { startsAtUtc: start, endsAtUtc: end });
assert.equal(coverage("2026-12-06T10:00+01:00","2026-12-06T12:00+01:00"),"full");
assert.equal(coverage("2026-12-06T10:00Z","2026-12-06T10:30Z"),"full");
assert.equal(coverage("2026-12-13T09:00Z","2026-12-13T11:00Z"),"outside");
assert.equal(coverage("2026-12-06T08:00Z","2026-12-06T09:00Z"),"outside");
assert.equal(coverage("2026-12-06T08:00Z","2026-12-06T09:30Z"),"partial");
assert.equal(coverage("2026-12-06T10:00Z","2026-12-06T11:30Z"),"partial");
assert.equal(coverage("2026-12-06T11:00Z","2026-12-06T11:00Z"),"outside");
assert.equal(coverage("2026-12-06T09:00Z","2026-12-06T09:00Z"),"full");
assert.equal(bookingCoverage(reservation,null),"unknown");
console.log("PASS series booking coverage, partial overlaps, boundaries and moved dates");

const base = { appointmentId: "repeat", calendarName: "Services", title: "Sunday", originalStartAt: "2026-12-06T10:00:00",
  overrideStart: "2026-12-13T11:15", allDay: false, internalNote: "private" };
const rows = calendarLinksForService([base,
  { ...base, originalStartAt: "2026-12-13T10:00:00", overrideStart: null, signupGroup: { id:"1", name:"Team" } },
  { ...base, originalStartAt: "2026-12-20T00:00:00", overrideStart: "2026-12-13T00:00:00", allDay: true },
  { ...base, originalStartAt: "2026-12-27T09:30:00", overrideStart: "bad" },
]);
assert.deepEqual(rows.map(item => [item.date, item.time]), [
  ["2026-12-13", ""], ["2026-12-13", "10:00"], ["2026-12-13", "11:15"], ["2026-12-27", "09:30"],
]);
assert.equal(rows[2].originalStartAt, base.originalStartAt);
assert.deepEqual(rows[1].signupGroup, { id:"1", name:"Team" });
assert.ok(rows.every(item => !("internalNote" in item) && !("publicSignup" in item)));
console.log("PASS moved calendar links, all-day ordering, missing overrides and signup visibility");
