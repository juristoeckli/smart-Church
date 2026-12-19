import assert from "node:assert/strict";
import { buildDutyCandidateContext } from "../src/staffing-directory.ts";

const event = { eventDate: "2027-01-03", importedFrom: "churchtools", positions: [
  { contactId: "a", name: "Audio", sourceResponseStatus: "accepted" },
  { contactId: "a", name: "Band", sourceResponseStatus: "accepted", responseStatus: "declined" },
  { contactId: "a", name: "Pastor", sourceResponseStatus: "pending" },
  { contactId: "a", name: "Video", sourceResponseStatus: "pending", responseStatus: "accepted" },
  { contactId: "a", name: "Hidden", sourceAssigneeName: "Name hidden in ChurchTools" },
  { contactId: "a", name: "Unknown", sourcePastorName: "Assigned in ChurchTools (name unavailable)" },
  { contactId: "b", name: "Other" },
] };
const result = buildDutyCandidateContext([event, { ...event, cancelledAt: "2027-01-02" }], "a", event.eventDate, "en");
assert.deepEqual(result.workload.map(m => [m.confirmed, m.requested, m.count]), [[0,0,0],[0,0,0],[2,1,3],[0,0,0]]);
assert.equal(result.workload[2].key,"2027-01");
assert.deepEqual(result.workload[2].duties.map(d=>d.position.name),["Audio","Pastor","Video"]);
assert.equal(result.nextDuty.status, "Confirmed");
assert.deepEqual(result.recentImportedDuties.map(d => d.status), ["Confirmed","Requested","Declined","Confirmed"]);
console.log("PASS candidate workload, local overrides, privacy and imported history");
