import assert from "node:assert/strict";
import { rotationAbsences } from "../src/rotation-availability.ts";

const morning = { id: "morning", eventDate: "2026-12-24", startTime: "09:00", endTime: "10:00" };
const services = [morning, { ...morning, id: "parallel" }, { ...morning, id: "evening", startTime: "22:00", endTime: "01:00" },
  { ...morning, id: "later", eventDate: "2028-01-01" }, { ...morning, id: "day", isAllDay: true }];
const people = Array.from({ length: 41 }, (_, i) => String(i));
let calls = 0;
globalThis.fetch = async (_, options) => {
  const { dates, contactIds, startTime, endTime, allDay } = JSON.parse(options.body);
  calls++;
  assert.equal(dates.length, 1);
  assert.ok(contactIds.length <= 40);
  if (allDay) assert.equal(startTime, undefined);
  if (startTime === "22:00") assert.equal(endTime, "01:00");
  const conflicts = startTime === "09:00" && dates[0] === morning.eventDate && contactIds.includes("40")
    ? [{ date: dates[0], contactId: "40" }] : [];
  return Response.json({ conflicts, incomplete: false });
};
const result = await rotationAbsences(services, people, "site", "csrf", new AbortController().signal);
assert.equal(calls, 8);
assert.deepEqual(result.absent, new Map([["40", new Set(["morning", "parallel"])]]));
console.log("PASS rotation time windows and contact batching");
