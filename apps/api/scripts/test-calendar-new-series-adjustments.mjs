import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hook = registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) {
    if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) {
      return next(specifier.slice(0, -3) + ".ts", context);
    }
    throw error;
  }
} });
const { normalizeNewCalendarSeriesAdjustments: normalize } = await import("../src/modules/church-calendar/new-series-adjustments.ts");
const { countedCalendarOccurrenceStarts } = await import("../src/modules/church-calendar/counted-occurrences.ts");
const { firstAssignedAppointmentOccurrence } = await import("../src/modules/church-calendar/appointment-created-for-you.ts");
const { localDateTime, occurrenceStarts } = await import("../src/calendar-occurrences.ts");
hook.deregister();

const series = {
  startsAt: "2027-01-05T14:20:30", endsAt: "2027-01-05T16:20:30",
  recurrence: { frequency: "daily", interval: 2, count: 5 },
};
const apply = (adjustments, input = series, zone = "Europe/Zurich") => normalize(adjustments, input, zone);
const extra = (date, starts = "19:00", ends = "20:00") => ({ startsAt: date + "T" + starts, endsAt: date + "T" + ends });
assert.deepEqual(apply(undefined, { ...series, recurrence: null }), { excludedStarts: [], extraDates: [] });
assert.match(apply({}, { ...series, recurrence: null }), /repeating appointment/);
assert.deepEqual(apply({
  excludedDates: ["2027-01-13", "2027-01-05"],
  extraDates: [extra("2028-03-02"), extra("2026-12-01"), extra("2027-01-05")],
}), {
  excludedStarts: ["2027-01-05T14:20:30", "2027-01-13T14:20:30"],
  extraDates: [extra("2026-12-01", "19:00:00", "20:00:00"),
    extra("2027-01-05", "19:00:00", "20:00:00"), extra("2028-03-02", "19:00:00", "20:00:00")],
});
for (const date of ["2027-01-06", "2027-01-15"]) assert.match(apply({ excludedDates: [date] }), /regular occurrences/);
for (const date of ["2027-02-29", "2027-13-01", "2027-01-05\n"]) assert.match(apply({ excludedDates: [date] }), /valid skipped dates/);
assert.match(apply({ excludedDates: ["2027-01-05", "2027-01-05"] }), /once/);
assert.match(apply({ excludedDates: Array(101).fill("2027-01-05") }), /up to 100/);
assert.match(apply({ extraDates: Array(101).fill(extra("2027-01-05")) }), /up to 100/);
assert.match(apply({ extraDates: [extra("2027-01-07", "14:20:30")] }), /different start/);
assert.match(apply({ excludedDates: ["2027-01-07"], extraDates: [extra("2027-01-07", "14:20:30")] }), /distinct occurrence/);
assert.match(apply({ extraDates: [extra("2027-01-05"), extra("2027-01-05", "19:00:00")] }), /distinct occurrence/);
assert.match(apply({ extraDates: [extra("2027-02-30")] }), /valid start and end/);
assert.match(apply({ extraDates: [extra("2027-01-05", "21:00", "20:00")] }), /valid start and end/);
assert.match(apply({ extraDates: [extra("2027-03-28", "02:30", "03:45")] }), /time zone/);
assert.match(apply({ extraDates: [extra("2027-03-28", "01:30", "02:45")] }), /time zone/);
assert.deepEqual(apply({ extraDates: [extra("2027-10-31", "02:30", "03:45")] }).extraDates,
  [extra("2027-10-31", "02:30:00", "03:45:00")]);
assert.deepEqual(apply({ extraDates: [extra("2027-03-28", "00:00", "00:00")] }, { ...series, allDay: true }).extraDates,
  [extra("2027-03-28", "00:00:00", "00:00:00")]);

