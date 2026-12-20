import assert from "node:assert/strict";
import { matchesSeriesPreview, seriesStaffingTargets } from "../src/service-series-staffing.ts";
import { lastDutyDates, seriesDutyRosters, serviceRecurrenceDates as dates } from "@smart-church/contracts";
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
const move = (moves, excluded = []) => dates("2027-01-03","2027-01-17","weekly",excluded,moves);
const reschedule = (from, to) => ({ from, to });
const shifted = reschedule("2027-01-10", "2027-01-20");
assert.deepEqual(move([shifted]), ["2027-01-03","2027-01-17","2027-01-20"]);
assert.deepEqual(move([reschedule("2027-01-10", "2027-01-17")], ["2027-01-17"]), ["2027-01-03","2027-01-17"]);
assert.deepEqual(move([shifted], ["2027-01-10"]), []);
assert.deepEqual(move([shifted, shifted]), []);
for (const target of ["2027-01-03","2027-01-17","2027-02-29","2028-01-05","2027-01-01"]) {
  assert.deepEqual(move([reschedule("2027-01-10", target)]), []);
}
for (const from of ["2027-01-03", "2027-01-11"]) assert.deepEqual(move([reschedule(from, "2027-01-08")]), []);
const original = [{ contactId: "abc", name: "Audio", qualificationIds: ["trained"] }, { contactId: "abc", name: "Band" }];
const vacancy = { date: "2027-01-10", positionIndex: 0, contactId: "ABC" };
const roster = exceptions => seriesDutyRosters(["2027-01-03","2027-01-10"], original, exceptions);
const plans = roster([vacancy]);
assert.deepEqual(plans.get("2027-01-10"), [{ name: "Audio", qualificationIds: ["trained"] }, original[1]]);
assert.deepEqual(plans.get("2027-01-03"), original);
assert.deepEqual(lastDutyDates(plans), ["2027-01-03","2027-01-10"]);
assert.deepEqual(lastDutyDates(new Map([...plans].reverse())), ["2027-01-03","2027-01-10"]);
const neverAssigned = roster([vacancy, {...vacancy, date:"2027-01-03"}]);
assert.equal(lastDutyDates(neverAssigned)[0], undefined);
assert.equal(lastDutyDates(neverAssigned)[1], "2027-01-10");
assert.equal(original[0].contactId, "abc");
assert.equal(roster([vacancy,vacancy]), null);
for (const change of [{date:"2027-01-12"}, {positionIndex:2}, {contactId:"wrong"}]) assert.equal(roster([{...vacancy,...change}]),null);
const series = ["2027-01-03", "2027-01-10", "2027-01-17"].map((event_date, id) => ({id: String(id), event_date}));
const locked = series.map(row => ({ ...row, start_time: "10:00:00", roster_revision: "123.000001" }));
const preview = { seriesId: "original", dates: series.map(row => ({ id: row.id, eventDate: row.event_date, startTime: "10:00" })) };
assert.ok(matchesSeriesPreview(preview, "original", locked));
assert.ok(!matchesSeriesPreview(preview, "split", locked));
const reviewed = { ...preview, dates: preview.dates.map(date => ({ ...date, rosterRevision: "123.000001" })) };
assert.ok(matchesSeriesPreview(reviewed, "original", locked));
for (const index of [0, 1, 2]) {
  const changed = locked.map((row, i) => i === index ? { ...row, roster_revision: "123.000002" } : row);
  assert.ok(!matchesSeriesPreview(reviewed, "original", changed));
}
for (const changed of [locked.slice(1), [...locked, locked[0]], [...locked].reverse(),
  ...[{ id: "different" }, { event_date: "2027-01-05" }, { start_time: "10:15:00" }].map(change =>
    [{ ...locked[0], ...change }, ...locked.slice(1)])]) {
  assert.ok(!matchesSeriesPreview(preview, "original", changed));
}
const keep = seriesStaffingTargets(series, series[1], "selected", 86400000);
assert.deepEqual(keep.targets, [series[1]]);
assert.equal(keep.requiredThrough, "2027-01-11");
assert.deepEqual(keep.recheck.map(entry => entry.date), ["2027-01-04", "2027-01-18"]);
const following = seriesStaffingTargets(series.slice(1), series[1], "selected", 0);
assert.deepEqual(following.targets, [series[1]]);
assert.deepEqual(following.recheck, []);
const replace = seriesStaffingTargets(series, series[1], "replace", 0);
assert.deepEqual(replace.targets, series);
assert.equal(replace.requiredThrough, "2027-01-17");
console.log("PASS service recurrence dates and per-date rosters");
