import assert from "node:assert/strict";
import { buildWorkload } from "../src/event-workload.ts";

const contacts = [{ id: "a", firstName: "Sam", lastName: "Jones" }];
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

const imported = buildWorkload([{ ...event, positions: [
  { name: "Pastor", sourcePastorName: "Alex", sourceResponseStatus: "accepted" },
  { name: "Audio", sourceAssigneeName: "Alex", sourceResponseStatus: "pending" },
  { name: "Band", contactId: "a", sourceResponseStatus: "accepted", responseStatus: "declined" },
  { name: "Host", contactId: "a", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Video", contactId: "a", sourcePastorName: "Assigned in ChurchTools (name unavailable)" },
] }], contacts, () => true, {query:"", status:"", fromDate:"", toDate:""});
assert.deepEqual(imported.map(p => [p.name,p.confirmed,p.requested,p.declined]),
  [["Alex",1,0,0],["Alex",0,1,0],["Sam Jones",0,0,1]]);

const people = run();
assert.equal(people.length, 6);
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
console.log("PASS workload identity, status, visibility, date and category filters");
