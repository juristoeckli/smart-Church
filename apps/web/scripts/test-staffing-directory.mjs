import assert from "node:assert/strict";
import { isPastorServiceRole } from "../../../packages/contracts/src/pastor-service-role.ts";
import { pendingTeamPositions, teamCoverage, churchToolsTeamIssues, staffingEndDate, matchesChurchToolsRoster, isChurchToolsRosterFilter, rotationSelection, rotationWorkloads, matchesRosterReadiness, serviceRoleFamilies, reviewedStaffingSlot, nextServiceGatherings, dutyOverlapTime, conflictingVolunteerSlots, visibleDutySlots, overlappingDuties, restoreConflicts, hasEmptyChurchToolsRoster, withVisiblePastors, missingChurchToolsPreaching, eventPreachers, eventSearchTerms, matchesEventSearch, matchingScheduleCues, matchesTeamStaffing, teamStaffingFilters, archivedRemovalScope, matchesResponsibility, responsiblePeople, staffingAssignment, staffingDirectory } from "../src/staffing-directory.ts";

const midnightTarget = { id: "target", eventDate: "2027-01-01", startTime: "00:00", endTime: "01:00",
  positions: [{ name: "Band", contactId: "lee", sourceResponseStatus: "accepted" }] };
const late = { ...midnightTarget, id: "eve", eventDate: "2026-12-31", startTime: "23:30", endTime: "00:30" };
assert.equal(staffingEndDate(late), "2027-01-01");
assert.equal(staffingEndDate({ ...late, eventDate: "2028-02-28", endTime: "00:00" }), "2028-02-29");
assert.equal(staffingEndDate(midnightTarget), midnightTarget.eventDate);
assert.equal(staffingEndDate({ ...late, endTime: undefined }), "");
assert.equal(staffingEndDate({ ...late, isAllDay: true }), "");
const loads = rotationWorkloads([midnightTarget, late, { ...late, id: "touch", endTime: "00:00", positions: [{ name: "Audio", contactId: "sam" }] },
  { ...midnightTarget, id: "extra", positions: [{ name: "Video", contactId: "lee" }, { name: "Sound", contactId: "other", responseStatus: "declined" }] },
  { ...midnightTarget, id: "cancel", cancelledAt: "2026-12-20" }], [midnightTarget]);
assert.deepEqual([...loads.keys()], ["lee"]);
const { services, conflicts: rotationConflicts, ...totals } = loads.get("lee");
assert.deepEqual([...services.keys()], ["target", "extra"]);
const sharedService = {...midnightTarget, positions: [...midnightTarget.positions, {name:"Video", contactId:"lee"}]};
const sharedLoad = rotationWorkloads([sharedService], [midnightTarget]).get("lee");
assert.equal(sharedLoad.services.size, 1);
assert.equal(sharedLoad.confirmed + sharedLoad.requested, 2);
assert.deepEqual(totals, { confirmed: 1, requested: 1, assigned: new Set(["target"]) });
assert.deepEqual([...rotationConflicts.keys()], ["target"]);
assert.deepEqual(rotationConflicts.get("target").map(({ event, slot }) => [event.id, slot.roleNumber, slot.role]),
  [["eve", 1, "Band"], ["extra", 1, "Video"]]);

const rotationChoices = [
  { event: { ...late, id: "long", endTime: "02:00" }, declined: false },
  { event: { ...late, endTime: "00:00" }, declined: false },
  { event: { ...midnightTarget, id: "declined" }, declined: true },
  { event: midnightTarget, declined: false },
];
assert.deepEqual(rotationSelection(rotationChoices), {
  selected: new Set(["eve", "target"]), blocked: new Map([["long", ["eve", "target"]], ["declined", ["target"]]]),
});
assert.deepEqual(rotationSelection(rotationChoices, new Set(["long"])), {
  selected: new Set(["long"]), blocked: new Map([["eve", ["long"]], ["declined", ["long"]], ["target", ["long"]]]),
});
assert.equal(rotationSelection(rotationChoices, new Set()).blocked.size, 0);
const choice = (id, startTime, endTime, declined = false) => ({
  event: {...midnightTarget, id, startTime, endTime}, declined
});
const equivalentCoverage = [
  choice("short-decline", "09:00", "09:30", true),
  choice("open", "09:00", "10:00"),
  choice("next", "10:00", "11:00"),
];
assert.deepEqual(rotationSelection(equivalentCoverage).selected, new Set(["open","next"]));
assert.deepEqual(rotationSelection(equivalentCoverage, new Set(["short-decline","next"])).selected,
  new Set(["short-decline","next"]));
assert.deepEqual(rotationSelection([...equivalentCoverage, choice("extra", "09:30", "10:00")]).selected,
  new Set(["short-decline","extra","next"]));
assert.deepEqual(rotationSelection([
  choice("vacancy-first", "09:00", "09:10"), choice("decline-second", "09:10", "09:30", true),
  choice("vacancy-second", "09:15", "09:45"), choice("last", "09:45", "10:00")
]).selected, new Set(["vacancy-first","vacancy-second","last"]));

