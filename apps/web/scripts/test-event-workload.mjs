import assert from "node:assert/strict";
import { scheduledDutyTime, consecutiveDutyDays, consecutiveDutyWeeks, buildWorkload, previousVolunteers, workloadEvents, workloadEventCount, workloadShare } from "../src/event-workload.ts";

const shift = (id, startTime, endTime, eventDate = "2026-03-29") => ({ id, eventDate, startTime, endTime });
const time = scheduledDutyTime([
  shift("next", "00:30", "02:00", "2026-03-30"), shift("night", "23:30", "01:00"),
  shift("night", "23:30", "01:00"), shift("nested", "23:40", "23:45"),
  shift("second", "09:00:00", "10:15:00"), shift("open", "09:00"), shift("open", "09:00"),
  shift("zero", "10:00", "10:00"), { ...shift("day", "09:00", "17:00"), isAllDay: true },
  { ...shift("cancelled", "10:00", "20:00"), cancelledAt: "2026-03-20" },
]);
assert.equal(time.minutes, 225);
assert.equal(time.overlapMinutes, 35);
assert.deepEqual(time.weeks.map(w => w.overlapMinutes), [5,30]);
const sunday = scheduledDutyTime([
  shift("early","22:00","01:00"), shift("late","23:15","02:00"), shift("third","23:45","00:15"),
]);
assert.deepEqual(sunday.weeks.map(w=>w.overlapMinutes), [45,60]);
assert.equal(sunday.overlapMinutes,105);
assert.deepEqual([...time.overlapEvents].sort(), ["nested", "next", "night"]);
const triple = scheduledDutyTime([
  shift("a","08:00","10:00"), shift("b","08:30","09:30"), shift("c","09:00","11:00"),
  shift("d","11:00","12:00"), shift("e","11:20","11:30"),
]);
assert.equal(triple.overlapMinutes, 100);
assert.deepEqual([...triple.overlapEvents].sort(), ["a","b","c","d","e"]);
assert.equal(scheduledDutyTime([shift("a","08:00","09:00"),shift("b","09:00","10:00")]).overlapMinutes,0);
assert.deepEqual(time.weeks.map(w => [w.monday, w.sunday, w.minutes, [...w.events]]), [
  ["2026-03-23", "2026-03-29", 105, ["second", "night", "nested"]],
  ["2026-03-30", "2026-04-05", 120, ["night", "next"]],
]);
assert.equal(scheduledDutyTime([shift("midnight", "23:00", "00:00")]).weeks.length, 1);
assert.deepEqual([...time.unknown], ["open", "zero", "day"]);
assert.equal(time.known.size, 4);
const dayRun = consecutiveDutyDays(["2027-01-01","2026-03-29","2026-12-31","2026-03-30","2026-12-31"]);
assert.equal(dayRun.count, 2);
assert.deepEqual([...dayRun.dates], ["2026-12-31", "2027-01-01"]);
assert.equal(consecutiveDutyDays([]).count, 0);
const stretch = consecutiveDutyWeeks(["2026-01-12", "2025-12-28", "2026-01-19", "2026-01-18", "2025-12-29", "2026-01-12"]);
assert.equal(stretch.count, 2);
assert.deepEqual([...stretch.dates].sort(), ["2026-01-12", "2026-01-18", "2026-01-19"]);
assert.equal(consecutiveDutyWeeks(["2026-03-29", "2026-03-30"]).count, 2);
assert.equal(consecutiveDutyWeeks([]).count, 0);
const contacts = [{ id: "a", firstName: "Sam", lastName: "Jones" }];
const timedDuty = (id, start, end, responseStatus = "pending") => ({
  ...shift(id, start, end), title:id, positions:[{name:"Audio",contactId:"a",responseStatus}]
});
const [split] = buildWorkload([
  timedDuty("first","09:00","10:00","accepted"), timedDuty("next","10:00","11:00","accepted"),
  timedDuty("covered","09:30","10:30"), timedDuty("later","12:00","13:00","accepted"),
  timedDuty("bridge","10:30","12:30"), timedDuty("extra","11:15","11:45"),
  timedDuty("decline","13:00","15:00","declined"), timedDuty("unknown","08:00"),
], contacts, () => true, {query:"", status:"", fromDate:"", toDate:""});
assert.deepEqual([...split.additionalEvents], ["bridge","extra"]);
assert.equal(split.confirmedMinutes,180);
assert.equal(split.time.minutes - split.confirmedMinutes,60);
const prior = { id: "past", eventDate: "2025-02-02", positions: [
  { name: "Audio", contactId: "a", sourceResponseStatus: "accepted" },
  { name: "Audio", contactId: "b", responseStatus: "accepted" },
  { name: "Audio", contactId: "c", responseStatus: "accepted", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Audio", guestAssigneeName: "Guest", responseStatus: "accepted" },
] };
const open = { id: "next", eventDate: "2026-03-01", positions: [{name: "Audio"}] };
const candidates = (selection, query = "", fromDate = "") => previousVolunteers([
  prior, { ...prior, eventDate: "2025-05-01" }, { ...prior, cancelledAt: "x", eventDate: "2025-06-01" },
  { ...prior, eventDate: "2027-01-01" },
], selection, [...contacts, { id: "b", archivedAt: "x" }, { id: "c", firstName: "Private" }],
  role => role.name === "Audio", "2026-01-01", { query, fromDate, toDate: "" });
assert.deepEqual(candidates([open], "sam").map(person => [person.id, person.last.event.eventDate]), [["a", "2025-05-01"]]);
assert.equal(candidates([open])[0].daysSince, 245);
const future = [{ ...open, id: "past-date", eventDate: "2025-12-31" }, { ...open, importedFrom: "churchtools" },
  { ...open, id: "cancel", cancelledAt: "x" }, { ...open, id: "available", positions: [
    { name: "Audio", guestAssigneeName: "Guest" }, { name: "Audio", category: "Other" },
    { name: "Audio", churchToolsManaged: true }, { name: "Audio" }, { name: "Audio", canEditAssignment: false },
  ] }];
assert.deepEqual(candidates(future)[0].vacancies.map(({ event, index }) => [event.id, index]), [["available", 3]]);
const sameDay = previousVolunteers(["19:00", "09:00"].map(startTime => ({
  ...prior, id: startTime, eventDate: "2026-03-28", startTime,
})), [open], contacts, () => true, "2026-03-30", { query: "", fromDate: "", toDate: "" });
assert.equal(sameDay[0].last.event.startTime, "19:00");
assert.equal(sameDay[0].daysSince, 2);
assert.deepEqual(candidates([open], "video"), []);
assert.deepEqual(candidates([open], "", "2026-04-01"), []);
for (const responseStatus of ["accepted", "declined", "pending"]) {
  assert.deepEqual(candidates([{ ...open, positions: [{ name: "Audio", contactId: "a", responseStatus }] }]), []);
}
const event = { id: "first", eventDate: "2026-11-29", positions: [
  { name: "Pastor", contactId: "a", responseStatus: "accepted" },
  { name: "Video", contactId: "a", category: "Tech" },
  { name: "Band", contactId: "a", responseStatus: "declined" },
  { name: "Audio", guestAssigneeName: "Sam Jones" },
  { name: "Audio", assigneeName: "Sam Jones" },
  { name: "Camera", assigneeName: "Name hidden in ChurchTools" },
  { name: "Moderation" },
  { name: "Pastor", assigneeName: "Assigned in ChurchTools (name unavailable)" },
  { name: "Band", assigneeName: "Assigned in ChurchTools (name unavailable)", responseStatus: "accepted" },
  { name: "Piano", contactId: "b", assigneeName: "Taylor" },
  { name: "Drums", assigneeName: "Alex", responseStatus: "pending" },
] };
const events = [event, { ...event, id: "cancelled", cancelledAt: "2026-11-28" },
  { ...event, id: "second", eventDate: "2026-11-30", positions: [event.positions[3]] }];
const run = (filters = {}, match = () => true) =>
  buildWorkload(events, contacts, match, { query: "", status: "", fromDate: "", toDate: "", ...filters });

const mixedDuties = status => buildWorkload([{ ...event, positions: [
  { name: "Audio", contactId: "a", churchToolsManaged: true },
  { name: "Video", contactId: "a", churchToolsManaged: true, sourceResponseStatus: "pending" },
  { name: "Host", contactId: "a" }
] }], contacts, () => true, { status, query: "", fromDate: "", toDate: "" });
assert.deepEqual(mixedDuties("Assigned")[0].rows.map(row=>row.role), ["Audio"]);
assert.deepEqual(mixedDuties("Requested")[0].rows.map(row=>row.role).sort(), ["Host","Video"]);
assert.equal(mixedDuties("")[0].assigned, 1);
assert.equal(mixedDuties("")[0].requested, 2);

const importedEvent = { ...event, positions: [
  { name: "Pastor", sourcePastorName: "Alex", sourceResponseStatus: "accepted" },
  { name: "Audio", sourceAssigneeName: "Alex", sourceResponseStatus: "pending" },
  { name: "Band", contactId: "a", sourceResponseStatus: "accepted", responseStatus: "declined" },
  { name: "Host", contactId: "a", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Video", contactId: "a", sourcePastorName: "Assigned in ChurchTools (name unavailable)" },
]};
const importedByLink = link => buildWorkload([importedEvent], contacts, () => true, {query:"", status:"", fromDate:"", toDate:"", link});
const imported = importedByLink("");
assert.deepEqual(importedByLink("imported").map(p => p.rows[0].role), ["Pastor", "Audio"]);
assert.deepEqual(importedByLink("linked").map(p => p.rows[0].role), ["Band"]);
assert.equal(importedByLink("unlinked").length, 0);
assert.equal(run({link:"unlinked",query:"Sam Jones"}).length, 3);
assert.equal(run({link:"linked",query:"Sam Jones"}).length, 1);
assert.deepEqual(imported.map(p => [p.name,p.confirmed,p.requested,p.declined]),
  [["Alex",1,0,0],["Alex",0,1,0],["Sam Jones",0,0,1]]);

const people = run();
assert.equal(people.length, 6);
assert.deepEqual([people[0].dutyDates, people[0].dutyEvents], [1, 1]);
const [multiple] = buildWorkload([event, { ...event, id: "second" },
  { ...event, id: "next", eventDate: "2026-12-06" }], contacts, p => p.contactId === "a",
  { fromDate: "", toDate: "", query: "", status: "" });
assert.deepEqual([multiple.dutyDates, multiple.dutyEvents, multiple.confirmed], [2, 3, 3]);
assert.equal(people[0].peak, 1);
assert.equal(multiple.peak, 2);
assert.deepEqual([...multiple.peakDates], [event.eventDate]);
assert.equal(run({ status: "Declined" })[0].peak, 0);
assert.equal(run({ status: "Declined" })[0].dutyDates, 0);
assert.equal(run({ status: "Declined" })[0].stretch.count, 0);
assert.equal(run({ status: "Declined" })[0].time.unknown.size, 0);
assert.equal(new Set(people.map(p => p.id)).size, 6);
assert.equal(people[0].contactId, "a");
assert.deepEqual(people[0].rows.map(row => row.index), [0, 1, 2]);
assert.deepEqual([people[0].confirmed, people[0].requested, people[0].declined], [1, 1, 1]);
assert.equal(people.find(p => p.name === "Taylor").contactId, undefined);
assert.equal(run({ status: "Assigned" }).length, 3);
assert.equal(run({ status: "Requested" }).length, 3);
assert.equal(run({ query: " jOnEs " }).length, 4);
assert.equal(run({ query: "tech" })[0].rows.length, 1);
assert.equal(run({ query: "PASTOR" })[0].confirmed, 1);
assert.equal(run({ query: "tech" }, p => p.category !== "Tech").length, 0);
assert.equal(run({ fromDate: event.eventDate, toDate: event.eventDate }).length, 5);
assert.equal(run({ fromDate: "2026-11-30", toDate: event.eventDate }).length, 0);
const sample = [prior, open, open, { ...open, id: "cancelled", cancelledAt: "2026-02-01" }, { ...open, id: "empty", positions: [] }];
assert.equal(workloadEventCount(sample, "", ""), 3);
assert.deepEqual(workloadEvents(sample, open.eventDate, open.eventDate, role => role.name === "Audio").map(e => e.id), ["next"]);
assert.deepEqual(workloadEvents(sample, "", "", role => role.name === "No such role"), []);
assert.equal(workloadEventCount(sample, open.eventDate, open.eventDate), 2);
assert.equal(workloadShare(2, 3), "67%");
assert.equal(workloadShare(0, 3), "0%");
assert.equal(workloadShare(0, 0), "—");
console.log("PASS workload identity, status, visibility, date and category filters");
