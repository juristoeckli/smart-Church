import assert from "node:assert/strict";
import { absenceDay, addAbsenceDays } from "../src/modules/event-absences/absence-days.ts";

const midnight = new Date("2026-12-31T23:00:00Z");
assert.equal(absenceDay("Europe/Zurich", midnight), "2027-01-01");
assert.equal(absenceDay("America/New_York", midnight), "2026-12-31");
assert.equal(absenceDay("America/Los_Angeles", new Date("2026-01-01T01:00:00Z")), "2025-12-31");
for (const [start, expected] of [["2026-03-29", "2026-03-30"], ["2026-10-25", "2026-10-26"], ["2028-02-28", "2028-02-29"]]) {
  assert.equal(addAbsenceDays(start, 1), expected);
  assert.equal(addAbsenceDays(expected, -1), start);
}
assert.equal(addAbsenceDays("2026-09-01", 60), "2026-10-31");
console.log("PASS location date, year boundary, DST, leap day and conflict window.");