const acceptedSlot = { name: "Ton", sourceResponseStatus: "accepted", sourceAssigneeName: "Test" };
const pendingSlot = { name: "Bild", contactId: "pending", responseStatus: "pending" };
const namedDirectory = new Map([["pending", "Visible Volunteer"]]);
const namedRoster = slots => matchesRosterReadiness(slots, "allNamed", namedDirectory);
assert.equal(namedRoster([]), false);
assert.equal(namedRoster([pendingSlot, { name: "Pastor", sourceAssigneeName: "Alex" }, { name: "Band", guestAssigneeName: "Guest" }]), true);
for (const slot of [
  { name: "Audio" }, { name: "Audio", contactId: "unavailable" },
  { ...pendingSlot, responseStatus: "declined" },
  { ...pendingSlot, sourceAssigneeName: "Name hidden in ChurchTools" },
  { ...pendingSlot, sourceAssigneeName: "Assigned in ChurchTools (name unavailable)" },
]) assert.equal(namedRoster([pendingSlot, slot]), false);
for (const filter of ["allFilled", "allConfirmed"]) {
  assert.equal(matchesRosterReadiness([], filter), false);
  assert.equal(matchesRosterReadiness([acceptedSlot], filter), true);
  assert.equal(matchesRosterReadiness([acceptedSlot, { name: "Band" }], filter), false);
  assert.equal(matchesRosterReadiness([acceptedSlot, { ...pendingSlot, responseStatus: "declined" }], filter), false);
  assert.equal(matchesRosterReadiness([acceptedSlot, pendingSlot], filter), filter === "allFilled");
  assert.equal(matchesRosterReadiness([{ name: "Piano", guestAssigneeName: "Guest" }], filter), filter === "allFilled");
}

for (const [name, expected] of [
  ["Ton / Bild", ["Audio", "Video"]], ["Audio & Livestream", ["Audio", "Video"]],
  ["Sound engineer", ["Audio"]], ["Technicienne son", ["Audio"]], ["Fonico", ["Audio"]],
  ["Kamera 2", ["Video"]], ["Kamera # 2", ["Video"]], ["Ton# 3", ["Audio"]], ["Re\u0301gie vide\u0301o", ["Video"]], ["Proiezione", ["Video"]],
  ["Band (Gitarre)", ["Music"]], ["Musik", ["Music"]], ["Vocals #3", ["Music"]], ["Chitarra", ["Music"]],
  ["Moderation", ["Moderation"]], ["Service host", ["Moderation"]], ["Présidence", ["Moderation"]],
  ["FOH-Technik", ["Audio"]], ["Livestream Ton", ["Audio"]], ["Bildregie", ["Video"]],
  ["E-Gitarre #2", ["Music"]], ["Backing Vocals", ["Music"]], ["Akustikgitarre", ["Music"]],
  ["Guitare électrique", ["Music"]], ["Chitarra acustica", ["Music"]], ["GD-Leitung", ["Moderation"]],
  ["Tonregie / Bildmischer", ["Audio","Video"]], ["Monitor", []], ["Organ donation", []],
  ["Tonhalle", []], ["Bandage", []], ["Bildung", []], ["Predigt", []],
]) {
  assert.deepEqual(Object.keys(serviceRoleFamilies).filter(key => serviceRoleFamilies[key](name)), expected, name);
}

const morning = { eventDate: "2027-06-12", startTime: "10:00", endTime: "11:00" };
const evening = { ...morning, startTime: "18:00", endTime: "19:00" };
const overnight = { eventDate: "2027-06-11", startTime: "23:00", endTime: "01:00" };
const upcoming = (instant, events = [evening, overnight, { ...morning, startTime: "08:00", cancelledAt: "cancelled" }, morning]) =>
  nextServiceGatherings(events, "Europe/Zurich", new Date(instant))[0];
assert.equal(upcoming("2027-06-11T22:30Z"), overnight);
assert.equal(upcoming("2027-06-11T23:00Z"), morning);
assert.equal(upcoming("2027-06-12T08:59Z"), morning);
assert.equal(upcoming("2027-06-12T09:00Z"), evening);
assert.equal(upcoming("2027-06-12T17:00Z"), undefined);
const holiday = { ...morning, isAllDay: true };
assert.deepEqual(nextServiceGatherings([holiday, evening, { ...morning, eventDate: "2027-06-13" }, morning, overnight],
  "Europe/Zurich", new Date("2027-06-11T22:30Z")), [overnight, morning, evening, holiday]);
assert.equal(upcoming("2027-06-12T09:00Z", [holiday, morning, evening]), evening);
assert.equal(upcoming("2027-06-12T21:59Z", [holiday]), holiday);
assert.equal(upcoming("2027-06-12T22:00Z", [holiday]), undefined);
console.log("PASS next gathering in church time, overnight, cancelled, all-day and exact end times");

