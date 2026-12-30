import React from "react";
import { createRoot } from "react-dom/client";
import { ReportsModule } from "../../src/modules/reports/ReportsModule";
import { matchesEventRoleTarget } from "../../src/staffing-directory";

const root = createRoot(document.getElementById("root"));
const day = "2027-04-11";
const row = { eventDate: day, eventTitle: "Sunday", category: "Tech", role: "Audio", response: "confirmed", person: "Alex", roleNumber: 7 };
const definitions = ["event-staffing","event-absence-conflicts","event-service-plan"].map(key=>({key,title:key,description:""}));
let target, eventLink, lastQuery;
window.fetch = async url => {
  if (url === "/api/modules/reports/catalog") return Response.json(definitions);
  if (!url.startsWith("/api/modules/reports/run?")) return Response.json([]);
  const params = new URL(url,location.href).searchParams;
  lastQuery = params;
  const reportKey = params.get("reportKey");
  if(reportKey==="event-service-plan") return Response.json({reportKey,title:reportKey,generatedAt:new Date().toISOString(),
    rows:[{eventTitle:"Sunday",itemTitle:"Welcome",songTitle:"Hymn",arrangement:"Acoustic"},{eventTitle:"Sunday",itemTitle:"Restricted song"}],
    eventLinks:["service","service"],cueLinks:["cue",null],songLinks:["song",null],arrangementLinks:[{id:"acoustic"},null],columns:[{key:"itemTitle",label:"Plan item"},{key:"songTitle",label:"Song"}]});
  const rows = reportKey === "event-absence-conflicts" || params.get("dutyState")==="confirmed" ? [row] :
    [{...row,person:"Sam",roleNumber:2,response:"requested"},row,{...row,cancelled:true}];
  return Response.json({reportKey,title:reportKey,generatedAt:new Date().toISOString(),rows,
    eventLinks:rows.map(item=>item.cancelled?"cancelled":"service"),
    columns:["eventTitle","roleNumber","role","person","response"].map(key=>({key,label:key}))});
};
async function wait(check) {
  for(let n=0;n<100;n++) {
    if(check())return;
    await new Promise(resolve=>setTimeout(resolve,20));
  }
  throw Error("Timeout "+check+" "+document.body.innerText.slice(-230));
}
function set(control,value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(control),"value").set.call(control,value);
  control.dispatchEvent(new Event(control.tagName==="SELECT"?"change":"input",{bubbles:true}));
}
async function test() {
  root.render(<ReportsModule department={{timeZone:"UTC"}} departmentId="dept" csrfToken=""
    onOpenSongArrangement={(...args)=>target=args} onOpenRunSheetItem={(...args)=>target=args} onNavigateEntity={(...args)=>eventLink=args} onOpenEventRole={(...args)=>target=args}/>);
  const run=()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="Run report" && !b.disabled);
  const roles=()=>[...document.querySelectorAll("td button")].filter(b=>b.textContent==="Audio");
  await wait(run);
  run().click();
  await wait(()=>roles().length===2);
  roles()[1].click();
  const event={eventDate:day,positions:Array.from({length:7},()=>({name:"Audio",category:"Tech",contactId:"local",assigneeName:"Alex",responseStatus:"accepted"}))};
  if(target[0]!=="service" || target[1].roleNumber!==7 || !matchesEventRoleTarget(event,target[1]))throw Error("Duplicate slot");
  roles()[0].click();
  if(target[1].roleNumber!==2 || matchesEventRoleTarget(event,target[1]))throw Error("Stale slot");
  const titles=[...document.querySelectorAll("td button")].filter(b=>b.textContent==="Sunday");
  titles[2].click();
  if(eventLink.join()!=="event,cancelled")throw Error("Cancelled event link");
  set(document.querySelector('input[placeholder="Exact role"]'),"Audio");
  set(document.querySelector('option[value="confirmed"]').parentElement,"confirmed");
  await wait(()=>!roles().length && run());
  run().click();
  await wait(()=>roles().length===1);
  roles()[0].click();
  if(target[1].roleNumber!==7 || lastQuery.get("dutyRole")!=="Audio")throw Error("Wrong filtered duty");
  set(document.querySelector('option[value="event-absence-conflicts"]').parentElement,"event-absence-conflicts");
  await wait(()=>!roles().length && document.querySelectorAll('input[type="date"]').length>=2);
  for(const input of document.querySelectorAll('input[type="date"]')) set(input,day);
  await wait(run);
  if(document.querySelector('input[placeholder="Exact role"]').value)throw Error("Role retained on report change");
  const status = document.querySelector('option[value="requested"]').parentElement;
  if(status.value || status.options.length!==4)throw Error("Invalid conflict filters");
  set(status,"requested");
  await wait(()=>status.value==="requested" && run());
  target=null;
  run().click();
  await wait(()=>roles().length===1);
  roles()[0].click();
  if(target?.[1]?.roleNumber!==7 || !matchesEventRoleTarget(event,target[1]))throw Error("Conflict link");
  if(lastQuery.get("dutyState")!=="requested")throw Error("Missing conflict status");
  set(document.querySelector('option[value="event-service-plan"]').parentElement,"event-service-plan");
  await wait(()=>!roles().length && run());
  if(document.querySelector('option[value="requested"]'))throw Error("Plan cannot filter by reply");
  const assigned=document.querySelector('input[placeholder="Name contains"]');
  set(document.querySelector('option[value="incomplete"]').parentElement,"incomplete");
  set(assigned,"Alex");
  set(document.querySelector('option[value="cover"]').parentElement,"cover");
  await wait(()=>assigned.disabled && !assigned.value);
  set(document.querySelector('input[placeholder="Exact role"]'),"Host");
  await wait(run);
  run().click();
  const cue=()=>[...document.querySelectorAll("td button")].find(b=>b.textContent==="Welcome");
  await wait(cue);
  if(lastQuery.get("planSong")!=="incomplete")throw Error("Song review missing");
  if(lastQuery.get("dutyState")!=="cover" || lastQuery.has("dutyPerson"))throw Error("Wrong role coverage filter");
  cue().click();
  if(lastQuery.get("dutyRole")!=="Host" || target.join()!=="service,cue" || document.querySelectorAll("td button").length!==2)throw Error("Wrong run-sheet link");
  document.querySelector('button[aria-label="Hymn · Acoustic"]').click();
  if(target.join()!=="song,acoustic")throw Error("Lost service arrangement");
  root.unmount();
  document.body.textContent="PASS report duty links";
}
test().catch(error=>document.body.textContent=String(error));
