import assert from "node:assert/strict";
import { matchesTeamStaffing, teamStaffingFilters, responsiblePeople, staffingAssignment, staffingDirectory } from "../src/staffing-directory.ts";

const names = staffingDirectory([
  {id:"1", firstName:"Pat", lastName:"Example"},
  {id:"2", firstName:"Sam", lastName:"Test"},
  {id:"3", firstName:"Archived", archivedAt:"2025-12-12"},
]);
const people = responsiblePeople({ responsibleContactId:"2", responsibleContactIds:["1","2","1","3","unknown"] }, names);
assert.deepEqual(people, [{id:"1",name:"Pat Example"},{id:"2",name:"Sam Test"}]);
assert.deepEqual(responsiblePeople({ responsibleContactId:"2" }, names), [people[1]]);
assert.deepEqual(responsiblePeople({ responsibleContactId:"2", responsibleContactIds:[] }, names), []);
const role = values => staffingAssignment({name:"Audio", ...values}, names);
assert.equal(role({ guestAssigneeName:"Guest" }).status, "Assigned");
assert.equal(role({ assigneeName:"Guest", responseStatus:"pending" }).status, "Requested");
assert.equal(role({ contactId:"1" }).assignee, "Pat Example");
assert.equal(role({ contactId:"3" }).contactId, undefined);
assert.equal(role({ contactId:"1", assigneeName:"Name hidden in ChurchTools" }).contactId, undefined);
assert.equal(role({}).status, "Unfilled");
for (const [position, expected] of [
  [{}, ["unfilled", "cover"]],
  [{ assigneeName: "  ", responseStatus: "pending" }, ["unfilled", "cover"]],
  [{ contactId: "3" }, ["awaiting"]],
  [{ contactId: "1", responseStatus: "declined" }, ["cover", "declined"]],
  [{ contactId: "2", responseStatus: "accepted" }, ["confirmed"]],
  [{ guestAssigneeName: "Guest" }, ["assigned"]],
  [{ assigneeName: "Name hidden in ChurchTools" }, ["assigned"]],
  [{ assigneeName: "Guest", responseStatus: "pending" }, ["awaiting"]],
]) {
  assert.deepEqual(Object.keys(teamStaffingFilters).filter(filter => matchesTeamStaffing(position, filter)), expected);
}
console.log("PASS roster contacts, multiple responsibles, archived contacts, concealed names and guest status");
