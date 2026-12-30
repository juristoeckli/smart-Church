import assert from "node:assert/strict";
import { serviceEventPastors } from "../src/service-event-pastors.ts";

import { visibleEventAssignment } from "../src/modules/churchtools-sync/event-assignee.ts";

const pastor = { name: "Pastor", contactId: "a", assigneeName: "Alex" };
assert.equal(visibleEventAssignment(pastor), pastor);
for (const hidden of [
  visibleEventAssignment({ ...pastor, sourceAssigneeName: "Name hidden in ChurchTools" }),
  visibleEventAssignment({ ...pastor, guestAssigneeName: "Guest", sourcePastorName: "Alex" }, true),
]) {
  assert.deepEqual(hidden, { name: "Pastor", assigneeName: "Name hidden in ChurchTools", sourceAssigneeName: "Name hidden in ChurchTools" });
  assert.deepEqual(serviceEventPastors([hidden]), []);
}
assert.deepEqual(serviceEventPastors([
  { name: "Pfarrer / Pastor", assigneeName: "Sam" },
  { name: "Pastor 2", assigneeName: "Pat" },
  { name: "Pfarrer/in(3)", assigneeName: "Lea" },
  { name: "Pastor#2", assigneeName: "Pat" },
  { name: "Pastor#5", assigneeName: "Kim", responseStatus: "declined" },
  { name: "Pastor 3", assigneeName: "Jo", sourceResponseStatus: "declined" },
  { name: "Pastor #4", assigneeName: "Name hidden in ChurchTools" },
  { name: "Pastor / Audio", assigneeName: "Chris" },
]), ["Sam", "Pat", "Lea"]);
const positions = [
  { ...pastor, responseStatus: "declined", sourceResponseStatus: "accepted" },
  { ...pastor, sourceResponseStatus: "declined" },
  { ...pastor, assigneeName: "Name hidden in ChurchTools" },
  { ...pastor, assigneeName: "Assigned in ChurchTools (name unavailable)" },
  { ...pastor, name: "Pastor microphone" },
  { name: "" },
];
assert.deepEqual(serviceEventPastors(positions), []);
assert.deepEqual(serviceEventPastors([
  ...positions, { ...pastor, sourceResponseStatus: "declined", responseStatus: "accepted" },
  { name: "Gastpastor", assigneeName: " Guest " }, { ...pastor, responseStatus: "pending" },
]), ["Alex", "Guest"]);
console.log("PASS event pastor summary respects replies, hidden and missing names, pending and guest roles");
