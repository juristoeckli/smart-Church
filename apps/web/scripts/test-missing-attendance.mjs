import assert from "node:assert/strict";
import { missingAttendance } from "../src/missing-attendance.ts";
const day = "2026-12-31";
const events = [
  { title: "Old", eventDate: "2026-10-10" },
  { title: "Late", startTime: "21:00" },
  { title: "Early", startTime: "08:00" },
  { title: "Today", eventDate: "2027-01-01" },
  { title: "Future", eventDate: "2027-01-02" },
  { title: "Cancelled", cancelledAt: day },
  { title: "Imported", importedFrom: "churchtools" },
  { title: "Zero", attendanceRecordedAt: day, attendanceAdults: 0, attendanceChildren: 0 },
].map(event => ({ eventDate: day, ...event }));
const result = (from = "", to = "") => missingAttendance(events, "2027-01-01", from, to).map(event => event.title);
assert.deepEqual(result(), ["Late", "Early", "Old"]);
assert.deepEqual(result(day, day), ["Late", "Early"]);
assert.deepEqual(result("", "2026-10-10"), ["Old"]);
assert.deepEqual(result(day, "2026-10-10"), []);
assert.equal(events[0].title, "Old");
console.log("PASS missing attendance exclusions, zero reports, dates and order");