const assertSkip = (startsAt, recurrence, date, valid) => {
  const got = apply({ excludedDates: [date] }, { ...series, startsAt, recurrence });
  if (valid) assert.deepEqual(got.excludedStarts, [date + startsAt.slice(10)]);
  else assert.match(got, /regular occurrences/);
};
assertSkip("2027-01-05T08:30:00", { frequency: "weekly", weekdays: [1, 3], count: 2 }, "2027-01-11", true);
assertSkip("2027-01-05T08:30:00", { frequency: "weekly", weekdays: [1, 3], count: 2 }, "2027-01-13", false);
assertSkip("2028-01-31T08:15:00", { frequency: "monthly", count: 3 }, "2028-05-31", true);
assertSkip("2028-01-31T08:15:00", { frequency: "monthly", count: 3 }, "2028-07-31", false);
assertSkip("2027-01-29T08:30:00", { frequency: "monthly_weekday", weekday: 5, weekOfMonth: -1, count: 2 }, "2027-02-26", true);
assertSkip("2000-02-29T08:30:00", { frequency: "yearly", count: 6 }, "2020-02-29", true);
assertSkip("2000-02-29T08:30:00", { frequency: "yearly", count: 6 }, "2024-02-29", false);
assertSkip("2027-01-05T08:30:00", { frequency: "manual", dates: ["2027-01-07", "2027-01-12", "2027-01-17"], count: 2 }, "2027-01-12", true);
assertSkip("2027-01-05T08:30:00", { frequency: "manual", dates: ["2027-01-07", "2027-01-12", "2027-01-17"], count: 2 }, "2027-01-17", false);
assertSkip("2027-01-05T08:30:00", { frequency: "daily", endsOn: "2027-01-07" }, "2027-01-07", true);
assertSkip("2027-01-05T08:30:00", { frequency: "daily", endsOn: "2027-01-07" }, "2027-01-08", false);
assert.match(apply({}, { ...series, recurrence: { frequency: "daily", endsOn: "2027-02-29" } }), /valid recurrence dates/);
assert.match(apply({}, { ...series, recurrence: { frequency: "manual", dates: ["2027-02-29"] } }), /valid recurrence dates/);

const recurringExamples = [
  { starts_at: "2027-01-05T08:30:00", recurrence: { frequency: "weekly", weekdays: [1, 3], count: 12, interval: 2 } },
  { starts_at: "2028-01-31T08:15:00", recurrence: { frequency: "monthly", count: 15, interval: 2 } },
  { starts_at: "2027-01-29T08:30:00", recurrence: { frequency: "monthly_weekday", weekday: 5, weekOfMonth: -1, count: 8 } },
  { starts_at: "2000-02-29T08:30:00", recurrence: { frequency: "yearly", count: 6 } },
];
for (const tested of recurringExamples) {
  assert.deepEqual(countedCalendarOccurrenceStarts(tested, "2029-01-01T23:59:59"),
    occurrenceStarts(tested, tested.starts_at, "2029-01-01T23:59:59").map(localDateTime));
}
const firstAssigned = (input, adjustments) => firstAssignedAppointmentOccurrence({ ...input, ...apply(adjustments, input) });
assert.equal(firstAssigned({ ...series, recurrence: null }), "2027-01-05T14:20:30");
assert.equal(firstAssigned(series, { excludedDates: ["2027-01-05", "2027-01-07"] }), "2027-01-09T14:20:30");
assert.equal(firstAssigned(series, { excludedDates: ["2027-01-05"], extraDates: [extra("2027-01-06")] }), "2027-01-06T19:00:00");
assert.equal(firstAssigned({ ...series, recurrence: { frequency: "manual", dates: ["2027-01-06", "2027-01-10"], count: 1 } },
  { excludedDates: ["2027-01-06"] }), null);
assert.equal(firstAssigned({ ...series, recurrence: { frequency: "weekly", weekdays: [3] } }), "2027-01-06T14:20:30");

console.log("Calendar initial series adjustment and assignment occurrence validation passed.");
