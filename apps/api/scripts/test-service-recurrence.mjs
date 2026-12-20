import assert from "node:assert/strict";
import { serviceRecurrenceDates as dates } from "@smart-church/contracts";
assert.deepEqual(dates("2027-01-10", "2027-04-11", "monthly_weekday"), ["2027-01-10","2027-02-14","2027-03-14","2027-04-11"]);
assert.deepEqual(dates("2027-01-31", "2027-05-31", "monthly_weekday"), ["2027-01-31","2027-05-30"]);
assert.deepEqual(dates("2027-01-31", "2027-04-30", "monthly_last"), ["2027-01-31","2027-02-28","2027-03-28","2027-04-25"]);
assert.deepEqual(dates("2027-01-24", "2027-04-30", "monthly_last"), []);
assert.deepEqual(dates("2028-01-31", "2028-03-31", "monthly"), ["2028-01-31","2028-02-29","2028-03-31"]);
assert.deepEqual(dates("2026-12-27", "2027-01-10", "weekly"), ["2026-12-27","2027-01-03","2027-01-10"]);
assert.deepEqual(dates("2026-12-27", "2027-01-10", "biweekly"), ["2026-12-27","2027-01-10"]);
assert.deepEqual(dates("2027-02-29", "2027-05-01", "monthly"), []);
assert.deepEqual(dates("2027-01-01", "2028-01-03", "weekly"), []);
const except = datesToSkip => dates("2027-01-31", "2027-04-30", "monthly_last", datesToSkip);
assert.deepEqual(except(["2027-02-28","2027-04-25"]), ["2027-01-31","2027-03-28"]);
for (const invalid of [["2027-01-31"], ["2027-02-28","2027-02-28"], ["2027-03-21"], ["2027-05-30"]]) {
  assert.deepEqual(except(invalid), []);
}
assert.deepEqual(dates("2027-01-03", "2027-01-17", "weekly", ["2027-01-10"]), ["2027-01-03", "2027-01-17"]);
console.log("PASS service recurrence dates");
