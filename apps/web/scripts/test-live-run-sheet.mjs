import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hooks = registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) {
        return next(specifier.slice(0, -3) + ".ts", context);
      }
      throw error;
    }
  },
});
const { scheduleServicePlan, validServicePlanTiming } = await import("../../../packages/contracts/src/index.ts");
const { scheduledRunSheetProgress, timedRunSheet } = await import("../src/live-run-sheet-schedule.ts");
hooks.deregister();

const overnight = timedRunSheet({
  startTime: "23:30",
  endTime: "00:30",
  timePlan: [
    { title: "Setup", startTime: "23:15", durationMinutes: 30 },
    { title: "Evening", startTime: "23:45", durationMinutes: 30 },
    { title: "After midnight", startTime: "00:10" },
    { title: "Untimed" },
  ],
});
assert.deepEqual(overnight.map(({ item, start, end }) => [item.title, start, end]), [
  ["Setup", 1395, 1425],
  ["Evening", 1425, 1450],
  ["After midnight", 1450, 1470],
]);
assert.equal(scheduledRunSheetProgress(overnight, 1445).current?.item.title, "Evening");
assert.equal(scheduledRunSheetProgress(overnight, 1445).next?.item.title, "After midnight");
assert.equal(scheduledRunSheetProgress(overnight, 1460).minutesLeft, 10);
assert.equal(scheduledRunSheetProgress(overnight, 1470).current, undefined);

const daytime = timedRunSheet({
  startTime: "09:00",
  endTime: "10:00",
  timePlan: [{ title: "First", startTime: "09:00" }, { title: "Second", startTime: "09:30" }],
});
assert.equal(scheduledRunSheetProgress(daytime, 570).current?.item.title, "Second");
assert.equal(scheduledRunSheetProgress(daytime, 590).minutesLeft, 10);
const anchoredPlan = [
  { title: "Rehearsal", timing: "before-service", durationMinutes: 30 },
  { title: "Doors", timing: "before-service", durationMinutes: 10 },
  { title: "Welcome", timing: "service", durationMinutes: 15 },
  { title: "Closing", timing: "service" },
];
assert.deepEqual(scheduleServicePlan(anchoredPlan, "00:10")?.map(({ startMinute, startTime, dayOffset }) => [startMinute, startTime, dayOffset]), [
  [-30, "23:30", -1], [0, "00:00", 0], [10, "00:10", 0], [25, "00:25", 0],
]);
assert.deepEqual(scheduleServicePlan(anchoredPlan.slice(1), "12:00")?.map(item => item.startTime), ["11:50", "12:00", "12:15"]);
assert.deepEqual(scheduleServicePlan(anchoredPlan.slice(0, 2), "10:00")?.map(item => item.startTime), ["09:20", "09:50"]);
assert.equal(scheduleServicePlan([{ ...anchoredPlan[0], sourceOffsetMinutes: -41 }, ...anchoredPlan.slice(1)], "00:10")?.[0].startMinute, -31);
assert.deepEqual(scheduleServicePlan([
  { title: "Before", timing: "before-service", durationMinutes: 10, sourceOffsetMinutes: -25 },
  { title: "Opening", timing: "service", durationMinutes: 10, sourceOffsetMinutes: 5 },
  { title: "Following", timing: "service" },
], "10:00")?.map(item => item.startTime), ["09:35", "10:05", "10:15"]);
assert.equal(scheduleServicePlan([{ title: "Manual", startTime: "10:00" }], "09:00"), null);
assert.equal(validServicePlanTiming([anchoredPlan[2], anchoredPlan[0]]), false);
assert.equal(validServicePlanTiming([{ title: "Wrong", sourceOffsetMinutes: 0 }]), false);

const anchoredLive = timedRunSheet({ startTime: "00:10", endTime: "01:00", timePlan: anchoredPlan });
assert.deepEqual(anchoredLive.map(({ start, end, dayOffset }) => [start, end, dayOffset]), [
  [-30, 0, -1], [0, 10, 0], [10, 25, 0], [25, 25, 0],
]);
assert.equal(scheduledRunSheetProgress(anchoredLive, -10).current?.item.title, "Rehearsal");
assert.deepEqual(timedRunSheet({ startTime: "00:00", isAllDay: true, timePlan: [{ ...anchoredPlan[0], startTime: "23:30" }] }), []);
const afterMidnight = timedRunSheet({ startTime: "23:50", timePlan: anchoredPlan.slice(2) });
assert.deepEqual(afterMidnight.map(({ start, dayOffset }) => [start, dayOffset]), [[1430, 0], [1445, 1]]);
const exactGap = timedRunSheet({ startTime: "10:00", timePlan: [
  { title: "Heading", timing: "service", sourceOffsetMinutes: 0 },
  { title: "Opening", timing: "service", sourceOffsetMinutes: 10, durationMinutes: 5 },
  { title: "Next", timing: "service", durationMinutes: 10 },
] });
assert.deepEqual(exactGap.map(({ start, end }) => [start, end]), [[600, 600], [610, 615], [615, 625]]);
assert.equal(scheduledRunSheetProgress(exactGap, 605).current, undefined);

console.log("Scheduled run sheets follow the correct day boundary and item order.");
