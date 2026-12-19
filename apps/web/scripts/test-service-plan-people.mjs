import assert from "node:assert/strict";
import { servicePlanPeople, servicePlanRoleAssignees, servicePlanResponsibilityText } from "../src/service-plan-responsibility-ui.ts";

const contacts = ["a", "b", "c", "d", "e"].map(id => ({
  id, firstName: ["a","b"].includes(id) ? "Sam" : "Private " + id, archivedAt: id === "c" ? "2025-12-01" : undefined,
}));
const item = { title: "Welcome", responsiblePositions: ["Host", "host"], responsibleContactIds: ["A", "b", "c"], responsibilityText: "[Host] opens" };
const hidden = "Name hidden in ChurchTools";
const positions = [
  { contactId: "a" }, { contactId: "c" }, { contactId: "d", responseStatus: "declined" },
  { contactId: "e", assigneeName: hidden }, { contactId: "e", sourceAssigneeName: hidden },
  { guestAssigneeName: "Visitor" },
].map(entry => ({ name: "HOST", ...entry }));
assert.deepEqual(servicePlanPeople(item, positions, contacts), [
  { id: "a", name: "Sam" }, { name: hidden }, { name: "Visitor" }, { id: "b", name: "Sam" },
]);
assert.equal(servicePlanResponsibilityText(item, role => servicePlanRoleAssignees({ position: role }, positions, contacts)), "Sam, " + hidden + ", Visitor opens");
const unavailable = "Assigned in ChurchTools (name unavailable)";
const sermon = {title: "Sermon", position: " Pastor ", responsibilityText: "[PASTOR] speaks"};
const roster = [
  {name:"pastor",contactId:"e",assigneeName:unavailable},
  {name:"PASTOR",contactId:"d",responseStatus:"declined"},
  {name:" Pastor ",sourceAssigneeName:"Alex"},
  {name:"Audio",guestAssigneeName:"Other"},
];
const resolve = position => servicePlanRoleAssignees({position},roster,contacts);
assert.deepEqual(resolve("Pastor"),[unavailable,"Alex"]);
assert.deepEqual(servicePlanPeople(sermon,roster,contacts),[{name:unavailable},{name:"Alex"}]);
assert.equal(servicePlanResponsibilityText(sermon,resolve),unavailable + ", Alex speaks");
console.log("PASS role and direct links, same names, guests, archived, declined and hidden assignments");