const names = staffingDirectory([
  {id:"1", firstName:"Pat", lastName:"Example"},
  {id:"2", firstName:"Sam", lastName:"Test"},
  {id:"3", firstName:"Archived", archivedAt:"2025-12-12"},
]);
for (const role of ["Pastor", "Gastpastor", "Pastor/in", "Pfarrer:in", "Senior Pastor", "Pasteure", "Pastore", "Pastor 2", "Pastor #1", "Pastor#2", "Pfarrer/in(3)", "Pastor2", "Pasteur | Pastor # 3", "Pfarrer / Pastor", "Pasteur|Pastor (2)", "Pfarrer/in / Pastor/in"]) {
  assert.equal(isPastorServiceRole(role), true, role);
}
for (const role of ["Predigt", "Preacher", "Pastor assistant", "Pastor microphone", "Audio", "Pastor / Audio", "Pastor microphone 2", "Pastor 2026", "Pastor#0", "Pastor#123", "Pastor / Audio(2)", "Predigt / Pastor"]) {
  assert.equal(isPastorServiceRole(role), false, role);
}
assert.deepEqual(eventPreachers({ positions: [
  { name: "Predigt", contactId: "1" },
  { name: "Prediger/in", sourceAssigneeName: "Pat Example" },
  { name: "Gastprediger", guestAssigneeName: "Guest" },
  { name: "Predigt", contactId: "2", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Sermon", assigneeName: "Assigned in ChurchTools (name unavailable)" },
  { name: "Preacher", contactId: "2", responseStatus: "declined" },
  { name: "Preacher", contactId: "2", sourceResponseStatus: "declined" },
  { name: "Predigt Video", contactId: "2" }
] }, names), ["Pat Example", "Guest"]);
const recurring = ["a","b","c"].map(id => ({...morning, id, seriesId:"one", archivedResponsibles:{local:1,synced:2}}));
const gatherings = [...recurring, {...recurring[0],id:"other",seriesId:"two"}];
assert.deepEqual(archivedRemovalScope(gatherings, recurring[1], "following"), [{eventId:"b",count:1},{eventId:"c",count:1}]);
assert.equal(archivedRemovalScope(gatherings, recurring[1], "all").length, 3);
assert.deepEqual(archivedRemovalScope(gatherings, recurring[1], "single"), [{eventId:"b",count:1}]);
const archivedOnly = { responsibleContactIds: [], archivedResponsibles: {local:1,synced:1} };
assert.ok(matchesResponsibility(archivedOnly, "shared", names));
assert.ok(matchesResponsibility(archivedOnly, "unavailable", names));
assert.ok(!matchesResponsibility(archivedOnly, "unassigned", names));
assert.deepEqual(responsiblePeople(archivedOnly, names, "Unavailable"), [{name:"Unavailable (2)"}]);
assert.deepEqual(responsiblePeople(archivedOnly, names), []);
const shared = { responsibleContactIds: ["1", "2", "1"] };
assert.ok(matchesResponsibility(shared, "shared", names));
assert.ok(matchesResponsibility(shared, "2", names));
assert.ok(!matchesResponsibility(shared, "unavailable", names));
assert.ok(!matchesResponsibility({ responsibleContactIds: ["1", "1"] }, "shared", names));
assert.ok(matchesResponsibility({ responsibleContactIds: ["1", "3"] }, "unavailable", names));
assert.ok(matchesResponsibility({ responsibleContactId: "unknown" }, "assigned", names));
assert.ok(!matchesResponsibility({ responsibleContactId: "unknown" }, "unassigned", names));
assert.ok(matchesResponsibility({ responsibleContactIds: [], responsibleContactId: "1" }, "unassigned", names));
const people = responsiblePeople({ responsibleContactId:"2", responsibleContactIds:["1","2","1","3","unknown"] }, names);
assert.deepEqual(people, [{id:"1",name:"Pat Example"},{id:"2",name:"Sam Test"}]);
assert.deepEqual(responsiblePeople({ responsibleContactId:"2" }, names), [people[1]]);
assert.deepEqual(responsiblePeople({ responsibleContactIds:["1","3","unknown","3"] }, names, "Unavailable"),
  [people[0], { name:"Unavailable (2)" }]);
assert.deepEqual(responsiblePeople({ responsibleContactId:"unknown" }, names, "Unavailable"), [{ name:"Unavailable (1)" }]);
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
  [{ assigneeName: "Local guest" }, ["assigned"]],
  [{ sourcePastorName: "Pastor Lee" }, ["assigned","sourceNameOnly"]],
  [{ sourceAssigneeName: "Pat", sourceResponseStatus: "accepted" }, ["confirmed","sourceNameOnly"]],
  [{ assigneeName: "Jo", churchToolsManaged: true }, ["assigned","sourceNameOnly"]],
  [{ contactId: "1", sourceAssigneeName: "Pat" }, ["awaiting"]],
  [{ contactId: "1", churchToolsManaged: true }, ["assigned"]],
  [{ contactId: "1", churchToolsManaged: true, responseStatus: "pending" }, ["awaiting"]],
  [{ contactId: "1", churchToolsManaged: true, responseStatus: "accepted" }, ["confirmed"]],
  [{ sourceAssigneeName: "Name hidden in ChurchTools", churchToolsManaged: true }, ["concealed","assigned"]],
  [{ assigneeName: "Assigned in ChurchTools (name unavailable)", churchToolsManaged: true }, ["assigned","unresolved"]],
  [{ assigneeName: "Name hidden in ChurchTools" }, ["concealed", "assigned"]],
  [{ assigneeName: "Assigned in ChurchTools (name unavailable)" }, ["assigned", "unresolved"]],
  [{ assigneeName: "Assigned in ChurchTools (name unavailable)", responseStatus: "accepted" }, ["confirmed", "unresolved"]],
  [{ assigneeName: "Assigned in ChurchTools (name unavailable)", responseStatus: "pending" }, ["awaiting", "unresolved"]],
  [{ assigneeName: "Name hidden in ChurchTools", responseStatus: "accepted" }, ["concealed", "confirmed"]],
  [{ assigneeName: "Guest", responseStatus: "pending" }, ["awaiting"]],
]) {
  assert.deepEqual(Object.keys(teamStaffingFilters).filter(filter => matchesTeamStaffing(position, filter)), expected);
}
const service = { title: "Gottesdienst", eventDate: "2026-11-29", room: "Saal", location: "Zürich",
  description: "Advent", pastorNames: ["René Müller"], responsibleContactIds: ["2", "3"],
  positions: [{ name: "Audio", category: "Technik", contactId: "1", assigneeName: "Name hidden in ChurchTools" },
    { name: "Band", guestAssigneeName: "Élodie Weiß" }] };
