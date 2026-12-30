import assert from "node:assert/strict";
import { planArrangement, rehearsalLinks, servicePlanSongDetails } from "../src/service-plan-song-details.ts";
import { servicePlanPeople, servicePlanRoleAssignees, servicePlanResponsibilityText } from "../src/service-plan-responsibility-ui.ts";

import { collectAgendaSongs, songMatchesArrangementFilters } from "../src/worship-song-filters.ts";

const hymn = {title:"Hymn", defaultKey:"C", bpm:90, timeSignature:"6/8"};
assert.equal(servicePlanSongDetails(hymn), "Hymn · Key: C · 90 BPM · 6/8");
assert.equal(servicePlanSongDetails(hymn, {name:"Acoustic",key:"D",bpm:110}), "Hymn · Acoustic · Key: D · 110 BPM · 6/8");
assert.equal(servicePlanSongDetails(hymn, {name:"Band",timeSignature:"4/4"}), "Hymn · Band · Key: C · 90 BPM · 4/4");

const choir = {id:"choir",name:"Choir",active:true,key:"F",chartUrl:"https://example.invalid/chart",audioUrl:"https://guest@example.invalid/audio"};
const band = {id:"band",name:"Band",active:true,key:"E",audioUrl:"http://example.invalid/audio"};
const song = {...hymn, active:true, arrangements:[choir,band], defaultArrangementId:"choir"};
const varied = {...song, arrangements:[choir, {...band, bpm:120, timeSignature:"4/4", source:"Band book"}]};
assert.equal(songMatchesArrangementFilters(varied,"e","band book",undefined,"120","4/4"),true);
assert.equal(songMatchesArrangementFilters(varied,"f","",undefined,"120","4/4"),false);
assert.equal(songMatchesArrangementFilters(varied,"","",undefined,"120","6/8"),false);
assert.equal(songMatchesArrangementFilters(varied,"f","",undefined,"90","6/8"),true);
assert.equal(songMatchesArrangementFilters(varied,"","",new Set(["choir"]),"120",""),false);
assert.equal(songMatchesArrangementFilters({...song,arrangements:[]},"","",undefined,"90","6/8"),true);
assert.equal(songMatchesArrangementFilters(varied,"","",new Set(["missing"]),"90","6/8"),false);
const removed = collectAgendaSongs([
  {songId:"s",arrangementId:"removed"}, {songId:"s",songRestricted:true}, {songId:"s",isSectionHeading:true},
]).get("s");
assert.equal(songMatchesArrangementFilters(song,"c","",removed),false);
assert.equal(songMatchesArrangementFilters(song,"","",removed),true);
assert.equal(songMatchesArrangementFilters(song,"f","",new Set(["removed","choir"])),true);
assert.equal(songMatchesArrangementFilters({...song,arrangements:[]},"c","",new Set([undefined])),true);
assert.equal(planArrangement(song),choir);
assert.equal(planArrangement(song,null),undefined);
const unresolved = collectAgendaSongs([{songId:"s",arrangementUnavailable:true}]).get("s");
assert.equal(songMatchesArrangementFilters(song,"f","",unresolved),false);
assert.equal(songMatchesArrangementFilters(song,"c","",unresolved),false);
assert.match(servicePlanSongDetails(song,undefined,null),/Selected arrangement unavailable/);
assert.equal(planArrangement(song,"band"),band);
assert.equal(planArrangement(song,"removed"),undefined);
assert.equal(servicePlanSongDetails(song,undefined,"removed"),"Hymn · Selected arrangement unavailable");
assert.equal(servicePlanSongDetails(song,choir,"removed"),"Hymn · Selected arrangement unavailable");
assert.equal(servicePlanSongDetails(song,band,"band"),"Hymn · Band · Key: E · 90 BPM · 6/8");
assert.deepEqual(rehearsalLinks(song,choir),{chart:choir.chartUrl,audio:undefined});
assert.equal(rehearsalLinks(song,band).audio,undefined);
assert.deepEqual(rehearsalLinks({...song,active:false},choir),{});
choir.active=false;
assert.equal(planArrangement(song),undefined);
assert.equal(planArrangement(song,"choir"),choir);
assert.deepEqual(rehearsalLinks(song,choir),{});
console.log("PASS explicit and default arrangements, missing and archived selections and rehearsal links");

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
assert.deepEqual(servicePlanRoleAssignees(sermon, [
  {name:"Pastor",contactId:"a",sourcePastorName:hidden},
  {name:"Pastor",contactId:"a",sourceResponseStatus:"declined"},
  {name:"Pastor",sourcePastorName:"Jamie"},
],contacts), [hidden,"Jamie"]);
const resolve = position => servicePlanRoleAssignees({position},roster,contacts);
assert.deepEqual(resolve("Pastor"),[unavailable,"Alex"]);
assert.deepEqual(servicePlanPeople(sermon,roster,contacts),[{name:unavailable},{name:"Alex"}]);
assert.equal(servicePlanResponsibilityText(sermon,resolve),unavailable + ", Alex speaks");
const leadCue = { position: "Lead", responsibilityText: "[Lead] opens" };
const teamLeads = [{ name:"Lead", category:"Band" }, { name:" LEAD", category:" band " }];
assert.equal(servicePlanResponsibilityText(leadCue, () => ["Jo"], teamLeads), "Jo opens");
assert.equal(servicePlanResponsibilityText(leadCue, () => ["Jo"], [...teamLeads, {name:"Lead", category:"Video"}]), "[Lead] opens");
console.log("PASS role and direct links, same names, guests, archived, declined and hidden assignments");
