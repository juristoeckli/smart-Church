import { dutyLabels } from "../src/modules/church-calendar/duty-labels.ts";
import assert from "node:assert/strict";
import { matchesAppointment, dutyText } from "../src/modules/church-calendar/appointment-search.ts";

const appointment = {
  title: "Sunday", displayTitle: "Sunday · Sam", tags: ["worship"],
  myDuties: [{name:"Band",status:"accepted"},{name:"Video",status:"pending"}],
  resourceBookings: [{name:"Café"}], openRoles: ["Audio"],
};
const tags = new Map([["worship",{ name:"Celebration" }]]);
for (const [filter,query,expected] of [
  ["pending","Band",false],["accepted","VIDEO",false],["pending","video",true],
  ["mine","band",true],["all","Audio",false],["open","audio",true],
  ["all","  Cafe\u0301 ",true],["all","Celebration",true],["all","Sam",true],
]) assert.equal(matchesAppointment(appointment,query,filter,tags),expected,filter+" "+query);
assert.equal(dutyText(appointment,"declined"),"");
assert.equal(dutyText({title:"Empty",tags:[]},"open"),"");
for (const labels of Object.values(dutyLabels)) {
  const imported = {...appointment,myDuties:[...appointment.myDuties,{name:"Host",status:"assigned"}]};
  assert.ok(labels.filters.assigned && labels.status.assigned);
  assert.equal(dutyText(imported,"assigned",labels.status),"Host (" + labels.status.assigned + ")");
  assert.equal(matchesAppointment(imported,"Host","pending",tags,labels.status),false);
  assert.equal(matchesAppointment(imported,"Host","mine",tags,labels.status),true);
  assert.deepEqual(Object.keys(labels.filters),Object.keys(dutyLabels.en.filters));
  assert.equal(dutyText(appointment,"pending",labels.status),"Video (" + labels.status.pending + ")");
  assert.equal(matchesAppointment(appointment,labels.status.accepted,"accepted",tags,labels.status),true);
  assert.equal(matchesAppointment(appointment,labels.status.accepted,"pending",tags,labels.status),false);
}
console.log("PASS appointment role, booking, tag and title searches");
