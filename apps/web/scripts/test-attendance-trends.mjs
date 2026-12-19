import assert from "node:assert/strict";
import { attendanceTrends } from "../src/attendance-trends.ts";
const record = (date, adults, children = 0) => ({ eventDate: date, attendanceRecordedAt: date, attendanceAdults: adults, attendanceChildren: children });
const current = [record("2024-02-29", 24, 6), record("2024-02-01", 0), record("2024-01-01", 60),
  { eventDate: "2024-02-20", attendanceAdults: 1000 }];
const prior = [record("2023-02-28", 10), record("2023-01-01", 0), record("2023-03-01", 20)];
const { total, months } = attendanceTrends(current, prior);
assert.deepEqual(total.now, { count: 3, adults: 84, children: 6, visits: 90, average: 30 });
assert.equal(total.change, 2);
assert.deepEqual(months.map(row => [row.month, row.now.average, row.prior.average, row.change]), [
  ["2024-03", null, 20, null], ["2024-02", 15, 10, 0.5], ["2024-01", 60, 0, null],
]);
assert.equal(attendanceTrends([record("2024-01-01", 0)], [record("2023-01-01", 1)]).total.change, -1);
assert.equal(attendanceTrends(current, null).total.change, null);
console.log("PASS weighted averages, prior-only months, leap day, zero and missing attendance");
