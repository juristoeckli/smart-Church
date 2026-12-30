import assert from "node:assert/strict";
import { schedulePeriod, shiftScheduleRange, withinScheduleRange } from "../src/event-date-range.ts";

assert.deepEqual(schedulePeriod("2027-01-03", "sunday"), { from:"2027-01-03", to:"2027-01-03" });
assert.deepEqual(schedulePeriod("2026-12-31", "sunday"), { from:"2027-01-03", to:"2027-01-03" });
for (const [today, period, from, to] of [
  ["2027-01-03", "nextWeek", "2027-01-04", "2027-01-10"],
  ["2026-12-28", "nextWeek", "2027-01-04", "2027-01-10"],
  ["2028-02-28", "next28", "2028-02-28", "2028-03-26"],
  ["2027-01-03", "week", "2026-12-28", "2027-01-03"],
  ["2026-03-29", "week", "2026-03-23", "2026-03-29"],
  ["2028-03-31", "previousMonth", "2028-02-01", "2028-02-29"],
  ["2028-01-01", "previousMonth", "2027-12-01", "2027-12-31"],
  ["2028-02-29", "month", "2028-02-01", "2028-02-29"],
  ["2027-12-31", "nextMonth", "2028-01-01", "2028-01-31"],
  ["2027-01-31", "nextMonth", "2027-02-01", "2027-02-28"],
]) {
  const range = schedulePeriod(today, period);
  assert.deepEqual(range, { from, to });
  assert.ok(withinScheduleRange(from, range) && withinScheduleRange(to, range));
  assert.ok(!withinScheduleRange(from, { from: to, to: from }));
  assert.ok(withinScheduleRange(to, { from, to: "" }));
  assert.ok(withinScheduleRange(from, { from: "", to }));
}
const weekend = { from:"2027-12-31", to:"2028-01-02" };
assert.deepEqual(shiftScheduleRange(weekend, 1), { from:"2028-01-03", to:"2028-01-05" });
assert.deepEqual(shiftScheduleRange(shiftScheduleRange(weekend, 1), -1), weekend);
assert.deepEqual(shiftScheduleRange({from:"2028-02-28",to:"2028-02-28"},1), {from:"2028-02-29",to:"2028-02-29"});
assert.deepEqual(shiftScheduleRange(schedulePeriod("2026-03-29","sunday"), -1, true), {from:"2026-03-22",to:"2026-03-22"});
for (const from of ["", "2027-02-29", "2028-01-03"]) assert.equal(shiftScheduleRange({...weekend, from},1),null);
assert.equal(shiftScheduleRange({from:"0001-01-01",to:"0001-01-02"},-1),null);
assert.equal(shiftScheduleRange({from:"9999-12-31",to:"9999-12-31"},1),null);
console.log("PASS inclusive roster dates, Monday weeks, leap years, month and year boundaries");
