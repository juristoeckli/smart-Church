import "./text-download.mjs";
import React from "react";
import {EventAbsencesModule} from "../../src/modules/event-absences/EventAbsencesModule";
import { matchesEventRoleTarget } from "../../src/staffing-directory";
import {createRoot} from "react-dom/client";
import {TeamAbsenceCalendar} from "../../src/modules/event-absences/TeamAbsenceCalendar";

const day="2027-02-01";
let opened, target, pendingLookup, mode="complete";
const root=createRoot(document.getElementById("root"));
window.fetch=async (path, options)=>{
  if(path.includes("role-conflicts?")){
    if (mode==="pendingLookup") {
      pendingLookup=options.signal;
      return new Promise((_,reject)=>options.signal.addEventListener("abort",()=>reject(new Error("Cancelled")),{once:true}));
    }
    const query=new URL(path,location.href).searchParams;
    if(query.get("dayKey")!=="second" || query.get("role")!=="Video" || query.get("response")!=="pending")throw Error("Wrong query");
    const row={eventId:"service",eventDate:day,role:"Video",category:"tech",startTime:"10:15",endTime:"11:30",roleNumber:4,contactId:"alex",responseStatus:"pending"};
    if (mode==="later" || mode==="split") {
      const first = query.get("page")==="1";
      const full = {...row,eventTitle:"Worship"};
      return Response.json([first ? {...full,startTime:mode==="later"?"08:00":"10:15"} :
        {...full,eventId:"evening",eventTitle:"Evening",roleNumber:7}],{headers:{"x-smart-church-has-more":String(first)}});
    }
    if (mode==="choose" || mode==="same") {
      const full={...row,eventTitle:"Worship",eventDate:day,room:"Hall",reason:"Private reason"};
      return Response.json([full,{...full,eventId:"other",...(mode==="choose"?{room:"Chapel",roleNumber:6}:{})}],
        {headers:{"x-smart-church-has-more":"false"}});
    }
    return Response.json(mode==="ambiguous"?[row,{...row,eventId:"other"}]:[row],{headers:{"x-smart-church-has-more":String(mode==="paged")}});
  }
  if (mode==="boundary") return Response.json({
    total:2,absentTotal:1,categories:["Tech"],hasMore:false,daily:{[day]:1},
    people:[{displayName:"Late duty",categories:["Tech"],dayKeys:{},conflictDayKeys:{[day]:"late"},absences:[]},
      {displayName:"Away",categories:["Tech"],dayKeys:{[day]:"away"},absences:[{startsOn:day,endsOn:day}]}],
    conflicts:{late:[{role:"Audio",category:"Tech",accepted:false,assigned:true,start:"23:30",end:"00:45"}]}
  });
  const page2=path.includes("page=2");
  if(page2 && mode==="waiting") return new Promise((_,reject)=>{
    options.signal.addEventListener("abort",()=>reject(new Error("Cancelled")),{once:true});
  });
  if(page2 && mode!=="duplicate")return Response.json({
    categories:["Tech"],hasMore:false,total:3,conflictsTruncated:mode==="truncated",
    people:[{displayName:"=Sam",categories:["Tech","tech","Music","Unrelated"],matchingCategories:["Tech","tech","Music"],matchingRoles:[{category:"Tech",role:"Lights"},{category:"Music",role:"Vocals"}],dayKeys:{[day]:"third"},absences:[{startsOn:day,endsOn:day}]}],
    conflicts:{third:[{role:"Lights",category:"Tech",accepted:true,start:"23:45",end:"00:31"}]}
  });
  return Response.json({
    total:3,categories:["Tech"], hasMore:!page2,
    people:["first","second"].map(key=>({displayName:"Alex Example",categories:["Tech"],matchingRoles:[{category:"tech",role:"video"},{category:"Tech",role:"Video"}],
      dayKeys:{[day]:key,...(key==="first" && path.includes("to=2027-02-07") ? {"2027-02-04":"away-next-day"} : {})},
      conflictDayKeys:key==="first" && path.includes("to=2027-02-07") ? {"2027-02-03":"midweek"} : undefined,absences:[{startsOn:day,endsOn:day}]})),
    conflictsTruncated:false,
    conflicts:{
      first:[{role:"Audio",category:"Tech",accepted:true,start:"10:00"}],
      second:[{role:"Video",category:"tech",accepted:false,start:"10:15"},{role:"Host",category:null,accepted:true,start:null}],
      midweek:[{role:"Keys",category:"Music",accepted:true,start:"18:00"},
        {role:"keys",category:"Music",accepted:false,start:"19:00"}],
      unrelated:[{role:"Hidden",category:"Private",accepted:true,start:"11:00"}]
    },
  });
};
async function waitFor(fn) {
  for(let n=0;n<80;n++) {
    if(fn())return;
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  throw Error(document.body.innerText.slice(-250));
}
async function test(){
  root.render(<TeamAbsenceCalendar initialDate={day} departmentId="demo" timeZone="UTC" revision={0}
    onOpenEventRole={(...args)=>{opened=args;}} onConflicts={(...args)=>{target=args;}}/>);
  await waitFor(()=>document.querySelector(".team-calendar table"));
  const panel=()=>document.querySelector(".team-calendar-summary");
  if(panel())throw Error("Conflicts displayed without opting in");
  const teamCounts = () => document.querySelector(".absence-team-counts");
  teamCounts().querySelector("summary").click();
  await waitFor(()=>teamCounts()?.querySelector("tbody tr"));
  if (!teamCounts().textContent.includes("Current page only") || teamCounts().querySelector("tbody tr").cells[1].textContent !== "2")
    throw Error("Wrong absence count for people with matching names");
  [...document.querySelectorAll(".team-calendar button")].find(button=>button.textContent==="Compare absences across all pages").click();
  await waitFor(()=>teamCounts()?.textContent.includes("All matching people"));
  if (panel() || teamCounts().querySelectorAll("tbody tr").length !== 2) throw Error("Team totals depend on conflict view");
  teamCounts().querySelector("summary").click();
  document.querySelector(".team-calendar input[type=checkbox]").click();
  await waitFor(panel);
  let file, blob, printed;
  URL.createObjectURL = data => { blob = data; return "blob:report"; };
  HTMLAnchorElement.prototype.click = function() { file = this.download; };
  window.open = () => {
    const doc = document.implementation.createHTMLDocument();
    return { document: doc, focus() {}, print() { printed = doc; } };
  };
  panel().querySelector(".conflict-csv").click();
  const page = await blob.text();
  if (!file.startsWith("duty-conflicts-page-") || page.split("\r\n").length !== 4 ||
      /Lights|Hidden|first|second/.test(page)) throw Error("Incorrect page export " + page);
  const startFilter = () => panel().querySelector(".conflict-time");
  if ([...startFilter().options].map(option => option.value).join("|") !== "|10:00|10:15|all-day")
    throw Error("Hidden or missing conflict times");
  const chooseStart = async value => {
    startFilter().value = value;
    startFilter().dispatchEvent(new Event("change", { bubbles:true }));
    await waitFor(() => panel().querySelector(".conflict-csv").textContent.includes(value ? "(1)" : "(3)"));
  };
  await chooseStart("10:15");
  panel().querySelector(".conflict-csv").click();
  const timedReport = await blob.text();
  if (!timedReport.includes("Video") || /Host|Audio/.test(timedReport) ||
      !panel().querySelector(".conflict-response option[value=accepted]").disabled) throw Error("Wrong timed conflict scope");
  const anonymousTime = panel().querySelector('input[type="checkbox"]');
  anonymousTime.click();
  await waitFor(() => anonymousTime.checked && !panel().textContent.includes("Alex Example"));
  panel().querySelector(".conflict-csv").click();
  const timedTotals = await blob.text();
  if (startFilter() || /10:15|Alex Example/.test(timedTotals) || !panel().querySelector(".conflict-csv").textContent.includes("(3)")) throw Error("Time filter leaked into anonymous totals");
  anonymousTime.click();
  await waitFor(() => panel().textContent.includes("Alex Example"));
  if (startFilter()?.value !== "10:15") throw Error("Named report lost its time selection");
  await chooseStart("all-day");
  await waitFor(() => panel().querySelector(".conflict-response option[value=pending]").disabled);
  panel().querySelector(".conflict-csv").click();
  const allDayReport = await blob.text();
  if (!allDayReport.includes("Host") || /Video|Audio/.test(allDayReport)) throw Error("Wrong all-day scope");
  await chooseStart("");
  const groups=panel().querySelectorAll("details");
  if(groups.length!==2 || !panel().querySelector("summary").textContent.includes("(3)") ||
     groups[0].querySelectorAll("button").length!==4 || panel().textContent.includes("Hidden"))throw Error("Wrong conflict grouping");
  groups[0].querySelectorAll("button")[2].click();
  if(target.join()!==[day,day,"Tech","Alex Example",false,"second","Video","pending"].join())throw Error("Wrong conflict target");
  const jump=groups[0].querySelectorAll("button")[3];
  jump.click();
  await waitFor(()=>opened);
  if(opened[0]!=="service" || opened[1].roleNumber!==4 || opened[1].contactId!=="alex")throw Error("Wrong role");
  opened=target=null;
  mode="choose";
  jump.click();
  const picker=()=>panel().querySelector(".conflict-position-picker");
  await waitFor(picker);
  if(opened || target || picker().querySelectorAll("button").length!==2 || !picker().textContent.includes("Chapel") ||
    picker().textContent.includes("Private reason")) throw Error("Unsafe position choices");
  picker().querySelectorAll("button")[1].click();
  await waitFor(()=>opened && !picker());
  if(opened[0]!=="other" || opened[1].roleNumber!==6 || opened[1].contactId!=="alex")throw Error("Wrong conflict choice");
  const slot={name:"Video",category:"tech",contactId:"alex",sourceResponseStatus:"pending"};
  const service={eventDate:day,startTime:"10:15:00",endTime:"11:30:00",positions:[null,null,null,null,null,slot]};
  const reportTarget = {roleNumber:6,role:"Video",category:"tech",assignmentLabel:"Alex",report:{date:day,response:"requested"}};
  const reported = {...service,positions:[{...slot,assigneeName:"Alex"},null,null,null,null,{...slot,assigneeName:"Alex"}]};
  if (!matchesEventRoleTarget(reported,reportTarget)) throw Error("Valid report slot rejected");
  for (const change of [{assigneeName:"Sam"},{responseStatus:"accepted"},{category:"Stage"},{name:"Audio"}]) {
    if (matchesEventRoleTarget({...reported,positions:[...reported.positions.slice(0,5),{...reported.positions[5],...change}]},reportTarget))
      throw Error("Stale report slot accepted");
  }
  if(!matchesEventRoleTarget(service,opened[1]))throw Error("Matching position rejected");
  for(const change of [{category:"Stage"},{responseStatus:"accepted"},{contactId:"other"},{name:"Audio"}]){
    if(matchesEventRoleTarget({...service,positions:[...service.positions.slice(0,5),{...slot,...change}]},opened[1]))
      throw Error("Stale conflict followed");
  }
  for(const change of [{cancelledAt:day},{eventDate:"2027-02-02"},{startTime:"11:00"},{endTime:"11:29"},{isAllDay:true}]){
    if(matchesEventRoleTarget({...service,...change},opened[1]))throw Error("Stale event followed");
  }
  mode="later";
  opened=target=null;
  jump.click();
  await waitFor(()=>opened);
  if (opened[0]!=="evening" || opened[1].roleNumber!==7) throw Error("Missed second conflict page");
  mode="split";
  opened=target=null;
  jump.click();
  await waitFor(()=>picker());
  if (opened || target || picker().querySelectorAll("button").length!==2) throw Error("Missing paged choices");
  picker().querySelectorAll("button")[1].click();
  await waitFor(()=>opened && !picker());
  if (opened[0]!=="evening") throw Error("Wrong paged choice");
  for(mode of ["ambiguous","paged","same"]){
  opened=target=null;
  jump.click();
  await waitFor(()=>target);
  if(opened || target[5]!=="second")throw Error("Ambiguous position opened");
  }
  mode="complete";
  const action=text=>[...document.querySelectorAll(".team-calendar button")].find(button=>button.textContent===text);
  const all=()=>action("Duty conflicts across all pages");
  all().click();
  await waitFor(()=>panel()?.textContent.includes("Lights"));
  teamCounts().querySelector("summary").click();
  await waitFor(()=>teamCounts()?.querySelector("tbody tr"));
  const namesButton = teamCounts().querySelector('button[aria-label^="Show names · Music"]');
  namesButton.click();
  await waitFor(()=>teamCounts().querySelector(".absence-team-names li"));
  if (teamCounts().querySelectorAll(".absence-team-names li").length !== 1 ||
      !teamCounts().querySelector(".absence-team-names").textContent.includes("=Sam") ||
      teamCounts().querySelector(".absence-team-names button") || teamCounts().textContent.includes("Unrelated")) throw Error("Team day scope");
  action("Absences by team · CSV").click();
  const countsCsv = await blob.text();
  if (/Sam|Alex|third|first|second/.test(countsCsv) || !countsCsv.includes('"Tech","3","3"') || !countsCsv.includes('"Music","1","1"'))
    throw Error("Unexpected absence totals " + countsCsv);
  action("Print team counts").click();
  if (printed.querySelectorAll("tbody tr").length !== 2 || /Sam|Alex/.test(printed.body.textContent)) throw Error("Team totals print");
  teamCounts().querySelector("input").click();
  await waitFor(()=>teamCounts().querySelectorAll("tbody tr").length===3);
  if (teamCounts().querySelector(".absence-team-names")) throw Error("Stale team selection");
  teamCounts().querySelector('button[aria-label^="Show names · Tech · Video"]').click();
  await waitFor(()=>teamCounts().querySelector(".absence-team-names button"));
  const dutyLink = teamCounts().querySelector(".absence-team-names button");
  if (teamCounts().querySelectorAll(".absence-team-names button").length !== 2 || !dutyLink.textContent.includes("10:15 · Video"))
    throw Error("Mixed role conflicts");
  dutyLink.click();
  if (target[5] !== "second" || target[6] !== "Video" || target[7] !== "pending") throw Error("Wrong same-name volunteer " + target);
  target = undefined;
  const teamJump = teamCounts().querySelector(".absence-team-names button[aria-expanded]");
  mode="split";
  opened=null;
  teamJump.click();
  await waitFor(()=>teamCounts().querySelector(".conflict-position-picker"));
  const choices = teamCounts().querySelectorAll(".conflict-position-picker button");
  if (choices.length !== 2 || opened || target) throw Error("Wrong daily choices");
  choices[1].click();
  await waitFor(()=>opened);
  if (opened[0]!=="evening" || opened[1].roleNumber!==7) throw Error("Wrong daily position");
  mode="complete";
  opened=null;
  teamJump.click();
  await waitFor(()=>opened);
  if (opened[0]!=="service" || opened[1].roleNumber!==4) throw Error("Wrong direct daily position");
  opened=null;
  mode="pendingLookup";
  teamJump.click();
  await waitFor(()=>pendingLookup);
  teamCounts().querySelector('button[aria-label^="Show names · Tech · Video"]').click();
  await waitFor(()=>pendingLookup.aborted && !teamCounts().querySelector(".absence-team-names"));
  if (opened || target) throw Error("Closed summary triggered navigation");
  mode="complete";
  action("Absences by team and role · CSV").click();
  const rolesCsv = await blob.text();
  if (/Sam|Alex|third|first|second/.test(rolesCsv) || !rolesCsv.includes('"Tech · Video","2","2"') ||
      !rolesCsv.includes('"Music · Vocals","1","1"')) throw Error(rolesCsv);
  action("Print team counts").click();
  if (!printed.body.textContent.includes("Tech · Lights") || /Sam|Alex/.test(printed.body.textContent)) throw Error("Role print");
  teamCounts().querySelector("input").click();
  teamCounts().querySelector("summary").click();
  if(!panel().textContent.includes("(4)") || panel().textContent.includes("Hidden"))throw Error("Wrong totals across pages");
  if (!panel().textContent.includes("23:45–00:31 (+1)")) throw Error("Missing overnight marker");
  [...panel().querySelectorAll("button")].find(b=>b.textContent.includes("Lights")).click();
  if(target[5]!=="third"||target[6]!=="Lights")throw Error("Wrong second-page target");
  const team = panel().querySelector('select[aria-label="All teams"]');
  team.value = "team:tech";
  team.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(()=>panel().querySelectorAll("details").length === 1);
  panel().querySelector(".conflict-csv").click();
  const report = await blob.text();
  if (!file.startsWith("duty-conflicts-all-") || report.split("\r\n").length !== 4 ||
      !report.includes("'=Sam") || !report.includes("23:45–00:31 (+1)") || !report.includes("Lights") || !report.includes("Audio") || !report.includes("Video") ||
      /Host|Hidden|third/.test(report)) throw Error("Incorrect filtered export " + report);
  panel().querySelector(".conflict-print").click();
  if (printed.querySelectorAll("tbody tr").length !== 3 || printed.body.textContent.includes("Host") ||
      !printed.body.textContent.includes("Lights")) throw Error("Incorrect conflict print");
  const conflictRole = panel().querySelector('select[aria-label="All conflict roles"]');
  if (!conflictRole.querySelector('option[value="host"]').disabled || !conflictRole.textContent.includes("Lights (1)"))
    throw Error("Role counts ignored team");
  conflictRole.value = "lights";
  conflictRole.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(()=>panel().querySelector(".conflict-csv").textContent.includes("(1)"));
  panel().querySelector(".conflict-csv").click();
  const onlyLights = await blob.text();
  if (!onlyLights.includes("Lights") || /Video|Audio|Host/.test(onlyLights)) throw Error("Other duties in role CSV");
  const anonymous = panel().querySelector('input[type="checkbox"]');
  anonymous.click();
  await waitFor(()=>anonymous.checked);
  panel().querySelector(".conflict-print").click();
  if (printed.querySelectorAll("tbody tr").length !== 1 || !printed.body.textContent.includes("Lights") ||
      /Sam|Audio|Video|Host/.test(printed.body.textContent)) throw Error("Incorrect anonymous role print");
  anonymous.click();
  team.value = "team:";
  team.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(()=>panel().querySelector(".conflict-csv").disabled && panel().querySelector(".conflict-print").disabled);
  conflictRole.value = "";
  conflictRole.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(()=>panel().querySelector(".conflict-csv").textContent.includes("(1)"));
  panel().querySelector(".conflict-csv").click();
  const ungrouped = await blob.text();
  if (!ungrouped.includes("No category") || !ungrouped.includes("Host") || ungrouped.includes("Lights"))
    throw Error("Uncategorized duties missing " + ungrouped);
  const openReport = window.open;
  window.open = () => null;
  panel().querySelector(".conflict-print").click();
  await waitFor(()=>panel().querySelector("[role=alert]"));
  window.open = openReport;
  panel().querySelector(".conflict-print").click();
  await waitFor(()=>!panel().querySelector("[role=alert]"));
  if (printed.querySelectorAll("tbody tr").length !== 1) throw Error("Wrong print after retry");
  action("Show current page only").click();
  await waitFor(()=>all()&&!panel()?.textContent.includes("Lights"));
  mode="waiting";
  all().click();
  await waitFor(()=>action("Cancel review (2/3)"));
  action("Cancel review (2/3)").click();
  await waitFor(all);
  if(document.querySelector(".team-calendar [role=alert]") || !panel().textContent.includes("(3)"))throw Error("Cancelled review changed page");
  for(mode of ["duplicate","truncated"]){
    all().click();
    await new Promise(resolve=>setTimeout(resolve,80));
    if(!document.querySelector(".team-calendar [role=alert]") || !all() || panel()?.textContent.includes("Lights"))
      throw Error("Incomplete data accepted "+mode);
  }
  document.querySelector(".team-calendar nav button:last-child").click();
  await waitFor(()=>document.querySelector(".team-calendar [role=alert]"));
  if(panel())throw Error("Truncated or stale conflicts");
  mode = "complete";
  const range = document.querySelector(".event-absences-range select");
  range.value = "7";
  range.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>panel()?.textContent.includes("Keys"));
  const overnightButton = [...document.querySelectorAll("td button.team-calendar-conflict")].find(b=>b.textContent.includes("Keys"));
  if (!overnightButton) throw Error("Overnight duty missing from service date");
  overnightButton.click();
  if (target?.[0]!=="2027-02-03" || target[5]!=="midweek") throw Error("Wrong overnight duty lookup");
  target=null;
  panel().querySelector('input[type="checkbox"]').click();
  await waitFor(()=>panel().querySelector('.conflict-comparison button[aria-label^="Tech," i]')?.textContent.trim() === "2 / 2");
  all().click();
  await waitFor(()=>panel()?.textContent.includes("Lights"));
  const dateFilter = panel().querySelector('select[aria-label="All conflict dates"]');
  panel().querySelector('input[type="checkbox"]').click();
  const matrix = () => panel().querySelector(".conflict-comparison");
  await waitFor(()=>matrix()?.querySelectorAll("button").length === 3);
  const music = matrix().querySelector('button[aria-label^="Music,"]');
  const tech = matrix().querySelector('button[aria-label^="Tech," i]');
  if (music?.textContent.trim() !== "1 / 2" || tech?.textContent.trim() !== "3 / 3" ||
      matrix().querySelectorAll("tbody td").length !== 6 || /Sam|Alex/.test(matrix().textContent))
    throw Error("Incorrect team/date comparison " + matrix().textContent);
  panel().querySelector(".comparison-csv").click();
  const comparisonCsv = await blob.text();
  if (!file.includes("comparison-all-") || /Sam|Alex|midweek|third/.test(comparisonCsv) ||
      !comparisonCsv.includes('"2027-02-03 People","2027-02-03 Duties"') ||
      !comparisonCsv.includes('"Music","2","0","0","1","2"') ||
      !comparisonCsv.includes('"Tech","3","3","3","0","0"'))
    throw Error("Incorrect comparison CSV " + comparisonCsv);
  panel().querySelector(".comparison-print").click();
  if (printed.querySelectorAll("tbody tr").length !== 3 || /Sam|Alex|midweek|third/.test(printed.body.textContent) ||
      !printed.body.textContent.includes("1 / 2") || !printed.body.textContent.includes("3 / 3"))
    throw Error("Incorrect comparison print");
  panel().querySelector(".comparison-roles").click();
  await waitFor(()=>matrix()?.querySelector('button[aria-label^="Music · Keys,"]'));
  const teamSelect = panel().querySelector('select[aria-label="All teams"]');
  teamSelect.value = "team:tech";
  teamSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(()=>matrix()?.textContent.includes("Tech · Audio") && !matrix().textContent.includes("Music"));
  teamSelect.value = "";
  teamSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(()=>matrix()?.textContent.includes("Music · Keys"));
  const keys = matrix().querySelector('button[aria-label^="Music · Keys,"]');
  if (keys.textContent.trim() !== "1 / 2" || !matrix().textContent.includes("Tech · Video") ||
      !matrix().textContent.includes("Tech · Audio")) throw Error("Role comparison did not split teams");
  panel().querySelector(".comparison-csv").click();
  const roleCsv = await blob.text();
  if (!roleCsv.includes('"Music · Keys","2","0","0","1","2"') || /Sam|Alex|midweek|third/.test(roleCsv))
    throw Error("Wrong role matrix CSV");
  panel().querySelector(".comparison-print").click();
  if (!printed.body.textContent.includes("Tech · Video") || /Sam|Alex|midweek|third/.test(printed.body.textContent))
    throw Error("Wrong role matrix print");
  keys.click();
  await waitFor(()=>panel().querySelector('select[aria-label="All conflict roles"]').value === "keys");
  await waitFor(()=>!matrix() && dateFilter.value === "2027-02-03" &&
    panel().querySelector('select[aria-label="All teams"]').value === "team:music");
  panel().querySelector('input[type="checkbox"]').click();
  await waitFor(()=>panel().querySelector(".conflict-csv").textContent.includes("(2)"));
  panel().querySelector(".conflict-csv").click();
  const midweek = await blob.text();
  if (!midweek.includes("Keys") || !midweek.includes("2027-02-03") || midweek.includes("Audio") ||
      !file.includes("2027-02-03")) throw Error("Incorrect day scope " + midweek);
  panel().querySelector('input[type="checkbox"]').click();
  await new Promise(resolve=>setTimeout(resolve,25));
  panel().querySelector(".conflict-csv").click();
  const totals = await blob.text();
  if (!file.includes("totals") || !totals.includes('"Keys","1","1","1","2"') || /Alex|midweek|18:00/.test(totals))
    throw Error("Wrong anonymous totals " + totals);
  panel().querySelector(".conflict-print").click();
  if (printed.querySelectorAll("tbody tr").length !== 1 || /Alex|midweek|18:00/.test(printed.body.textContent))
    throw Error("Names included in printed totals");
  const reportRole = panel().querySelector('select[aria-label="All conflict roles"]');
  reportRole.value = "keys";
  reportRole.dispatchEvent(new Event("change",{bubbles:true}));
  const response = panel().querySelector(".conflict-response");
  for (const status of ["pending", "accepted"]) {
    response.value = status;
    response.dispatchEvent(new Event("change",{bubbles:true}));
    const expected = status === "pending" ? "1011" : "1101";
    await waitFor(()=>Array.from(panel().querySelectorAll(".conflict-totals tbody td"))
      .slice(3).map(cell=>cell.textContent).join("") === expected);
    if (panel().querySelector("details li") || /Alex|18:00|19:00/.test(panel().textContent))
      throw Error("Named duties visible in totals mode");
    if (dateFilter.value !== "2027-02-03" || reportRole.value !== "keys" ||
        !panel().querySelector(".conflict-csv").textContent.includes("(1)")) throw Error("Lost report scope");
    panel().querySelector(".conflict-csv").click();
    const scoped = await blob.text();
    if (/Alex|midweek|18:00|19:00/.test(scoped) ||
        !scoped.includes(status === "pending" ? '"1","0","1","1"' : '"1","1","0","1"'))
      throw Error("Wrong response totals " + scoped);
  }
  panel().querySelector('input[type="checkbox"]').click();
  await waitFor(()=>panel().querySelector("details li")?.textContent.includes("18:00") &&
    panel().querySelectorAll("details li").length === 1 && !panel().querySelector(".conflict-totals"));
  const otherTeam = panel().querySelector('select[aria-label="All teams"]');
  otherTeam.value = "team:tech";
  otherTeam.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>panel().querySelector(".conflict-csv").disabled && panel().querySelector(".conflict-print").disabled);
  mode="boundary";
  root.render(<TeamAbsenceCalendar key="late" initialDate={day} departmentId="demo" timeZone="UTC" revision={1}
    onConflicts={(...args)=>{target=args;}}/>);
  await waitFor(()=>document.querySelector(".team-calendar caption")?.textContent.includes("period · 1."));
  document.querySelector(".team-calendar input[type=checkbox]").click();
  await waitFor(()=>panel()?.textContent.includes("23:30–00:45 (+1)"));
  teamCounts().querySelector("summary").click();
  await waitFor(()=>teamCounts()?.querySelector("tbody tr"));
  if (teamCounts().querySelector("tbody tr").cells[1].textContent!=="1" ||
      !document.querySelector(".team-calendar caption").textContent.includes("outside this period · 1")) throw Error("Boundary inflated totals");
  action("Absences by team · CSV").click();
  if (!(await blob.text()).includes('"Tech","1","1"')) throw Error("Boundary inflated CSV");
  const assignedFilter = panel().querySelector(".conflict-response");
  if (!assignedFilter.querySelector("option[value=pending]").disabled ||
      !panel().textContent.includes("Assigned without response (1)")) throw Error("Imported duty counted as pending");
  assignedFilter.value = "assigned";
  assignedFilter.dispatchEvent(new Event("change",{bubbles:true}));
  panel().querySelector('input[type="checkbox"]').click();
  await waitFor(()=>panel().querySelector(".conflict-totals tbody tr"));
  panel().querySelector(".conflict-csv").click();
  const assignedTotals = await blob.text();
  if (!assignedTotals.includes('"Audio","1","0","0","1","1"') || !assignedTotals.includes("Assigned without response"))
    throw Error("Wrong assigned totals " + assignedTotals);
  let standalone, openedConflict, exportMode="ok", exportSignal;
  window.fetch=async (path,options)=>{
    if(path.endsWith("/bootstrap"))return Response.json({canManage:true,absences:[]});
    if(path.includes("/role-conflicts?")) {
      standalone=new URL(path,location.href).searchParams;
      const duty={eventId:"night-id",eventDate:day,eventTitle:"Night service",role:"Monitor",category:"Audio",
        startTime:"23:45",endTime:"00:31",personName:"Alex",contactId:"private-id",responseStatus:"accepted",
        absenceStartsOn:"2027-02-02",absenceEndsOn:"2027-02-04",reason:"vacation",roleNumber:2,absenceId:"first-id"};
      if(standalone.get("exportDuties")==="true"){
        if(standalone.has("page"))throw Error("Paged snapshot");
        if(standalone.get("response")!=="accepted" || standalone.has("calendar"))throw Error("Wrong export scope");
        if(exportMode==="empty")return Response.json({duties:[]});
        if(exportMode==="fail")return Response.json([],{status:503});
        if(exportMode==="wait"){
          exportSignal=options.signal;
          return new Promise((_,reject)=>options.signal.addEventListener("abort",()=>reject(Error())));
        }
        const {absenceId,contactId,eventId,reason,absenceStartsOn,absenceEndsOn,...row}=duty;
        const link = standalone.get("previewLinks")==="true" ? {eventId,contactId} : {};
        return Response.json({duties:[row,{...row,...link,roleNumber:5},{...row,...link,roleNumber:7}]});
      }
      return Response.json(exportMode!=="empty" && standalone.get("response")==="accepted" ? [
        duty,{...duty,absenceId:"second-id"},{...duty,roleNumber:5}
      ] : [],{headers:{"x-smart-church-has-more":"true"}});
    }
    return Response.json({error:"Unavailable"},{status:503});
  };
  root.render(<EventAbsencesModule onOpenEventRole={(id,slot)=>openedConflict=[id,slot]} departmentId="site" department={{timeZone:"UTC"}} csrfToken=""/>);
  await waitFor(()=>standalone && document.querySelector(".event-conflict-heading form button:enabled"));
  const conflictForm=document.querySelector(".event-conflict-heading form");
  const exactRole=conflictForm.querySelector('input[maxlength="160"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(exactRole,"  Monitor  ");
  exactRole.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(()=>exactRole.value.trim()==="Monitor");
  conflictForm.requestSubmit();
  await waitFor(()=>standalone.get("role")==="Monitor");
  const standaloneResponse=conflictForm.querySelector("select");
  standaloneResponse.value="accepted";
  standaloneResponse.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>standalone.get("response")==="accepted");
  if(standalone.has("calendar") || standalone.get("role")!=="Monitor" || standalone.get("page")!=="1")
    throw Error("Standalone response filter changed scope");
  [...document.querySelectorAll("button")].find(b=>b.textContent==="Show all roles").click();
  await waitFor(()=>!standalone.has("role") && !exactRole.value);
  if(standalone.get("response")!=="accepted")throw Error("Clearing role lost response");
  await waitFor(()=>document.querySelector(".absence-duties-csv"));
  const dutyList=document.querySelector(".event-conflict-table-wrap");
  if(!dutyList.textContent.includes("23:45–00:31 (+1)"))throw Error("Missing overnight duty marker");
  [...dutyList.querySelectorAll("button")].find(b=>b.textContent==="Monitor · #5").click();
  if(openedConflict?.[0]!=="night-id" || openedConflict[1].roleNumber!==5 || openedConflict[1].role!=="Monitor")
    throw Error("Incorrect repeated duty target");
  document.querySelector(".absence-duties-csv").click();
  const affected=await blob.text();
  if(affected.split("\r\n").length!==3 || !affected.includes('"2","Monitor"') || !affected.includes('"5","Monitor"') ||
      !affected.includes("23:45–00:31 (+1)") || /vacation|2027-02-04|private-id|first-id|night-id/.test(affected))
    throw Error("Wrong absence duty export "+affected);
  const allDuties=document.querySelector(".absence-all-duties");
  const previousBlob=blob;
  exportMode="fail";
  allDuties.click();
  await waitFor(()=>document.querySelector(".absence-export-error"));
  if(blob!==previousBlob)throw Error("Downloaded incomplete report");
  exportMode="wait";
  allDuties.click();
  await waitFor(()=>exportSignal && allDuties.textContent.includes("Cancel"));
  allDuties.click();
  await waitFor(()=>exportSignal.aborted && allDuties.textContent.includes("CSV"));
  if(blob!==previousBlob)throw Error("Downloaded cancelled report");
  exportMode="ok";
  allDuties.click();
  await waitFor(()=>blob!==previousBlob);
  const combinedDuties=await blob.text();
  if(combinedDuties.split("\r\n").length!==4 || !combinedDuties.includes('"7","Monitor"') ||
      /vacation|private-id|third-id/.test(combinedDuties)) throw Error("Wrong combined duty export");
  document.querySelector(".absence-preview-duties").click();
  await waitFor(()=>document.querySelectorAll(".absence-duty-preview tbody tr").length===3);
  const previewPanel=document.querySelector(".absence-duty-preview");
  const previewRows = previewPanel.querySelectorAll("tbody tr");
  if (previewRows[0].querySelector("button")) throw Error("Missing identifiers offered navigation");
  previewRows[2].querySelector("button").click();
  if (openedConflict[0]!=="night-id" || openedConflict[1].roleNumber!==7 || openedConflict[1].contactId!=="private-id"
      || openedConflict[1].conflict.category!=="Audio" || openedConflict[1].conflict.end!=="00:31")
    throw Error("Preview opened wrong duty");
  const reportDoc=document.implementation.createHTMLDocument();
  const beforePrint=window.open;
  let didPrint=false;
  window.open=()=>({document:reportDoc,focus(){},print(){didPrint=true;}});
  try { previewPanel.querySelector("button").click(); } finally {window.open=beforePrint;}
  if(!didPrint || reportDoc.querySelectorAll("tbody tr").length!==3 ||
      !reportDoc.body.textContent.includes("Monitor · #7") || /vacation|private-id|2027-02-04/.test(reportDoc.body.textContent))
    throw Error("Wrong absence print snapshot");
  exportMode="empty";
  previewPanel.querySelectorAll("button")[1].click();
  if(await blob.text()!==combinedDuties)throw Error("Preview CSV changed after roster edits");
  const dutyPdf=[...previewPanel.querySelectorAll("button")].find(button=>button.textContent==="PDF");
  dutyPdf.click();
  await waitFor(()=>blob?.type==="application/pdf" && !dutyPdf.disabled);
  if(await blob.slice(0,5).text()!=="%PDF-" || !file.startsWith("absence-duties-"))throw Error("Invalid duty PDF");
  const lastBlob=blob;
  dutyPdf.click();
  [...previewPanel.querySelectorAll("button")].find(button=>button.textContent==="Close preview").click();
  await waitFor(()=>!document.querySelector(".absence-duty-preview"));
  await new Promise(resolve=>setTimeout(resolve,250));
  if(blob!==lastBlob)throw Error("Closed preview downloaded stale PDF");
  allDuties.click();
  await waitFor(()=>!document.querySelector(".absence-all-duties") && document.body.textContent.includes("No assigned role conflicts"));
  if(blob!==lastBlob || document.querySelector(".absence-export-error"))throw Error("Stale empty export");
  root.unmount();
  document.body.textContent="PASS team absence summary";
}
test().catch(error=>{document.body.textContent=String(error);});