const search = (query, event = service) => matchesEventSearch(event, names, eventSearchTerms(query), "Worship", "29.11.2026");
for (const query of ["MULLER rene", "sam technik", "Elodie weiss band", "29.11.2026 Saal",
  "2026-11-29", "audio Zurich", "Worship Advent", "  "]) assert.ok(search(query), query);
for (const query of ["Pat Example", "Archived", "ChurchTools", "Advent missing"]) assert.ok(!search(query), query);
assert.ok(search("Pat Example", { ...service, positions: [{ name: "Audio", contactId: "1" }] }));
const agendaSearch = { ...service, positions: [], responsibleContactIds: [], timePlan: [
  { title: "Welcome", notes: "Prepare lectern", responsibilityText: "Élodie with [Moderation] and [hidden-token]", position: "Host", responsiblePositions: ["Moderation"], responsibleContactIds: ["2", "missing-id"] },
  { title: "Secret hymn", notes: "Private-note", responsibilityText: "Hidden-person", songRestricted: true, position: "Choir", responsibleContactIds: ["1"] },
  { title: "Announcements", notes: "Unused-note", isSectionHeading: true, responsiblePositions: ["Stage"] },
] };
assert.ok(search("Welcome host moderation sam Zurich", agendaSearch));
assert.ok(search("Announcements", agendaSearch));
assert.ok(search("elodie lectern Zurich moderation", agendaSearch));
const cueMatches = (query, event = agendaSearch) => matchingScheduleCues(event, names, eventSearchTerms(query)).map(match => match.index);
assert.deepEqual(cueMatches("Élodie welcome Zurich"), [0]);
assert.deepEqual(cueMatches("Secret Announcements Hidden-person hidden-token"), []);
assert.deepEqual(cueMatches("lectern", { ...agendaSearch, cancelledAt: "yesterday" }), []);
assert.deepEqual(cueMatches(" "), []);
const importedCues = { timePlan: [{title:"Reading",position:"Pre\u0301dication"}, {title:"Closing",responsiblePositions:["Audio"]}],
  positions: [{name:"PRÉDICATION",sourcePastorName:"Anita"}, {name:"Audio",sourceAssigneeName:"Noel"},
    {name:"Audio",sourceResponseStatus:"declined",sourceAssigneeName:"Declined"},
    {name:"Audio",contactId:"1",sourceAssigneeName:"Name hidden in ChurchTools"}] };
