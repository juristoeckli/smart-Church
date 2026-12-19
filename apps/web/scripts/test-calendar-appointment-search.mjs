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
console.log("PASS appointment role, booking, tag and title searches");
