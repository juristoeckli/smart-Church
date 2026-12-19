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
const { appointmentRecurrenceFromDraft, reviewAppointmentSeriesAdjustments, seriesAdjustmentsFromAppointmentTemplate, timingFromAppointmentTemplate } =
  await import("../src/modules/church-calendar/appointment-template-timing.ts");
hooks.deregister();

const timed = { allDay: false, startMinute: 600, durationMinutes: 90, timeZone: "Europe/Zurich", recurrence: null };
const manual = { frequency: "manual", interval: 1 };

const weeklyReview = { ...timed, recurrence: { frequency: "weekly", interval: 1, weekdays: [1], adjustments: { excludedDayOffsets: [7], extraDates: [] } } };
const reviewOn = (template, anchor, changes) => {
  const draft = timingFromAppointmentTemplate(template, anchor);
  const rule = appointmentRecurrenceFromDraft(draft);
  const entries = changes ?? seriesAdjustmentsFromAppointmentTemplate(template, anchor);
  return reviewAppointmentSeriesAdjustments(draft, rule, entries);
};
assert.deepEqual(reviewOn(weeklyReview, "2032-07-12"), { excludedDates: [], extraStarts: [] });
assert.deepEqual(reviewOn(weeklyReview, "2032-07-13"), { excludedDates: ["2032-07-20"], extraStarts: [] });
assert.deepEqual(reviewOn(weeklyReview, "2032-07-13", { excludedDates: ["2032-07-19"] }), { excludedDates: [], extraStarts: [] });

const monthReview = { ...timed, recurrence: { frequency: "monthly", interval: 1, adjustments: { excludedDayOffsets: [59], extraDates: [] } } };
assert.deepEqual(reviewOn(monthReview, "2031-01-31"), { excludedDates: [], extraStarts: [] });
assert.deepEqual(reviewOn(monthReview, "2031-03-31"), { excludedDates: ["2031-05-29"], extraStarts: [] });
assert.deepEqual(reviewOn(monthReview, "2031-03-31", { excludedDates: ["2031-05-31"] }), { excludedDates: [], extraStarts: [] });

const biweeklyReview = { ...timed, recurrence: { frequency: "weekly", interval: 2, weekdays: [1, 3], count: 3 } };
assert.deepEqual(reviewOn(biweeklyReview, "2032-07-12", {
  excludedDates: ["2032-08-02", "2032-07-28", "2032-07-26", "2032-07-14", "2032-07-19"],
  extraDates: [{ startsAt: "2032-07-12T10:00:00", endsAt: "2032-07-12T11:00:00" },
    { startsAt: "2032-07-12T10:01:00", endsAt: "2032-07-12T12:00:00" },
    { startsAt: "2032-07-11T10:00:00", endsAt: "2032-07-11T11:00:00" }],
}), {
  excludedDates: ["2032-08-02", "2032-07-28", "2032-07-19"],
  extraStarts: ["2032-07-12T10:00:00"],
});

const lastThursdayReview = { ...timed, recurrence: { frequency: "monthly_weekday", interval: 1, weekday: 4, weekOfMonth: -1, count: 2 } };
assert.deepEqual(reviewOn(lastThursdayReview, "2032-07-29", {
  excludedDates: ["2032-08-19", "2032-08-26", "2032-09-30", "2032-07-29"],
}), { excludedDates: ["2032-08-19", "2032-09-30"], extraStarts: [] });
const leapReview = { ...timed, recurrence: { frequency: "yearly", interval: 3, count: 3 } };
assert.deepEqual(reviewOn(leapReview, "2088-02-29", {
  excludedDates: ["2136-02-29", "2124-02-29", "2112-02-29", "2100-03-01"],
}), { excludedDates: ["2136-02-29", "2100-03-01"], extraStarts: [] });
const manualReview = { ...timed, recurrence: { ...manual, dateOffsets: [0, 3, 7], endAfterDays: 5, count: 1 } };
assert.deepEqual(reviewOn(manualReview, "2032-07-12", {
  excludedDates: ["2032-07-19", "2032-07-15", "2032-07-12"],
}), { excludedDates: ["2032-07-19", "2032-07-15"], extraStarts: [] });

console.log("Calendar template recurrence review passed.");