assert.deepEqual(cueMatches("anita", importedCues), [0]);
assert.deepEqual(cueMatches("noel", importedCues), [1]);
assert.deepEqual(cueMatches("Declined Pat hidden", importedCues), []);
for (const term of ["hidden-token", "Private-note", "Hidden-person", "Unused-note"]) assert.ok(!search(term, agendaSearch), term);
for (const term of ["Secret", "Choir", "Pat Example", "missing-id", "Stage"]) assert.ok(!search(term, agendaSearch), term);
const incomplete = { pastorNames: [], positions: [
  { name:"Pastor", sourcePastorName:"Sam" }, { name:"Pastor", guestAssigneeName:"Sam" },
  { name:"Pfarrer", contactId:"p" }, { name:"Pastor", responseStatus:"declined", sourceAssigneeName:"Declined" },
  { name:"Pastor", contactId:"secret", sourceAssigneeName:"Name hidden in ChurchTools" },
  { name:"Audio", sourceAssigneeName:"Mixer" },
] };
assert.deepEqual(withVisiblePastors(incomplete, new Map([["p","Pat"],["secret","Hidden"]]), isPastorServiceRole).pastorNames, ["Sam","Pat"]);
assert.deepEqual(incomplete.pastorNames, []);
const complete = { ...incomplete, pastorNames: ["Server"] };
assert.equal(withVisiblePastors(complete, new Map(), isPastorServiceRole), complete);
const publicPastors = { pastorNames: ["Alex"], positions: [
  { name: "Pastor", assigneeName: "Alex", contactId: "alternate" },
  { name: "Pastor 2", assigneeName: " Dana " },
  { name: "Pfarrer", assigneeName: "Dana" },
  { name: "Pastor", assigneeName: "Private", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Pastor", assigneeName: "Declined", responseStatus: "declined" },
] };
const publicSummary = withVisiblePastors(publicPastors, new Map([["alternate", "Alex alias"]]), isPastorServiceRole);
assert.deepEqual(publicSummary.pastorNames, ["Alex", "Dana"]);
assert.equal(withVisiblePastors(publicSummary, new Map(), isPastorServiceRole), publicSummary);
const guestPastors = { pastorNames: [" Alex ", "Alex"], positions: [
  { name: "Pastor", guestAssigneeName: " Guest ", assigneeName: "Guest" },
  { name: "Pfarrer", guestAssigneeName: "Guest", assigneeName: "Guest" },
  { name: "Pfarrer", guestAssigneeName: "Unpublished alias" },
  { name: "Pastor", guestAssigneeName: "Private", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Pastor", guestAssigneeName: "Declined", sourceResponseStatus: "declined" },
  { name: "Pastor", sourcePastorName: "Source alias" },
  { name: "Audio", guestAssigneeName: "Mixer" },
] };
const guestSummary = withVisiblePastors(guestPastors, new Map(), isPastorServiceRole);
assert.deepEqual(guestSummary.pastorNames, ["Alex", "Guest"]);
assert.equal(withVisiblePastors(guestSummary, new Map(), isPastorServiceRole), guestSummary);
assert.deepEqual(withVisiblePastors({ ...guestPastors, positions: [] }, new Map(), isPastorServiceRole).pastorNames, ["Alex"]);
const partialPastors = { ...complete, positions: [
  ...complete.positions, {name:"Pastor 2", contactId:"duplicate"},
  {name:"Pastor", contactId:"declined", sourceResponseStatus:"declined"},
  {name:"Pastor", contactId:"unknown", assigneeName:"Assigned in ChurchTools (name unavailable)"},
  {name:"Audio", contactId:"mixer"}
] };
const partialDirectory = new Map([["p","Pat"],["duplicate","Server"],["secret","Hidden"],
  ["declined","Declined"],["unknown","Unavailable"],["mixer","Mixer"]]);
const enriched = withVisiblePastors(partialPastors, partialDirectory, isPastorServiceRole);
assert.deepEqual(enriched.pastorNames, ["Server","Pat"]);
assert.equal(withVisiblePastors(enriched, partialDirectory, isPastorServiceRole), enriched);
assert.deepEqual(partialPastors.pastorNames, ["Server"]);
for (const [filter, name, other] of [["pendingPastor","Pfarrer","Predigt"], ["pendingPreacher","Predigt","Pastor"]]) {
  assert.ok(isChurchToolsRosterFilter(filter));
  const request = { name, sourceResponseStatus:"pending", sourceAssigneeName:"Lee" };
  const confirmed = { name:other, responseStatus:"accepted", assigneeName:"Pat" };
  const review = (positions, key = filter) => matchesChurchToolsRoster({ kind:"service", importedFrom:"churchtools", positions },
    key, new Map(), isPastorServiceRole);
  assert.ok(review([request, confirmed]));
  assert.ok(!review([request, confirmed], "pendingTeam"));
  assert.ok(!review([request, { ...confirmed, name }]));
  assert.ok(!review([{ ...request, sourceAssigneeName:"Name hidden in ChurchTools" }]));
  assert.ok(!review([{ ...request, responseStatus:"declined" }]));
}
assert.ok(isChurchToolsRosterFilter("pendingMixed"));
{
  const mixed = (positions, extra = {}) => matchesChurchToolsRoster({ kind:"service", importedFrom:"churchtools", positions, ...extra },
    "pendingMixed", new Map(), isPastorServiceRole);
  const first = { name:"Video", sourceAssigneeName:"Sam", sourceResponseStatus:"accepted" };
  const second = { name:"Video #2", sourceAssigneeName:"Lee", sourceResponseStatus:"pending" };
  assert.ok(mixed([first, second]) && mixed([second, first]));
  assert.ok(!mixed([first, {...second, name:"Audio"}]));
  assert.ok(!mixed([first, {...second, responseStatus:"declined"}]));
  assert.ok(!mixed([first, second], { cancelledAt:"2026-12-30" }));
  assert.ok(!mixed([first, second], { importedFrom:undefined }));
  assert.ok(!mixed([{...first, sourceAssigneeName:"Name hidden in ChurchTools"}, second]));
  assert.ok(!mixed([first, {...second, sourceAssigneeName:"Assigned in ChurchTools (name unavailable)"}]));
}
assert.ok(isChurchToolsRosterFilter("partialTeam"));
{
  const partial = (slots, extra = {}) => matchesChurchToolsRoster({ kind:"service", importedFrom:"churchtools", positions:slots, ...extra },
    "partialTeam", new Map(), isPastorServiceRole);
  const operator = { name:"Audio", sourceAssigneeName:"Sam" };
  const gap = { name:"Ton #2" };
  assert.ok(partial([operator, gap]));
  assert.ok(partial([operator, {...gap, responseStatus:"declined", assigneeName:"Lee"}]));
  assert.ok(!partial([operator, {name:"Video"}]));
  assert.ok(!partial([gap, gap]));
  assert.ok(!partial([operator, gap], { cancelledAt:"2026-12-30" }));
  assert.ok(!partial([operator, gap], { importedFrom:undefined }));
  for (const sourceAssigneeName of ["Name hidden in ChurchTools", "Assigned in ChurchTools (name unavailable)"]) {
    assert.ok(!partial([operator, {...gap, sourceAssigneeName}]));
    assert.ok(!partial([{ ...operator, sourceAssigneeName }, gap]));
  }
  assert.ok(!partial([operator, {...gap, sourceResponseStatus:"pending"}]));
}
for (const [filter, name] of [["pendingAudio","Ton"], ["pendingVideo","Kamera"], ["pendingMusic","Band"], ["pendingModeration","Moderation"]]) {
  assert.ok(isChurchToolsRosterFilter(filter));
  const slot = { name, sourceResponseStatus:"pending", sourceAssigneeName:"Lee" };
  const matches = (...positions) => matchesChurchToolsRoster(
    { kind:"service", importedFrom:"churchtools", positions }, filter, new Map(), isPastorServiceRole);
  assert.ok(matches(slot, {...slot, name:"Pastor", responseStatus:"accepted"}));
  assert.ok(!matches({...slot, name:"Pastor"}));
  assert.ok(!matches({name}));
  assert.ok(!matches(slot, {...slot, responseStatus:"accepted"}));
  assert.ok(!matches({...slot, responseStatus:"declined"}));
  assert.ok(!matches({...slot, sourceAssigneeName:"Name hidden in ChurchTools"}));
}
{
  const welcome = { name:"Welcome", category:"Kids", sourceAssigneeName:"Lee", sourceResponseStatus:"pending" };
  const event = {kind:"service", importedFrom:"churchtools", positions:[
    welcome, {...welcome,category:"Entrance"}, {...welcome,category:"Entrance",responseStatus:"accepted"},
    {name:"Welcome",category:"Entrance"}, {name:"Setup",category:"Entrance"},
    {...welcome,sourceAssigneeName:"Name hidden in ChurchTools",responseStatus:"accepted"}
  ]};
  const args = [event,"custom",new Map(),isPastorServiceRole];
  assert.deepEqual(pendingTeamPositions(...args),[0]);
  assert.deepEqual(pendingTeamPositions(...args,"mixed"),[1]);
  assert.deepEqual(teamCoverage(...args,true),[{index:3,reason:"vacant"}]);
  for(const filter of ["pendingTeam","pendingMixed","partialTeam"])
    assert.ok(matchesChurchToolsRoster(event,filter,new Map(),isPastorServiceRole));
}
assert.ok(isChurchToolsRosterFilter("coverTeam"));
{
  const custom = {kind:"service", importedFrom:"churchtools", positions:[
    {name:"Welcome", category:"Kids"}, {name:"Setup", sourceAssigneeName:"Name hidden in ChurchTools"},
    {name:"Welcome", category:"Entrance", responseStatus:"declined"}, {name:"Childcare", responseStatus:"pending"}
  ]};
  assert.ok(matchesChurchToolsRoster(custom, "coverTeam", new Map(), isPastorServiceRole));
  assert.deepEqual(teamCoverage(custom, "custom", new Map(), isPastorServiceRole),
    [{index:0,reason:"vacant"},{index:2,reason:"declined"}]);
}
{
  const event = { kind:"service", importedFrom:"churchtools", positions: [
    {name:"Audio", sourceResponseStatus:"pending"},
    {name:"Audio", sourceResponseStatus:"accepted"},
    {name:"Audio", sourceAssigneeName:"Name hidden in ChurchTools", sourceResponseStatus:"declined"},
    {name:"Audio", sourceAssigneeName:"Assigned in ChurchTools (name unavailable)"},
  ]};
  const args = ["missingAudio", new Map(), isPastorServiceRole];
  assert.deepEqual(churchToolsTeamIssues(event,...args).map(issue=>issue.reason), ["unknown","unknown","hidden","unknown"]);
  assert.deepEqual(teamCoverage(event,...args), []);
  event.positions.push({name:"Audio"}, {name:"Audio", responseStatus:"declined"}, {name:"Audio",assigneeName:"Lee",responseStatus:"accepted"});
  assert.deepEqual(teamCoverage(event,...args), [{index:4,reason:"vacant"},{index:5,reason:"declined"}]);
  assert.deepEqual(teamCoverage({...event,cancelledAt:"yesterday"},...args), []);
  assert.deepEqual(teamCoverage({...event,importedFrom:undefined},...args), []);
}
assert.ok(isChurchToolsRosterFilter("pendingTeam"));
for (const name of ["Predigt","Audio","Video","Band","Moderation"]) {
  const slot = { name, sourceResponseStatus:"pending", contactId:"p" };
  const waiting = (positions, extra = {}) => matchesChurchToolsRoster(
    { kind:"service", importedFrom:"churchtools", positions, ...extra }, "pendingTeam", new Map([["p","Lee"]]), isPastorServiceRole);
  assert.ok(waiting([slot]));
  assert.ok(!waiting([slot, {name, sourceAssigneeName:"Pat", sourceResponseStatus:"accepted"}]));
  assert.ok(!waiting([{...slot, responseStatus:"declined"}]));
  assert.ok(!waiting([{...slot, sourceAssigneeName:"Name hidden in ChurchTools"}]));
  assert.ok(!waiting([slot], {cancelledAt:"yesterday"}));
  assert.ok(!waiting([slot], {importedFrom:undefined}));
}
for (const [filter, name] of [["missingAudio","Ton / Bild"], ["missingVideo","Ton / Bild"], ["missingMusic","Band"], ["missingModeration","Moderation"]]) {
  assert.ok(isChurchToolsRosterFilter(filter));
  const missing = (positions, extra = {}) => matchesChurchToolsRoster(
    { kind:"service", importedFrom:"churchtools", positions, ...extra }, filter, new Map([["p","Lee"]]), isPastorServiceRole);
  assert.ok(missing([]));
  assert.ok(missing([{name:"Predigt", contactId:"p"}]));
  assert.ok(missing([{name, contactId:"p", sourceAssigneeName:"Name hidden in ChurchTools"}]));
  assert.ok(missing([{name, contactId:"p", sourceResponseStatus:"declined"}]));
  assert.ok(missing([{name, contactId:"unknown"}]));
  assert.ok(!missing([{name}, {name, contactId:"p"}]));
  assert.ok(!missing([{name, sourceAssigneeName:"Jo"}]));
  assert.ok(!missing([], {kind:"meeting"}));
  assert.ok(!missing([], {cancelledAt:"2026-11-01"}));
  assert.ok(!missing([], {importedFrom:undefined}));
}
assert.ok(!isChurchToolsRosterFilter("constructor"));
for (const [filter, role, other] of [["missingPastor","Pfarrer","Predigt"], ["missingPreacher","Prediger/in | Preacher #2","Pastor"], ["missingPreacher","Predigt#2","Pastor"], ["missingPreacher","Preacher(3)","Pastor"]]) {
  const missing = (positions, extra = {}) => matchesChurchToolsRoster(
    {kind:"service", importedFrom:"churchtools", positions, ...extra}, filter, new Map([["p","Person"]]), isPastorServiceRole);
  assert.ok(isChurchToolsRosterFilter(filter));
  assert.ok(!missing([{name:role,contactId:"p"}]));
  assert.ok(missing([{name:other,contactId:"p"}]));
  assert.ok(missing([{name:role,contactId:"p",sourceResponseStatus:"declined"}]));
  assert.ok(missing([{name:role,contactId:"p",sourceAssigneeName:"Name hidden in ChurchTools"}]));
  assert.ok(missing([{name:"Predigt / Audio",contactId:"p"}]));
  assert.ok(!missing([], {cancelledAt:"2026-11-01"}));
  assert.ok(!missing([], {importedFrom:undefined}));
  assert.equal(missing([], {pastorNames:["Leader"]}), filter === "missingPreacher");
}
const missingLead = (positions, extra = {}) => missingChurchToolsPreaching(
  { kind:"service", importedFrom:"churchtools", positions, ...extra }, new Map([["p", "Pastor"]]), isPastorServiceRole);
assert.ok(missingLead([{name:"Audio", sourceAssigneeName:"Alex"}]));
assert.ok(missingLead([{name:"Predigt", contactId:"p", sourceAssigneeName:"Name hidden in ChurchTools"}]));
assert.ok(missingLead([{name:"Pastor", contactId:"p", responseStatus:"declined"}]));
assert.ok(!missingLead([{name:"Pfarrer", contactId:"p"}]));
assert.ok(!missingLead([{name:"Predigt", guestAssigneeName:"Guest"}]));
assert.ok(!missingLead([], {pastorNames:["Leader"]}));
assert.ok(!missingLead([], {kind:"meeting"}));
assert.ok(!missingLead([], {cancelledAt:"2026-11-01"}));
assert.ok(!missingLead([], {importedFrom:undefined}));
assert.ok(hasEmptyChurchToolsRoster({ importedFrom: "churchtools" }));
assert.ok(hasEmptyChurchToolsRoster({ churchToolsAttachmentSource: true, positions: [] }));
assert.ok(!hasEmptyChurchToolsRoster({ importedFrom: "churchtools", cancelledAt: "2026-01-01" }));
assert.ok(!hasEmptyChurchToolsRoster({ importedFrom: "churchtools", positions: [{name:"Audio"}] }));
assert.ok(!hasEmptyChurchToolsRoster({ positions: [] }));
assert.ok(search("heavy snow", { ...service, cancelledAt: "2026-01-01", cancellationReason: "Heavy overnight snow" }));
assert.ok(!search("heavy snow", { ...service, cancellationReason: "Heavy overnight snow" }));
const restoring = { id: "old", cancelledAt: "x", eventDate: "2026-12-31", startTime: "23:00", endTime: "01:00",
  room: "Hall", location: "Main", assetIds: ["projector"], positions: [{ contactId: "1" }] };
const overlap = { id: "other", eventDate: "2027-01-01", startTime: "00:15", room: " hall ", location: "main",
  assetIds: ["projector"], positions: [{contactId: "1"}] };
assert.deepEqual(restoreConflicts(restoring, [overlap]), [{event:overlap, sameRoom:true, asset:true, volunteer:true}]);
assert.equal(restoreConflicts(restoring, [{...overlap, startTime:"01:00"}, {...overlap, cancelledAt:"x"},
  {...overlap, location:"Remote", assetIds:[], positions:[{contactId:"1", sourceResponseStatus:"declined"}]},
  {...overlap, room:"", assetIds:[], positions:[{contactId:"1", sourceAssigneeName:"Name hidden in ChurchTools"}]}]).length, 0);
assert.equal(restoreConflicts(restoring, [{...overlap, isAllDay:true}]).length, 1);
const active = { ...restoring, cancelledAt: undefined, positions: [{contactId:"1"}, {contactId:"1"}] };
assert.deepEqual(visibleDutySlots({positions: [
  {contactId:"1", name:"Band", sourceAssigneeName:"Name hidden in ChurchTools"},
  {contactId:"1", name:"Audio", category:"Tech"},
  {contactId:"1", name:"Video", responseStatus:"declined"},
  {contactId:"1", name:"Moderation", category:"Stage"},
]}), [
  {contactId:"1", roleNumber:2, role:"Audio", category:"Tech"},
  {contactId:"1", roleNumber:4, role:"Moderation", category:"Stage"},
]);
assert.equal(dutyOverlapTime(active, overlap), "");
assert.equal(dutyOverlapTime(active, { ...overlap, endTime: "02:00" }), "00:15–01:00 · 45 min");
assert.equal(dutyOverlapTime(active, { ...active, startTime: "23:45" }), "23:45–01:00 (+1) · 75 min");
assert.equal(dutyOverlapTime(active, { ...overlap, isAllDay: true }), "00:00–01:00 · 60 min");
assert.equal(dutyOverlapTime(active, { ...overlap, startTime: "01:00", endTime: "02:00" }), "");
const collision = conflictingVolunteerSlots(active, [
  active, { ...overlap, positions: [
    {name:"Private",contactId:"1",sourceAssigneeName:"Name hidden in ChurchTools"},
    {name:"Audio",contactId:"1"}, {name:"Video",contactId:"2"},
    {name:"Band",contactId:"1",sourceResponseStatus:"declined"},
  ] }, { ...overlap, id:"adjacent",startTime:"01:00",positions:[{name:"Other",contactId:"1"}] },
], "1");
assert.deepEqual(collision.map(({event,slot}) => [event.id,slot.roleNumber,slot.role]), [["other",2,"Audio"]]);
const reviewedEvent = { ...morning, id:"review", positions:[{name:"Audio",staffingRoleId:"a"},{name:"Audio",staffingRoleId:"a"}] };
const proposed = { ...morning,eventId:"review",positionIndex:1,positions:[{positionIndex:1,name:"Audio",occupied:false}] };
assert.equal(reviewedStaffingSlot([reviewedEvent],"a",proposed).index,1);
for (const change of [{cancelledAt:"now"},{startTime:"11:00"},{eventDate:"2027-06-13"},{positions:[]},
  {positions:[{}, {name:"Audio",staffingRoleId:"a",contactId:"new"}]}]) {
  assert.equal(reviewedStaffingSlot([{...reviewedEvent,...change}],"a",proposed),undefined);
}
assert.equal(reviewedStaffingSlot([reviewedEvent],"b",proposed),undefined);
console.log("PASS batch conflict links verify duplicate slots, date, time, cancellation, role and occupancy");
const selectedDuties = new Map([["1", new Set(["old"])]]);
const conflicts = overlappingDuties([overlap, active, { ...overlap, id:"adjacent", startTime:"01:00" },
  { ...overlap, id:"private", positions:[{contactId:"1",assigneeName:"Name hidden in ChurchTools"}] },
  { ...overlap, id:"declined", positions:[{contactId:"1",responseStatus:"declined"}] },
  { ...overlap, id:"cancelled", cancelledAt:"x" }], selectedDuties);
assert.deepEqual(conflicts.map(pair => [pair.contactId, pair.first.id, pair.second.id]), [["1", "old", "other"]]);
assert.equal(conflicts[0].minutes, undefined);
const selectedNight = new Map([["1", new Set(["old"])]]);
assert.equal(overlappingDuties([{ ...overlap, endTime: "02:00" }, active], selectedNight)[0].minutes, 45);
assert.equal(overlappingDuties([{ ...overlap, isAllDay: true }, active], selectedNight)[0].minutes, 60);
assert.equal(overlappingDuties([overlap,active], new Map()).length, 0);
assert.equal(overlappingDuties([overlap,active], new Map([["1", new Set(["other"]) ]])).length, 1);
const unavailable = "Assigned in ChurchTools (name unavailable)";
const imported = { ...service, pastorNames: [], positions: [
  {name:"Pastor",sourcePastorName:"René Keller",sourceResponseStatus:"accepted"},
  {name:"Band",sourceAssigneeName:"Ana",sourceResponseStatus:"pending"},
  {name:"Video",sourceAssigneeName:unavailable,assigneeName:"Pat Example",contactId:"1"}
]};
assert.ok(search("rene keller", imported));
assert.ok(search("ana band", imported));
assert.ok(!search("Pat Example", imported));
assert.equal(role(imported.positions[0]).status,"Confirmed");
assert.equal(role(imported.positions[1]).status,"Requested");
assert.equal(role(imported.positions[2]).contactId,undefined);
assert.ok(matchesTeamStaffing(imported.positions[2],"unresolved"));
assert.equal(role({...imported.positions[0],responseStatus:"declined"}).status,"Declined");
const unresolved = { ...service, pastorNames: [unavailable], positions: [{name:"Pastor",assigneeName:unavailable,contactId:"1"}] };
assert.ok(search("Pastor", unresolved));
assert.ok(!search("unavailable", unresolved));
assert.ok(!search("Pat Example", unresolved));
console.log("PASS roster contacts, multiple responsibles, archived contacts, concealed names and guest status");
