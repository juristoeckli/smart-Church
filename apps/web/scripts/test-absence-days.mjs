import assert from "node:assert/strict";
import { absenceDayLabels, absenceDay, addAbsenceDays } from "../src/modules/event-absences/absence-days.ts";

const time = new Intl.DateTimeFormat("en", { timeZone: "Europe/Zurich", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const day = "2027-01-03";
const timed = (start, end, date = day) => ({ startsOn: date, endsOn: date, startsAtUtc: date + "T" + start + "Z", endsAtUtc: date + "T" + end + "Z" });
const labels = (rows, date = day) => absenceDayLabels(rows, date, time, "Away");
const rows = [timed("09:00","10:00"), timed("08:00","09:30"), timed("10:00","11:00"), timed("13:00","14:00")];
const original = structuredClone(rows);
assert.deepEqual(labels(rows), ["09:00–12:00", "14:00–15:00"]);
assert.deepEqual(rows, original);
assert.deepEqual(labels([...rows, {startsOn:day, endsOn:day}]), ["Away"]);
assert.deepEqual(labels([timed("22:00","23:00")]), ["23:00–24:00"]);
const overnight = { ...timed("22:30","23:30"), endsOn: "2027-01-04" };
assert.deepEqual(labels([overnight]), ["23:30–24:00"]);
assert.deepEqual(labels([overnight], overnight.endsOn), ["00:00–00:30"]);
const fallback = "2026-10-25";
const repeated = labels([timed("00:15","00:45",fallback),timed("01:15","01:45",fallback)],fallback);
assert.equal(repeated.length, 2);
assert.notEqual(repeated[0], repeated[1]);
console.log("PASS merged absences, gaps, midnight and repeated autumn hour");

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
