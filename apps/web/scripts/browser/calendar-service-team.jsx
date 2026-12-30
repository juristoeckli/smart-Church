import { EventListCalendarLinks } from "../../src/ServiceEventCalendarLinks";
import React from "react";
import { EventCalendarCreate } from "../../src/EventCalendarCreate";
import { createRoot } from "react-dom/client";
import { ServicesEvents } from "../../src/ServicesEvents";
import { dutyLabels } from "../../src/modules/church-calendar/duty-labels";
import { ChurchCalendarModule, CalendarStaffing, ScheduleReview, matchesLinkedSchedule } from "../../src/modules/church-calendar/ChurchCalendarModule";

async function waitFor(check) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error("Missing team update " + String(check) + " " + document.body.innerText.slice(0,180));
}

async function test() {
  let report;
  const originalUrl = URL.createObjectURL;
  const originalClick = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = blob => { report = blob; return "blob:test"; };
  HTMLAnchorElement.prototype.click = () => {};
  const exportCues = async (selector, format) => {
    report = undefined;
    [...document.querySelectorAll(selector+" button")].find(el=>el.textContent===format).click();
    await waitFor(()=>report);
    return report;
  };
  let navigation, profile, cueNavigation, swapBody, finishDecision;
  const decisions = [];
  let swapStatus = "pending", incoming = false, swapped = false;
  const calls = [];
  let serviceMode = "";
  let combined = false, personal = false, directOnly = false, reassigned = false;
  window.fetch = async (url, options) => {
    if (url === "/api/event-position-swaps/offer" && options.method === "PUT") {
      decisions.push(JSON.parse(options.body).decision);
      return new Promise(resolve => { finishDecision = (status, code = 200) => {
        swapStatus = status;
        if (code === 200 && status === "accepted") swapped = true;
        resolve(Response.json({ status }, { status: code }));
      }; });
    }
    if (url === "/api/event-position-swaps" && swapBody) return Response.json([{
      id: "offer", event_id: "linked", target_event_id: "linked", from_position_index: 3, to_position_index: 4,
      from_position_name: "Host", to_position_name: "Video", requester_contact_id: incoming ? "peer" : "me", target_contact_id: incoming ? "me" : "peer",
      requester_name: "Alex", target_name: "Jamie", status: swapStatus,
      canRespond: incoming && swapStatus === "pending", canCancel: !incoming && swapStatus === "pending"
    }]);
    if (url === "/api/events/linked/position-swaps" && options.method === "POST") {
      swapBody = JSON.parse(options.body);
      return Response.json({ ids: ["offer"], status: "pending" });
    }
    if (url !== "/api/events?eventId=linked" && url !== "/api/events") return Response.json([]);
    calls.push(url);
    if (options.headers["x-department-id"] !== "site")
      return Response.json({}, { status: 404 });
    if (combined) return Response.json([{ isAllDay:serviceMode==="allDay", cancelledAt:serviceMode==="cancelled"?"2098-12-01":undefined, importedFrom:"churchtools", id:"linked", title:"Service", kind:"service", eventDate:"2099-01-01",
      startTime:"00:05", endTime:"01:00", location:"Chapel", room:"Gallery", viewerAgendaContactId:"me",
      positions:[{name:"Band", canRespond:true, responseStatus:"accepted"}, {name:"Band", canRespond:true, contactId:"me", churchToolsManaged:true},
        {name:"Video",canRespond:true,sourceResponseStatus:"declined"}, {name:"Host",canRespond:true},
        {name:"Band",contactId:"peer",sourceAssigneeName:"Peer Musician",responseStatus:"accepted"}],
      timePlan:[
        {title:"Opening",agendaItemId:"first",timing:"before-service",durationMinutes:10,position:"Host"},
        {title:"Shared",agendaItemId:"shared",timing:"before-service",songId:"song",durationMinutes:0,responsiblePositions:["Band","Host"],responsibleContactIds:["me"]},
        {title:"Skip",timing:"service",position:"Video"}, {title:"Private",timing:"service",position:"Band",songRestricted:true},
        {title:"Direct",agendaItemId:"last",timing:"service",sourceOffsetMinutes:1445,position:"Video",responsibleContactIds:["me"]}
      ] }]);
    if (personal) return Response.json([{ id: "linked", title: "Service", kind: "service", eventDate: "2099-01-01",
      startTime: "23:00", endTime: "00:30", location: "Hall", assetIds: [], positions: [
      { name: "Guitar", staffingRoleId: "instrument", canClaim: true },
      { name: "Keys", staffingRoleId: "keys", canClaim: false, churchToolsManaged:true, assigneeName:"Assigned in ChurchTools (name unavailable)" },
      { name: "Imported", staffingRoleId: "import", canClaim: true, churchToolsManaged: true, canRespond: true },
      { name: "Host", canRespond: !incoming || swapped, contactId: incoming && !swapped ? "peer" : "me", responseStatus: swapped ? "accepted" : "pending", assigneeName: swapped ? "New host" : undefined },
      { name: "Video", contactId: incoming && !swapped ? "me" : "peer", canRespond: incoming && !swapped, assigneeName: "Jamie", canSwap: true },
      { name: "Lighting", contactId: "excluded", assigneeName: "Excluded", canSwap: false },
      { name: "Sound", canRespond: true, contactId: "me", responseStatus: "accepted" },
    ] }]);
    if (directOnly) return Response.json([{ pastorNames: [" Sam Pastor ", "Sam Pastor", "Name hidden in ChurchTools"], id: "linked", title: "Service", kind: "service", eventDate: "2027-01-01",
      startTime: "10:00", endTime: "11:00", location: "Hall", assetIds: [], positions: [], viewerAgendaContactId: "me",
      timePlan: [
        { title: "Private song", songRestricted: true, responsibleContactIds: ["me"] },
        { title: "Other person", responsibleContactIds: ["other"] },
        { title: "Reading", agendaItemId: "reading", startTime: "10:35", responsibleContactIds: [reassigned ? "other" : "me"] },
      ] }]);
    return Response.json([{ id: "linked", title: "Service", kind: "service", eventDate: "2027-01-01", startTime: "10:00", endTime: "11:00", location: "Hall", assetIds: [], importedFrom: "churchtools", timePlan: [
      ...(url === "/api/events" ? [{ title: "New first cue" }] : []),
      { title: "Welcome", startTime: "09:55", position: "Moderation" },
      { title: "Restricted cue", songRestricted: true, position: "Video" },
      { title: "Opening", startTime: "10:05", responsiblePositions: ["Video", "Band"] },
      { agendaItemId: "camera-change", title: "Camera change", startTime: "10:15", position: "video" },
      { title: "Message", responsiblePositions: calls.length === 1 ? ["Predigt","Audio"] : ["Predigt"] },
      { title: "Hidden audio", songRestricted: true, position: "Audio" },
      { title: "Restricted heading", isSectionHeading: true, songRestricted: true },
      { title: "Closing", position: "Moderation" },
    ], positions: [
      { name: "Predigt", contactId: "pastor", sourcePastorName: "Alex Example", sourceResponseStatus: "accepted" },
      { name: "Band", staffingRoleDescription: "Bring cables\nSoundcheck at 09:00", contactId: "archived", sourceAssigneeName: "Sam Example", sourceResponseStatus: calls.length === 1 ? "pending" : "accepted" },
      { name: "Audio", contactId: "hidden", sourceResponseStatus: "accepted", sourceAssigneeName: "Name hidden in ChurchTools", assigneeName: "Private person" },
      { name: "Video", category: "Stage", staffingRoleId: "camera" },
      { name: "Video", category: "Média", staffingRoleId: "camera" },
      { name: "Moderation", sourceAssigneeName: "Jo Example", responseStatus: "declined", sourceResponseStatus: "accepted" },
    ] }]);
  };
  const root = createRoot(document.getElementById("root"));
  root.render(<CalendarStaffing onOpenEventCue={(id, cueTarget) => { cueNavigation = { id, cueTarget }; }} staffProfileIds={new Set(["pastor", "hidden"])}
    onNavigateEntity={(type, id) => { profile = [type, id]; }} onOpenEventRole={(id, roleTarget) => { navigation = { id, roleTarget }; }} eventId="linked" headers={{ "x-department-id": "site" }} csrfToken="" onSaved={() => {}} />);
  await waitFor(() => document.querySelector("summary"));
  if (calls.length) throw Error("Loaded before opening");
  document.querySelector("summary").click();
  const team = () => document.body.textContent;
  await waitFor(() => team().includes("Alex Example · accepted"));
  if (team().includes("Private person") || !team().includes("Name hidden in ChurchTools") ||
      !team().includes("Jo Example · declined") || !team().includes("Sam Example · pending")) throw Error("Wrong staffing " + team());
  const links = document.querySelectorAll(".staffing-person-link:not(.calendar-open-cue)");
  if (links.length !== 1 || links[0].textContent !== "Alex Example") throw Error("Unexpected calendar directory access");
  links[0].click();
  if (profile?.join("/") !== "person/pastor") throw Error("Wrong pastor profile");
  const search = document.querySelector('input[type="search"]');
  if (!document.querySelector(".calendar-event-speakers")?.textContent.includes("Preaching · Alex Example"))
    throw Error("Missing preaching summary");
  const find = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, value);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  };
  if (search.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })))
    throw Error("Search could submit the appointment editor");
  if (team().includes("Restricted heading") || team().includes("Restricted cue") || document.querySelectorAll(".calendar-role-cues").length !== 6)
    throw Error("Wrong visible run-sheet items");
  const timeline = () => [...document.querySelectorAll(".calendar-team-timeline li")];
  const sharedCue = timeline().find(row => row.textContent.includes("Opening"));
  if (timeline().length !== 5 || !sharedCue || !["Band · #2","Stage · Video · #4","Média · Video · #5"]
      .every(role => sharedCue.textContent.includes(role)) || !timeline()[0].textContent.includes("Welcome") ||
      !timeline()[4].textContent.includes("Closing")) throw Error("Wrong shared calendar timeline");
  const includeStaff = document.querySelector(".calendar-team-timeline input[type=checkbox]");
  if (includeStaff.checked || timeline().some(row=>row.textContent.includes("Example"))) throw Error("Names included by default");
  includeStaff.click();
  await waitFor(()=>sharedCue.textContent.includes("Sam Example · pending"));
  const namedCsv = await (await exportCues(".calendar-team-timeline","CSV")).text();
  if (!namedCsv.includes("Alex Example · accepted") || !namedCsv.includes("Jo Example · declined") ||
      !namedCsv.includes("Sam Example · pending") || !namedCsv.includes("Name hidden in ChurchTools · accepted") || /Private person|Restricted cue/.test(namedCsv))
    throw Error("Incorrect team assignment export");
  includeStaff.click();
  await waitFor(()=>!sharedCue.textContent.includes("Sam Example"));
  const rosterCsv = async () => (await exportCues(".calendar-duty-roster","CSV")).text();
  const anonymousRoster = await rosterCsv();
  if (/Example|Private person|hidden in ChurchTools/.test(anonymousRoster) || !anonymousRoster.includes("10:00–11:00") || !anonymousRoster.includes("Hall") || !anonymousRoster.includes("Predigt") ||
      anonymousRoster.split("Video").length!==3) throw Error("Incorrect anonymous duty roster");
  const rosterNames = document.querySelector(".calendar-duty-roster input");
  rosterNames.click();
  await waitFor(()=>rosterNames.checked);
  const namedRoster = await rosterCsv();
  if (!namedRoster.includes("Alex Example") || !namedRoster.includes("Name hidden in ChurchTools") ||
      namedRoster.includes("Private person") || !namedRoster.includes("declined")) throw Error("Incorrect roster names");
  const rosterPdf = await exportCues(".calendar-duty-roster","PDF");
  if ((await rosterPdf.slice(0,5).text())!=="%PDF-") throw Error("Invalid roster PDF");
  rosterNames.click();
  const statusPicker = document.querySelector(".calendar-team-status");
  for (const [status, expected, role] of [["cover",3,"Moderation"],["concealed",1,"Audio"],["sourceNameOnly",1,"Moderation"],["unfilled",2,"Video"],["declined",1,"Moderation"],["awaiting",1,"Band"],["confirmed",2,"Predigt"],["all",6,"Video"]]) {
    statusPicker.value = status;
    statusPicker.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===expected &&
      [...document.querySelectorAll(".church-calendar-event-link")].some(el=>el.textContent.includes(role)));
    if(team().includes("Private person")) throw Error("Status filter exposed concealed person");
  }
  const cuePicker = document.querySelector(".calendar-team-cues");
  const changeScope = (picker,value) => {
    picker.value = value;
    picker.dispatchEvent(new Event("change",{bubbles:true}));
  };
  changeScope(cuePicker,"multiple");
  await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===3);
  changeScope(statusPicker,"cover");
  await waitFor(()=>statusPicker.value==="cover" && team().includes("Needs cover (3)"));
  const needsCover = await rosterCsv();
  if (!needsCover.includes("Moderation") || needsCover.split("Video").length!==3 || /Predigt|Audio|Band|Restricted cue/.test(needsCover))
    throw Error("Wrong cue coverage roster " + needsCover);
  changeScope(cuePicker,"none");
  await waitFor(()=>team().includes("No matching team positions"));
  if (document.querySelector(".calendar-duty-roster")) throw Error("Stale roster export");
  changeScope(cuePicker,"linked");
  changeScope(statusPicker,"all");
  await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===6);
  changeScope(cuePicker,"");
  find("band soundcheck");
  await waitFor(() => document.querySelectorAll(".church-calendar-event-link").length === 1);
  if (document.querySelector(".staffing-role-description")?.textContent !== "Bring cables\nSoundcheck at 09:00" ||
      !team().includes("Sam Example")) throw Error("Missing role instructions");
  find("Camera change");
  await waitFor(() => document.querySelectorAll(".church-calendar-event-link").length === 2);
  if (!team().includes("10:15") || team().includes("Welcome")) throw Error("Incorrect role cues");
  find("#5");
  await waitFor(() => document.querySelectorAll(".church-calendar-event-link").length === 1);
  if (team().includes("Predigt") || !team().includes("Video")) throw Error("Cue number confused with slot");
  find("alex predigt");
  await waitFor(() => team().includes("Alex Example") && !team().includes("Band"));
  find("Private person");
  await waitFor(() => team().includes("No matching team positions"));
  if (document.querySelector(".church-calendar-event-link")) throw Error("Matched hidden assignment");
  search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await waitFor(() => team().includes("Band"));
  document.querySelector("button[aria-pressed]").click();
  await waitFor(() => !team().includes("Predigt"));
  if (!team().includes("Video") || !team().includes("Moderation") || !team().includes("Band") || team().includes("Audio"))
    throw Error("Incorrect outstanding positions");
  [...document.querySelectorAll("button")].find(b => b.textContent === "Refresh team").click();
  await waitFor(() => !team().includes("Band"));
  const refreshedScope = document.querySelector(".calendar-team-cues");
  const refreshedStatus = document.querySelector(".calendar-team-status");
  changeScope(refreshedStatus,"all");
  changeScope(refreshedScope,"none");
  await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===1 && team().includes("Audio"));
  const noCues = await rosterCsv();
  if (!noCues.includes("Audio") || /Hidden audio|Private person|Predigt|Video/.test(noCues)) throw Error("Restricted cue affected visible links");
  changeScope(refreshedScope,"");
  changeScope(refreshedStatus,"unavailable");
  await waitFor(()=>refreshedStatus.value==="all" && document.querySelectorAll(".church-calendar-event-link").length===6);
  document.querySelector("button[aria-pressed]").click();
  await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===3);
  const categoryPicker = document.querySelector(".calendar-team-category");
  categoryPicker.value = "category:Média";
  categoryPicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelectorAll(".church-calendar-event-link").length===1);
  if (!document.querySelector(".church-calendar-event-link").textContent.includes("Média · Video #5") ||
      !statusPicker.querySelector("option[value=unfilled]").textContent.includes("(1)") ||
      team().includes("Moderation")) throw Error("Calendar category filter ignored");
  if (timeline().length!==2 || timeline().some(row=>/Band|Stage/.test(row.textContent))) throw Error("Unfiltered cue timeline");
  const mediaRoster = await rosterCsv();
  if (!mediaRoster.includes("Média") || !mediaRoster.includes("Video") || /Band|Stage|Example/.test(mediaRoster))
    throw Error("Roster ignored category");
  const oldOpen = window.open;
  const printed = document.implementation.createHTMLDocument();
  let didPrint = false;
  window.open = ()=>({document:printed,focus(){},print(){didPrint=true;}});
  try {
    [...document.querySelectorAll(".calendar-team-timeline button")].find(el=>el.textContent==="Print team run sheet").click();
  } finally { window.open = oldOpen; }
  if (!didPrint || printed.querySelectorAll("tbody tr").length!==2 || !printed.body.textContent.includes("Camera change") ||
      /Stage|Band|Restricted/.test(printed.body.textContent)) throw Error("Wrong printed calendar cues");
  const printedRoster = document.implementation.createHTMLDocument();
  let rosterPrinted = false;
  window.open = ()=>({document:printedRoster,focus(){},print(){rosterPrinted=true;}});
  try {
    [...document.querySelectorAll(".calendar-duty-roster button")].find(el=>el.textContent==="Print duty roster").click();
  } finally { window.open = oldOpen; }
  const printedSlot = printedRoster.querySelector("tbody tr");
  if (!rosterPrinted || printedRoster.querySelectorAll("tbody tr").length!==1 || printedSlot?.cells[0].textContent!=="5" ||
      !printedSlot.textContent.includes("Média") || !printedSlot.textContent.includes("Video")) throw Error("Wrong printed duty roster");
  const teamCsv = await (await exportCues(".calendar-team-timeline","CSV")).text();
  if (!teamCsv.includes("Média · Video · #5") || !teamCsv.includes("10:15") || !teamCsv.includes("Camera change") ||
      /Stage|Band|Example|Restricted/.test(teamCsv)) throw Error("Incorrect team cue export " + teamCsv);
  const cueFilter = document.querySelector(".calendar-team-timeline input[type=search]");
  const filterCues = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(cueFilter,value);
    cueFilter.dispatchEvent(new Event("input",{bubbles:true}));
  };
  filterCues("media #4 camera 10:15");
  await waitFor(()=>timeline().length===1);
  const filteredCsv = await (await exportCues(".calendar-team-timeline","CSV")).text();
  if (!filteredCsv.includes("Camera change") || /Opening|Restricted/.test(filteredCsv)) throw Error("Cue filter export mismatch");
  filterCues("#5");
  await waitFor(()=>timeline().length===0);
  if (document.querySelector(".calendar-team-timeline button")) throw Error("Empty selection still exportable");
  cueFilter.dispatchEvent(new KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
  await waitFor(()=>timeline().length===2);
  timeline()[1].querySelector("button").click();
  if (cueNavigation.id!=="linked" || cueNavigation.cueTarget.role!=="Video" || cueNavigation.cueTarget.agendaItemId!=="camera-change")
    throw Error("Wrong filtered timeline link");
  cueNavigation = undefined;
  find("media #5");
  await waitFor(() => document.querySelectorAll(".church-calendar-event-link").length === 1);
  if (calls.length !== 2 || team().includes("Moderation")) throw Error("Filter scope or unexpected fetch");
  document.querySelector(".calendar-role-cues").open = true;
  const cues = document.querySelectorAll(".calendar-role-cues .calendar-open-cue");
  cues[1].click();
  if (cueNavigation.id !== "linked" || cueNavigation.cueTarget.agendaItemId !== "camera-change") throw Error("Wrong agenda target");
  document.querySelector('button[aria-label$="Video #5"]').click();
  if (navigation.id !== "linked" || navigation.roleTarget.roleNumber !== 5 || navigation.roleTarget.category !== "Média" || navigation.roleTarget.staffingRoleId !== "camera")
    throw Error("Wrong calendar target");
  find("Video");
  await waitFor(() => !document.querySelector(".calendar-event-speakers"));
  directOnly = true;
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => document.querySelector(".calendar-event-speakers")?.textContent === "Pastor · Sam Pastor");
  if (document.querySelector('input[type="search"]') || team().includes("Alex Example")) throw Error("Stale team after linked service refresh");
  directOnly = false;
  const showRoster = (requestId, target) => root.render(<ServicesEvents key={requestId} departmentId="site"
    departmentLocation="Hall" departmentTimeZone="UTC" canManage contacts={[]} csrfToken="" onNotice={() => {}}
    linkedEventNavigation={{ id: navigation.id, roleTarget: target, requestId }} />);
  showRoster(1, navigation.roleTarget);
  await waitFor(() => document.activeElement.id === "event-role-row-4");
  showRoster(102, { ...navigation.roleTarget, category: "Another team" });
  await waitFor(() => document.activeElement.id === "event-detail-roles");
  showRoster(2, { ...navigation.roleTarget, assignmentLabel: "Previous volunteer" });
  await waitFor(() => document.activeElement.id === "event-detail-roles");
  const jump = (requestId, cueTarget) => root.render(<ServicesEvents key={requestId} departmentId="site"
    departmentLocation="Hall" departmentTimeZone="UTC" canManage contacts={[]} csrfToken="" onNotice={() => {}}
    linkedEventNavigation={{ id: cueNavigation.id, cueTarget, requestId }} />);
  jump(3, cueNavigation.cueTarget);
  await waitFor(() => document.activeElement.dataset.cueIndex === "4");
  jump(4, { ...cueNavigation.cueTarget, agendaItemId: "removed" });
  await waitFor(() => document.activeElement.id === "event-detail-agenda");
  jump(5, { role: "Video", label: "#4 · 10:05 · Opening" });
  await waitFor(() => document.activeElement.dataset.cueIndex === "3");
  root.render(<CalendarStaffing onNavigateEntity={() => {}} eventId="linked" headers={{ "x-department-id": "site" }} csrfToken="" onSaved={() => {}} />);
  await waitFor(() => document.querySelector("summary.church-calendar-signup-link"));
  document.querySelector("summary.church-calendar-signup-link").click();
  await waitFor(() => team().includes("Alex Example · accepted"));
  if (document.querySelector(".church-calendar-event-link, .staffing-person-link") || team().includes("Private person")) throw Error("Unexpected planner link or hidden name");
  directOnly = true;
  root.render(<CalendarStaffing key="direct" eventId="linked" headers={{ "x-department-id": "site" }} csrfToken=""
    onOpenEventCue={(id, cueTarget) => { cueNavigation = { id, cueTarget }; }} onSaved={() => {}} />);
  await waitFor(() => !document.querySelector("details[open]"));
  document.querySelector("summary").click();
  await waitFor(() => document.querySelector(".calendar-direct-cues summary"));
  if (!team().includes("#3 · 10:35 · Reading") || team().includes("Private song") || team().includes("Other person"))
    throw Error("Wrong direct cue scope");
  if (document.querySelector(".calendar-event-speakers")?.textContent !== "Pastor · Sam Pastor" || team().includes(dutyLabels.en.none))
    throw Error("Calendar lost event-level pastor or displayed a hidden name");
  document.querySelector(".calendar-direct-cues summary").click();
  document.querySelector(".calendar-direct-cues button").click();
  jump(6, cueNavigation.cueTarget);
  await waitFor(() => document.activeElement.dataset.cueIndex === "2");
  reassigned = true;
  jump(7, cueNavigation.cueTarget);
  await waitFor(() => document.activeElement.id === "event-detail-agenda");
  combined = true;
  root.render(<CalendarStaffing key="combined" eventId="linked" headers={{"x-department-id":"site"}} csrfToken=""
    onOpenEventCue={(id, cueTarget) => { cueNavigation = { id, cueTarget }; }} onSaved={()=>{}} />);
  await waitFor(()=>document.querySelector("summary.church-calendar-signup-link"));
  document.querySelector("summary.church-calendar-signup-link").click();
  await waitFor(()=>document.querySelector(".calendar-direct-cues summary")?.textContent==="My run sheet (3)");
  const myDuties = document.querySelector(".calendar-my-duties");
  myDuties.click();
  await waitFor(()=>document.querySelector(".calendar-duty-roster summary")?.textContent.includes("(3 / 5)"));
  const myRoster = await rosterCsv();
  if (!myRoster.includes("Chapel · Gallery") || myRoster.split("Band").length!==3 || !myRoster.includes("Host") || myRoster.includes("Video") ||
      team().includes("Peer Musician")) throw Error("Imported personal duties mixed with peer or declined slots");
  const myStatus = document.querySelector(".calendar-team-status");
  myStatus.value="assigned";
  myStatus.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelector(".calendar-duty-roster summary")?.textContent.includes("(1 / 5)"));
  const noResponse = await rosterCsv();
  if (!noResponse.includes("Band") || /accepted|pending/.test(noResponse)) throw Error("Invented ChurchTools response");
  myStatus.value="confirmed";
  myStatus.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelector(".calendar-duty-roster summary")?.textContent.includes("(1 / 5)"));
  await waitFor(()=>document.querySelector(".calendar-duty-roster") && team().includes("accepted"));
  const confirmedRoster = await rosterCsv();
  if (confirmedRoster.split("Band").length!==2 || !confirmedRoster.includes("accepted")) throw Error("Confirmed personal duty filter");
  const ownCues = [...document.querySelectorAll(".calendar-direct-cues li")];
  if (ownCues.length!==3 || !ownCues[0].textContent.includes("Opening") ||
      !ownCues[1].textContent.includes("Shared") || !ownCues[1].textContent.includes("Band · Host") ||
      !ownCues[2].textContent.includes("Direct") || ownCues[2].textContent.includes("Video")) throw Error("Personal timeline mismatch");
  ownCues[0].querySelector("button").click();
  if (cueNavigation.cueTarget.role!=="Host") throw Error("Personal role link lost role");
  ownCues[1].querySelector("button").click();
  if (cueNavigation.cueTarget.role || cueNavigation.cueTarget.agendaItemId!=="shared") throw Error("Shared cue lost direct link");
  const ownCsv = await (await exportCues(".calendar-direct-cues","CSV")).text();
  if (!ownCsv.includes("00:05–01:00 · Chapel · Gallery") || ownCsv.split("2098-12-31").length !== 3 || ownCsv.split("23:55").length !== 3 || !ownCsv.includes("2099-01-02") || !ownCsv.includes("00:10") || ownCsv.split("Shared").length !== 2 || /Private|Skip|Video/.test(ownCsv))
    throw Error("Personal calendar cue export " + ownCsv);
  const ownPdf = await exportCues(".calendar-direct-cues","PDF");
  if ((await ownPdf.slice(0,5).text())!=="%PDF-") throw Error("Invalid calendar PDF");
  for (serviceMode of ["allDay","cancelled"]) {
    const old = document.querySelector("summary.church-calendar-signup-link");
    root.render(<CalendarStaffing key={serviceMode} eventId="linked" headers={{"x-department-id":"site"}} csrfToken="" onSaved={()=>{}} />);
    await waitFor(()=>!old.isConnected && document.querySelector("summary.church-calendar-signup-link"));
    document.querySelector("summary.church-calendar-signup-link").click();
    await waitFor(()=>team().includes("Peer Musician"));
    if (serviceMode==="cancelled") {
      if (document.querySelector(".calendar-duty-roster,.calendar-team-timeline,.calendar-direct-cues"))
        throw Error("Cancelled service exports available");
    } else {
      const dayCsv = await rosterCsv();
      if (!/all.day/i.test(dayCsv) || dayCsv.includes("00:05")) throw Error("Incorrect all-day export " + dayCsv);
    }
  }
  const previousSummary = document.querySelector("summary.church-calendar-signup-link");
  combined = false;
  personal = true;
  root.render(<CalendarStaffing key="personal" eventId="linked" headers={{ "x-department-id": "site" }} csrfToken="test" onSaved={() => {}} />);
  await waitFor(() => !previousSummary.isConnected && document.querySelector("summary.church-calendar-signup-link"));
  document.querySelector("summary.church-calendar-signup-link").click();
  const filter = text => [...document.querySelectorAll("button")].find(b => b.textContent === text);
  await waitFor(() => filter("Duties I can take (1)"));
  const identityPicker = document.querySelector(".calendar-team-status");
  identityPicker.value = "unresolved";
  identityPicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>team().includes("Keys") && !team().includes("Guitar"));
  const unresolvedRoster = await rosterCsv();
  if (!unresolvedRoster.includes("Keys") || unresolvedRoster.includes("Guitar")) throw Error("Unresolved filter ignored");
  filter("Duties I can take (1)").click();
  await waitFor(() => !team().includes("Keys"));
  if (!team().includes("Guitar") || team().includes("Imported")) throw Error("Wrong eligible duties");
  const noCueRoster = await rosterCsv();
  if (!noCueRoster.includes("23:00–2099-01-02 00:30") || !noCueRoster.includes("Guitar") || /Keys|Imported/.test(noCueRoster)) throw Error("Missing duty without cues");
  URL.createObjectURL = originalUrl;
  HTMLAnchorElement.prototype.click = originalClick;
  const localMine = document.querySelector(".calendar-my-duties");
  localMine.click();
  await waitFor(()=>team().includes("Host") && !team().includes("Guitar"));
  if (!team().includes("Sound") || !team().includes("Imported") || filter("Duties I can take (0)"))
    throw Error("Personal duty selection kept incompatible claim filter");
  localMine.click();
  await waitFor(()=>filter("Duties I can take (1)"));
  filter("My pending requests (1)").click();
  await waitFor(() => team().includes("Host"));
  if (team().includes("Sound") || team().includes("Imported") || team().includes("Guitar")) throw Error("Wrong requests");
  filter("Show all positions (7)").click();
  await waitFor(() => team().includes("Keys"));
  showRoster(8, { roleNumber: 4, role: "Host", contactId: "me", staffingRoleId: null, assignmentLabel: null });
  await waitFor(() => document.querySelector("#event-detail-roles"));
  const offers = () => document.querySelector("#event-detail-roles").closest('[role="dialog"]').querySelector(".event-position-swap-request select");
  await waitFor(offers);
  const picker = offers();
  if (picker.options.length !== 2 || !picker.options[1].text.includes("Jamie")) throw Error("Wrong swap candidates");
  picker.selectedIndex = 1;
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  const send = picker.closest(".event-position-swap-request").querySelector(".stack > button.button-secondary");
  await waitFor(() => !send.disabled && send.textContent === "Request swap");
  send.click();
  await waitFor(() => swapBody);
  if (swapBody.fromPositionIndex !== 3 || swapBody.targets.length !== 1 || swapBody.targets[0].targetContactId !== "peer" ||
      swapBody.targets[0].targetEventId !== "linked" || swapBody.targets[0].toPositionIndex !== 4) throw Error("Wrong swap offer");
  const dialog = () => document.querySelector("#event-detail-roles").closest('[role="dialog"]');
  const cancel = () => [...dialog().querySelectorAll("button")].find(button => button.textContent === "Cancel request");
  await waitFor(cancel);
  cancel().click();
  cancel().click();
  await waitFor(() => cancel()?.disabled);
  if (decisions.join() !== "cancelled") throw Error("Repeated cancellation");
  finishDecision("accepted", 409);
  await waitFor(() => !cancel() && dialog().textContent.includes("Jamie · accepted"));
  incoming = true;
  for (const [id, label, decision] of [[9, "Decline", "declined"], [10, "Accept swap", "accepted"]]) {
    swapStatus = "pending";
    showRoster(id, navigation.roleTarget);
    const action = () => [...dialog().querySelectorAll(".event-position-swaps button")].find(button => button.textContent === label);
    await waitFor(() => document.querySelector("#event-detail-roles") && action());
    action().click();
    await waitFor(() => decisions.at(-1) === decision);
    finishDecision(decision);
    await waitFor(() => !action() && dialog().textContent.includes("Jamie · " + decision));
  }
  await waitFor(() => dialog().textContent.includes("New host"));
  const appointments = [null, "date", "time", "date", "time"].map((mismatch, i) => ({
    linkedEventId: i === 4 ? null : "event-" + i, linkedEventCancelled: i === 3, serviceTiming: { mismatch }
  }));
  function Review() {
    const [value, setValue] = React.useState("all");
    return <><ScheduleReview items={appointments} value={value} labels={dutyLabels.en} onChange={setValue} />
      <output>{appointments.filter(item => matchesLinkedSchedule(item, value)).map(item => item.linkedEventId).join()}</output></>;
  }
  root.render(<Review />);
  await waitFor(() => document.querySelector("output"));
  const schedule = document.querySelector("select");
  for (const [value, expected] of [["changed","event-1,event-2"],["time","event-2"],["date","event-1"],["cancelled","event-3"],["all","event-0,event-1,event-2,event-3,"]]) {
    schedule.value = value;
    schedule.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => document.querySelector("output").textContent === expected);
    if (!schedule.selectedOptions[0].textContent.endsWith("(" + expected.split(",").length + ")")) throw Error("Wrong schedule count");
  }
  let opened;
  const originalStartAt = "2099-01-01T10:00:00";
  window.fetch = async () => Response.json(["10:00", "11:00", "", "10:00"].map((time,i) => ({
    ...(i === 0 ? { endDate: "2099-01-02", endTime: "00:30" } : {}),
    appointmentId: String(i), originalStartAt, date: i === 3 ? "2099-01-02" : "2099-01-01", time, title: "Worship"
  })));
  const showLinks = service => root.render(<EventListCalendarLinks service={{ eventDate: "2099-01-01", startTime: "10:00:00", ...service }}
    departmentId="site" eventId="linked" calendars={["Church"]} onOpen={target => { opened = target; }} />);
  showLinks({});
  await waitFor(() => document.querySelector(".event-row-calendars summary"));
  document.querySelector(".event-row-calendars summary").click();
  const warnings = () => [...document.querySelectorAll(".event-calendar-link-actions strong")].map(el => el.textContent).join();
  await waitFor(() => warnings() === "Different start time,Different start time,Different date");
  document.querySelectorAll(".event-calendar-link-actions button")[3].click();
  if (opened.originalStartAt !== originalStartAt || opened.date !== "2099-01-02") throw Error("Wrong moved appointment");
  showLinks({endTime: "00:45"});
  await waitFor(() => warnings().startsWith("Different end time,"));
  if (!document.querySelector(".event-calendar-link-actions button").textContent.includes("00:30")) throw Error("Missing end time");
  showLinks({endTime: "00:30"});
  await waitFor(() => warnings() === "Different start time,Different start time,Different date");
  showLinks({cancelledAt: "2098-12-30"});
  await waitFor(() => warnings() === Array(4).fill("Service cancelled").join());
  const day = new Date().toISOString().slice(0,10);
  const original = day + "T08:00:00", moved = day + "T11:00:00", end = day + "T12:00:00";
  const generation = [], confirmations = [];
  let movedService = false;
  let registrationAttempts = 0;
  let approve = false;
  window.confirm = message => { confirmations.push(message); return approve; };
  window.fetch = async (url, options) => {
    if (url === "/api/events?eventId=new-service") return Response.json([{
      id:"new-service", title:"Moved worship", kind:"service", eventDate:day, startTime:"11:00", endTime:"12:00",
      assetIds:[], location:"Hall", timePlan:[], positions:[
        {name:"Pastor",contactId:"minister",assigneeName:"Taylor Example",responseStatus:"accepted"},
        {name:"Audio",contactId:"engineer",assigneeName:"Morgan Example",responseStatus:"pending"}
      ]
    }]);
    if (url.endsWith("/calendars")) return Response.json([{id:"public",name:"Community",scope:"community",color:"#112233",canManage:true,defaultServicePlanTemplateId:"plan"}]);
    if (url.endsWith("/choices")) return Response.json({groups:[],signupGroupsAvailable:true,signupGroups:[],events:[],resourceBookings:[],canSelectPeople:false,
      servicePlanTemplates:[{id:"plan",name:"Sunday",positions:[{name:"Audio"}]},{id:"evening",name:"Evening",positions:[{name:"Music"}]}]});
    if (url.includes("/appointments?")) return Response.json([{appointmentId:"series",calendarId:"public",calendarScope:"community",
      signupToken:"registration-example",signupGroupName:"Sunday signup",calendarName:"Community",calendarColor:"#112233",title:"Moved worship",originalOccurrenceStartAt:original,occurrenceStartAt:moved,
      occurrenceEndAt:end,seriesStartsAt:original,seriesEndsAt:end,startsAt:moved,endsAt:end,displayStartsAt:moved,displayEndsAt:end,
      recurrence:{frequency:"daily",interval:1},timeZone:"UTC",canManage:true,tags:[],resourceBookingIds:[],resourceBookings:[],description:"",place:"Hall",url:"",subtitle:""}]);
    if (url.endsWith("/appointments/series/registration-groups/preview")) return Response.json({
      eligible:[{original,startsAt:moved},{original:day+"T15:00:00",startsAt:day+(registrationAttempts ? "T16:00:00" : "T15:00:00")}],alreadyLinked:0,skippedCancelled:1,skippedInternal:0
    });
    if (url.endsWith("/appointments/series/registration-groups/selected")) {
      if (++registrationAttempts === 1) return Response.json({ error: "Registration dates changed" }, { status: 409 });
      if (JSON.parse(options.body).expectedDates.join()!==original+"/"+moved) throw Error("Wrong registration date");
      return Response.json({
      created:1,alreadyLinked:0,skippedCancelled:1,skippedInternal:0,generated:[{original,startsAt:moved,groupId:"draft-group"}]
    }); }
    if (url.endsWith("/appointments/series/service-events")) {
      const body = JSON.parse(options.body);
      generation.push(body);
      if (!body.originalStartAt) {
        if (movedService && body.selectedSchedules?.includes("17"))
          return Response.json({error:"Selected service dates changed. Preview the dates again."},{status:409});
        const dates=["08","15",movedService ? "18" : "17"].map(hour=>({original:day+"T"+hour+":00:00", date:hour==="15" ? new Date(Date.parse(day+"T00:00:00Z")+86400000).toISOString().slice(0,10) : day, startTime:hour==="15" ? "08:00" : hour+":00",endTime:hour==="15" ? "08:30" : hour+":30",schedule:hour,allowsPublicSignup:hour!=="15"})).filter(row=>!body.selectedSchedules || body.selectedSchedules.includes(row.schedule));
        return Response.json({planned:dates.length,dates,generated:body.preview ? undefined : dates.map(row=>({...row,eventId:"service-"+row.schedule,title:"Generated "+row.schedule})),created:body.preview ? 0 : dates.length,alreadyLinked:0,skippedCancelled:0});
      }
      return Response.json({generated:body.preview ? undefined : [{original,date:day,startTime:"11:00",eventId:"new-service"}],planned:1,originalStartAt:original,schedule:"confirmed-time",occurrence:{title:"Advent",location:"Chapel",date:day,startTime:"11:00",endTime:"00:30"},alreadyLinked:0,skippedCancelled:0,created:1});
    }
    return Response.json([]);
  };
  root.render(<ChurchCalendarModule departmentId="dept" accountId="me" csrfToken="test" department={{timeZone:"UTC"}}
    language="en" onNavigateEntity={(kind,id)=>{ navigation=[kind,id]; }} canManageSite state="" onStateChange={()=>{}} />);
  const findButton = label => [...document.querySelectorAll("button")].find(item=>item.textContent.includes(label));
  await waitFor(()=>findButton("Moved worship"));
  findButton("Moved worship").click();
  const single = () => findButton("Preview this occurrence only");
  await waitFor(()=>single() && !single().disabled);
  const section = label => [...document.querySelectorAll('[aria-label="Appointment sections"] button')].find(b=>b.textContent===label);
  const switchTo = async name => {
    section(name).click();
    await waitFor(()=>section(name).getAttribute("aria-pressed")==="true");
  };
  const title = document.querySelector('[data-appointment-section="Calendar"] input[maxlength="160"][required]');
  const scope = [...document.querySelectorAll("select")].find(s=>s.querySelector('option[value="occurrence"]'));
  if (section("Resources")) throw Error("Unexpected empty resource section");
  scope.value="series";
  scope.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>section("Resources"));
  await switchTo("Resources");
  if (single().getClientRects().length || title.getClientRects().length) throw Error("Unrelated fields visible in resources");
  scope.value="occurrence";
  scope.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>!section("Resources") && section("All").getAttribute("aria-pressed")==="true");
  await switchTo("Registration");
  const signup = () => document.querySelector('[data-appointment-section="Registration"] a[href="/join-group/registration-example"]');
  if (!signup()?.getClientRects().length) throw Error("Missing registration link");
  if (!document.querySelector('[data-appointment-section="Registration"] select').getClientRects().length) throw Error("Missing registration");
  await switchTo("Events");
  title.setCustomValidity("Check calendar title");
  title.form.reportValidity();
  await waitFor(()=>title.getClientRects().length && section("All").getAttribute("aria-pressed")==="true");
  title.setCustomValidity("");
  await switchTo("Calendar");
  if (!title.getClientRects().length || single().getClientRects().length) throw Error("Unexpected calendar fields");
  await switchTo("Events");
  if (!single().getClientRects().length || title.getClientRects().length || title.value!=="Moved worship") throw Error("Draft changed while switching sections");
  single().click();
  await waitFor(()=>confirmations.length && !single().disabled);
  if (generation.length !== 1 || !generation[0].preview || !confirmations[0].includes("11:00–00:30 (+1)") || !confirmations[0].includes("Chapel")) throw Error("Unexpected preview " + confirmations);
  approve = true;
  single().click();
  await waitFor(()=>generation.length === 3);
  if (generation[2].preview || generation[2].expectedSchedule !== "confirmed-time" || generation.some(body=>body.originalStartAt !== original || body.templateId !== "plan" || body.throughDate !== day))
    throw Error("Wrong occurrence request " + JSON.stringify(generation));
  const createdLink = () => [...document.querySelectorAll("summary")].find(s=>s.textContent.includes("Created services (1)"))?.parentElement.querySelector("button");
  await waitFor(()=>createdLink() && !createdLink().disabled);
  if (![...document.querySelectorAll("select")].some(field=>field.value==="new-service" && field.closest("label")?.textContent.includes("Link service/event")))
    throw Error("Generated event missing from the appointment draft");
  const editorTeam = document.querySelector('[data-appointment-section="Events"] .church-calendar-list-links details');
  if (!editorTeam?.getClientRects().length || signup().getClientRects().length) throw Error("Wrong links in event editor");
  editorTeam.querySelector("summary").click();
  await waitFor(()=>editorTeam.textContent.includes("Taylor Example") && editorTeam.textContent.includes("Morgan Example"));
  await switchTo("Registration");
  if (editorTeam.getClientRects().length || !signup().getClientRects().length) throw Error("Wrong registration view");
  await switchTo("Events");
  if (!editorTeam.open) throw Error("Staffing view lost on section switch");
  createdLink().click();
  if (navigation.join() !== "event,new-service") throw Error("Unexpected generated service link");
  await switchTo("Registration");
  const generateGroups = () => findButton("Preview groups");
  await waitFor(()=>generateGroups() && !generateGroups().disabled);
  generateGroups().click();
  const createGroups = () => findButton("Create draft groups (");
  await waitFor(()=>createGroups());
  if (!document.querySelector('[aria-label="Planned registration dates"]').textContent.includes("moved from "+day+" 08:00")) throw Error("Missing original date");
  findButton("Cancel preview").click();
  await waitFor(()=>!createGroups());
  if (!signup()) throw Error("Preview cancellation changed the registration");
  generateGroups().click();
  await waitFor(()=>createGroups());
  if (!createGroups().textContent.includes("(2)")) throw Error("Missing selected dates");
  findButton("Clear dates").click();
  await waitFor(()=>createGroups().disabled);
  findButton("Select all dates").click();
  await waitFor(()=>createGroups().textContent.includes("(2)"));
  document.querySelectorAll('[aria-label="Planned registration dates"] input')[1].click();
  await waitFor(()=>createGroups().textContent.includes("(1)"));
  await switchTo("Events");
  findButton("Preview service dates").click();
  await waitFor(()=>findButton("Select matching registration dates")?.textContent.includes("(1/1)"));
  const linkReview = document.querySelector(".calendar-series-links");
  linkReview.querySelector("summary").click();
  const gap = linkReview.querySelector("select");
  const filterReview = value => {
    gap.value=value;
    gap.dispatchEvent(new Event("change",{bubbles:true}));
  };
  const selectShown = () => findButton("Select shown dates in service preview");
  filterReview("both");
  await waitFor(()=>selectShown()?.disabled);
  filterReview("missingService");
  await waitFor(()=>selectShown()?.textContent.includes("(1/1)"));
  selectShown().click();
  await waitFor(()=>[...document.querySelectorAll('[aria-label="Planned service dates"] input')].map(el=>Number(el.checked)).join("")==="100");
  findButton("Select all services").click();
  findButton("Select matching registration dates").click();
  const selectedMask = name => [...document.querySelectorAll('[aria-label="Planned '+name+' dates"] input')].map(el=>Number(el.checked)).join("");
  await waitFor(()=>selectedMask("service")==="100");
  document.querySelectorAll('[aria-label="Planned service dates"] input')[2].click();
  await waitFor(()=>selectedMask("service")==="101");
  await switchTo("Registration");
  findButton("Select all dates").click();
  await waitFor(()=>selectedMask("registration")==="11");
  filterReview("missingGroup");
  await waitFor(()=>findButton("Select shown dates in registration preview")?.textContent.includes("(1/1)"));
  findButton("Select shown dates in registration preview").click();
  await waitFor(()=>selectedMask("registration")==="10");
  findButton("Select all dates").click();
  await waitFor(()=>selectedMask("registration")==="11");
  const copyDates = findButton("Select matching service dates");
  if (!copyDates.textContent.includes("(1/2)")) throw Error("Unmatched service counted");
  copyDates.click();
  await waitFor(()=>selectedMask("registration")==="10");
  if (generation.length!==4 || !generation[3].preview) throw Error("Selection created a service");
  await switchTo("Events");
  findButton("Close service preview").click();
  await waitFor(()=>findButton("Preview service dates"));
  await switchTo("Registration");
  findButton("Select all dates").click();
  await waitFor(()=>selectedMask("registration")==="11");
  createGroups().click();
  await waitFor(()=>document.body.innerText.includes("Registration dates changed") && createGroups()?.disabled);
  findButton("Refresh group dates").click();
  await waitFor(()=>selectedMask("registration")==="10" && !createGroups().disabled);
  if (registrationAttempts !== 1 || !document.body.innerText.includes("Unchanged dates still selected (1/2)"))
    throw Error("Changed registration selected or retried automatically");
  findButton("Refresh group dates").click();
  await waitFor(()=>document.body.innerText.includes("Unchanged dates still selected (1/1)"));
  if (selectedMask("registration")!=="10") throw Error("Excluded registration was reselected");
  createGroups().click();
  const draftLink = () => [...document.querySelectorAll("summary")].find(s=>s.textContent.includes("Draft registration groups (1)"))?.parentElement;
  await waitFor(()=>draftLink()?.textContent.includes(day + " 11:00"));
  if (![...document.querySelectorAll("select")].some(field=>field.value==="draft-group") || signup())
    throw Error("Draft signup group missing or published");
  draftLink().querySelector("button").click();
  if (navigation.join() !== "group,draft-group") throw Error("Wrong draft group link");
  draftLink().querySelector(".paired-occurrence-link").click();
  if (navigation.join() !== "event,new-service") throw Error("Wrong service for moved registration");
  generateGroups().click();
  await waitFor(()=>createGroups());
  findButton("Cancel preview").click();
  await waitFor(()=>!createGroups());
  if (!draftLink()?.querySelector(".paired-occurrence-link")) throw Error("Lost draft group during second preview");
  await switchTo("Events");
  findButton("Preview service dates").click();
  const reviewDates=()=>findButton("Review selected services");
  await waitFor(()=>reviewDates()?.textContent.includes("(3)"));
  const shortcuts = document.querySelector(".service-date-shortcuts");
  const chooseDates = value => {
    shortcuts.value = value;
    shortcuts.dispatchEvent(new Event("change", { bubbles: true }));
  };
  const checkedServices = () => [...document.querySelectorAll('[aria-label="Planned service dates"] input')].map(input => Number(input.checked)).join("");
  chooseDates("time:08:00");
  await waitFor(() => checkedServices() === "110");
  chooseDates([...shortcuts.options].find(option => option.value.startsWith("both:")).value);
  await waitFor(() => checkedServices() === "100");
  chooseDates("time:17:00");
  await waitFor(() => checkedServices() === "001");
  const weekday = [...shortcuts.options].find(option => option.value.startsWith("day:") && option.textContent.includes("(2)"));
  chooseDates(weekday.value);
  await waitFor(() => checkedServices() === "101");
  findButton("Clear services").click();
  await waitFor(()=>reviewDates().disabled);
  findButton("Select all services").click();
  await waitFor(()=>reviewDates().textContent.includes("(3)"));
  const signupToggle = [...document.querySelectorAll("label")].find(label=>label.textContent.includes("Enable public event registration")).querySelector("input");
  signupToggle.click();
  await waitFor(()=>document.querySelectorAll('[aria-label="Planned service dates"] input')[1].disabled);
  if (shortcuts.querySelector('option[value^="both:"]') || !shortcuts.querySelector('option[value="time:08:00"]').textContent.includes("(1)") || !reviewDates().textContent.includes("(2)"))
    throw Error("Internal service selected for public registration");
  signupToggle.click();
  await waitFor(()=>reviewDates().textContent.includes("(3)"));
  document.querySelectorAll('[aria-label="Planned service dates"] input')[1].click();
  await waitFor(()=>reviewDates().textContent.includes("(2)"));
  movedService = true;
  reviewDates().click();
  await waitFor(()=>generation.length===6 && document.body.innerText.includes("Selected service dates changed") && !findButton("Refresh service dates").disabled);
  if (!generation[5].preview || checkedServices()!=="101") throw Error("Stale review created services or changed selection");
  findButton("Refresh service dates").click();
  await waitFor(()=>generation.length===7 && checkedServices()==="100");
  if (!generation[6].preview || generation[6].selectedSchedules) throw Error("Refresh must preview all dates without creating services");
  document.querySelectorAll('[aria-label="Planned service dates"] input')[2].click();
  await waitFor(()=>checkedServices()==="101");
  reviewDates().click();
  await waitFor(()=>generation.length===9 && checkedServices()==="0" && reviewDates()?.disabled);
  if (generation[8].preview || !generation[7].preview || generation.slice(-2).some(body=>body.selectedSchedules.join()!=="08,18"))
    throw Error("Wrong service date selection");
  const templateSelect = [...document.querySelectorAll("select")].find(el => el.value==="plan" && el.querySelector('option[value="evening"]'));
  templateSelect.value = "evening";
  templateSelect.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>templateSelect.value==="evening");
  findButton("Select all services").click();
  await waitFor(()=>reviewDates().textContent.includes("(1)") && !reviewDates().disabled);
  reviewDates().click();
  await waitFor(()=>generation.length===11 && !reviewDates());
  if (generation.slice(-2).some(body=>body.templateId!=="evening" || body.selectedSchedules.join()!=="15" || body.staffAssignments?.length))
    throw Error("Previous template or dates carried over");
  const history = [...document.querySelectorAll("details")].find(item => item.querySelector(":scope > summary")?.textContent.includes("Created services"));
  if (!history || !["08","15","18"].every(hour => history.textContent.includes("Generated " + hour)))
    throw Error("Lost links to earlier generated services");
  const pairedGroups = history.querySelectorAll(".paired-occurrence-link");
  if (pairedGroups.length !== 1 || !pairedGroups[0].closest("li").textContent.includes("Generated 08"))
    throw Error("Draft group linked to unrelated service");
  pairedGroups[0].click();
  if (navigation.join() !== "group,draft-group") throw Error("Wrong registration from service");
  const beforeReopen = window.fetch;
  const bookingDecisions = [], timeChanges = [];
  const future = new Date(Date.now()+86400000).toISOString().slice(0,10);
  window.fetch = async (url, options) => {
    if (url.endsWith("/resource-bookings/f/time")) {
      timeChanges.push({ url:decodeURIComponent(url), ...JSON.parse(options.body) });
      if (timeChanges.length===1) return Response.json({error:"Booking changed elsewhere"},{status:409});
      return Response.json({status:"approved"});
    }
    if (url.endsWith("/resource-bookings/e/status")) {
      bookingDecisions.push({ url:decodeURIComponent(url), ...JSON.parse(options.body) });
      return Response.json({});
    }
    const response = await beforeReopen(url, options);
    if (!String(url).includes("/appointments?")) return response;
    const [saved] = await response.json();
    return Response.json([
      { ...saved, linkedEventId:"new-service", signupGroupId:"draft-group", signupGroupName:"Saved group", resourceWindow:{startsAt:future+"T11:00:00Z",endsAt:future+"T12:00:00Z"},
        resourceBookings:[{ id:"a", name:"Main hall", scope:"series", status:"approved", coverage:"full",timeMismatch:true },
          { id:"b", name:"Stage", scope:"occurrence", status:"declined" },
          { id:"f", name:"Piano", scope:"occurrence",status:"approved",canManageStatus:true,coverage:"full",timeMismatch:timeChanges.length<2,
            startsAt:future+["T10:00:00Z","T09:30:00Z","T11:00:00Z"][timeChanges.length], endsAt:future+(timeChanges.length>=2 ? "T12:00:00Z" : "T13:00:00Z"),locationZone:"UTC",leadInMinutes:30,cleanupMinutes:15 }] },
      { ...saved, originalOccurrenceStartAt:day+"T15:00:00", occurrenceStartAt:day+"T15:00:00",
        title:"Later service", resourceBookings:[
          {id:"c", name:"Mixer", scope:"occurrence",status:"requested",coverage:"partial"},
          {id:"d", canManageStatus:true, name:"Projector", scope:"occurrence",status:"requested",coverage:"full"}], linkedEventId:"later", linkedEventCancelled:true, canManage:false,
        signupGroupId:"private", signupGroupName:"Private group" },
      { ...saved, title:"Evening", originalOccurrenceStartAt:day+"T17:00:00", occurrenceStartAt:day+"T18:00:00",
        resourceBookings:[{id:"e", name:"Chairs", scope:"occurrence",canManageStatus:true,status:bookingDecisions.length ? "approved" : "requested",coverage:"full"}]},
      { ...saved, title:"Late prayer", originalOccurrenceStartAt:day+"T20:00:00", occurrenceStartAt:day+"T20:00:00",resourceBookings:[] },
      { ...saved, appointmentId:"unrelated", title:"Unrelated service", linkedEventId:"other" },
    ]);
  };
  root.render(<ChurchCalendarModule key="reopened" departmentId="dept" accountId="me" csrfToken="test" department={{timeZone:"UTC",role:"site_admin",enabledModules:["resource-scheduler"]}}
    language="en" onNavigateEntity={(kind,id)=>{ navigation=[kind,id]; }} canManageSite state="" onStateChange={()=>{}} />);
  await waitFor(()=>!history.isConnected && findButton("Moved worship"));
  findButton("Moved worship").click();
  await waitFor(()=>document.querySelector(".calendar-series-links"));
  await switchTo("Registration");
  const seriesLinks = document.querySelector(".calendar-series-links");
  seriesLinks.querySelector("summary").click();
  const persistedLinks = seriesLinks.querySelectorAll("button");
  if (persistedLinks.length!==3 || seriesLinks.textContent.includes("Private group") || seriesLinks.textContent.includes("Unrelated") ||
      !seriesLinks.textContent.includes(dutyLabels.en.cancelled)) throw Error("Wrong saved occurrence links " + seriesLinks.textContent);
  for (const [i, expected] of ["event,new-service","group,draft-group","event,later"].entries()) {
    persistedLinks[i].click();
    if (navigation.join() !== expected) throw Error("Wrong persisted link " + navigation);
  }
  const review = seriesLinks.querySelector("select");
  if (!review.textContent.includes("No visible signup group (2)") || seriesLinks.querySelectorAll("li").length!==4)
    throw Error("Series gap review included restricted groups or skipped unlinked dates");
  for (const [value, title] of [["missingService","Evening"],["missingGroup","Evening"],["both","Saved group"],["cancelled","Later service"]]) {
    review.value=value;
    review.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>seriesLinks.querySelectorAll("li").length===(value.startsWith("missing") ? 2 : 1) && seriesLinks.querySelector("li").textContent.includes(title));
  }
  await switchTo("Resources");
  const comparison = document.querySelector(".booking-time-comparison");
  if (!comparison?.textContent.includes("11:00") || !comparison.textContent.includes("12:00") ||
      !comparison.textContent.includes("10:30") || !comparison.textContent.includes("12:15") ||
      !comparison.parentElement.textContent.includes("09:30") || !comparison.parentElement.textContent.includes("13:15"))
    throw Error("Missing buffered time comparison " + comparison?.textContent);
  const bookings = document.querySelector(".calendar-series-bookings");
  bookings.querySelector("summary").click();
  const filterBookings = bookings.querySelector("select");
  if (!filterBookings.textContent.includes("Pending approval (2)") || bookings.querySelectorAll("li").length!==4)
    throw Error("Count booking dates once");
  for (const [value, expected] of [["unbooked","Late prayer"],["inactive","Moved worship"],["mismatch","Moved worship"],["incomplete","Later service"]]) {
    filterBookings.value=value;
    filterBookings.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>bookings.querySelectorAll("li").length===1 && bookings.querySelector("li").textContent.includes(expected));
  }
  const resourceSummary = bookings.querySelector("li summary");
  if (!resourceSummary.textContent.includes("2 pending resource bookings") || !resourceSummary.textContent.includes("1 with incomplete"))
    throw Error("Booking approval and time coverage must be counted separately");
  resourceSummary.click();
  await waitFor(()=>bookings.textContent.includes("Mixer") && bookings.textContent.includes("Projector"));
  if (bookings.textContent.includes("Stage") || bookings.textContent.includes("Approve reservation")) throw Error("Wrong resource or permission");
  const action = (row, text) => [...row.querySelectorAll("button")].find(button=>button.textContent===text);
  action(bookings,"Open booking").click();
  if (navigation.join()!=="booking,c") throw Error("Wrong booking link");
  filterBookings.value="pending";
  filterBookings.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>bookings.querySelectorAll("li").length===2);
  const evening = bookings.querySelectorAll("li")[1];
  evening.querySelector("summary").click();
  await waitFor(()=>action(evening,"Approve reservation"));
  action(evening,"Approve reservation").click();
  await waitFor(()=>action(evening,"Confirm approval"));
  if (bookingDecisions.length) throw Error("Approval before confirmation");
  action(evening,"Confirm approval").click();
  await waitFor(()=>bookingDecisions.length===1 && filterBookings.textContent.includes("Pending approval (1)"));
  if (!bookingDecisions[0].url.endsWith("/series/occurrences/"+day+"T17:00:00/resource-bookings/e/status") ||
      bookingDecisions[0].expectedStatus!=="requested" || bookingDecisions[0].status!=="approved" || bookings.textContent.includes("Evening"))
    throw Error("Wrong series booking approval");
  findButton("Match appointment time").click();
  await waitFor(()=>findButton("Confirm time change"));
  if (timeChanges.length || !document.body.innerText.includes("return to pending review")) throw Error("Missing approval warning or premature move");
  findButton("Confirm time change").click();
  await waitFor(()=>findButton("Refresh booking details"));
  if (findButton("Confirm time change") || !document.body.innerText.includes("Booking changed elsewhere")) throw Error("Stale confirmation still active");
  findButton("Refresh booking details").click();
  await waitFor(()=>findButton("Match appointment time"));
  if (timeChanges.length!==1) throw Error("Refresh retried the move");
  findButton("Match appointment time").click();
  await waitFor(()=>findButton("Confirm time change"));
  findButton("Confirm time change").click();
  await waitFor(()=>timeChanges.length===2 && !findButton("Match appointment time"));
  const change = timeChanges[1];
  if (change.previousStart!==future+"T09:30:00Z") throw Error("Used stale booking time");
  if (!change.url.endsWith("/series/occurrences/"+original+"/resource-bookings/f/time") ||
      change.startsAt!==future+"T11:00:00Z" || change.previousEnd!==future+"T13:00:00Z" ||
      change.expectedStatus!=="approved" || change.leadInMinutes!==30 || change.cleanupMinutes!==15)
    throw Error("Incorrect calendar time alignment");
  root.unmount();
  async function testCalendarLinks() {
    const editor = createRoot(document.getElementById("root"));
    const writes = [];
    let reviews = 0;
    const calendars = ["Music", "Tech", "Private"].map(id => ({ id, name: id, canManage: id !== "Private", scope: "community" }));
    window.fetch = async (url, options) => {
      if (url.endsWith("/calendars")) return Response.json(calendars);
      if (options.method === "POST" || options.method === "PUT") {
        writes.push([url, JSON.parse(options.body)]);
        if (writes.length === 3) return Response.json({error:"Appointment changed"}, {status:409});
        return Response.json({});
      }
      if (url.endsWith("?mode=linked") && ++reviews === 1) return Response.json([{ title: null }]);
      return Response.json([{ id:"tech-slot", version:String(2 + reviews), date:"2027-02-01", time:"23:30",
        title:"Setup", allDay:false, internalOnly:true }]);
    };
    let refreshes = 0;
    editor.render(<EventCalendarCreate event={{id:"service",title:"Sunday",eventDate:"2027-02-01",startTime:"23:30",endTime:"00:30"}}
      departmentId="dept" csrfToken="test" index={{calendars,eventsByCalendar:new Map()}} onRefresh={()=>refreshes++} />);
    await waitFor(()=>document.querySelector("summary"));
    document.querySelector("summary").click();
    await waitFor(()=>document.querySelector("select"));
    const choose = (n,value) => {
      const field = document.querySelectorAll("select")[n];
      field.value = value;
      field.dispatchEvent(new Event("change",{bubbles:true}));
    };
    const action = label => [...document.querySelectorAll("button")].find(el=>el.textContent.startsWith(label));
    choose(0,"Music");
    await waitFor(()=>action("Find existing"));
    action("Create linked").click();
    await waitFor(()=>refreshes===1);
    if (!document.querySelector('option[value="Tech"]') || document.querySelector('option[value="Music"],option[value="Private"]'))
      throw Error("Calendar selection after linking is incorrect");
    choose(0,"Tech");
    await waitFor(()=>action("Find existing"));
    action("Find existing").click();
    await waitFor(()=>document.querySelector('option[value="tech-slot"]'));
    choose(1,"tech-slot");
    await waitFor(()=>!action("Link existing").disabled);
    action("Link existing").click();
    await waitFor(()=>refreshes===2);
    if (writes.length!==2 || writes[0][1].endsAt!=="2027-02-02T00:30:00" || !writes[0][1].internalOnly ||
        !writes[1][0].endsWith("/Tech/candidates") || writes[1][1].version!=="2" || writes[1][1].appointmentId!=="tech-slot" ||
        document.querySelector("select")) throw Error("Incorrect multiple calendar links");
    const reviewTech = async () => {
      action("Review links · Tech").click();
      await waitFor(()=>action("Unlink appointment"));
      action("Unlink appointment").click();
      await waitFor(()=>action("Confirm unlink"));
    };
    action("Review links · Tech").click();
    await waitFor(()=>document.querySelector('[role="alert"]'));
    if (action("Unlink appointment")) throw Error("Malformed calendar links usable");
    await reviewTech();
    action("Keep link").click();
    await waitFor(()=>!action("Confirm unlink"));
    if (writes.length !== 2) throw Error("Cancelled unlink was submitted");
    action("Unlink appointment").click();
    await waitFor(()=>action("Confirm unlink"));
    action("Confirm unlink").click();
    await waitFor(()=>document.body.textContent.includes("Appointment changed"));
    if (action("Confirm unlink") || document.querySelector("select")) throw Error("Stale unlink still actionable");
    await reviewTech();
    action("Confirm unlink").click();
    await waitFor(()=>document.querySelector('option[value="Tech"]'));
    if (writes.length !== 4 || writes[2][1].version !== "4" || writes[3][1].version !== "5" ||
        writes[3][1].action !== "unlink" || writes[3][1].appointmentId !== "tech-slot" ||
        document.querySelector('option[value="Music"]') || !action("Review links · Music"))
      throw Error("Unlink changed the wrong calendar or reused outdated appointment data");
    editor.unmount();
  }
  await testCalendarLinks();
  document.body.textContent = "PASS calendar service team";
}
test().catch(error => { document.body.textContent = String(error); });
