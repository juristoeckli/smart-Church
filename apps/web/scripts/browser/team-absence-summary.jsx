import React from "react";
import {createRoot} from "react-dom/client";
import {TeamAbsenceCalendar} from "../../src/modules/event-absences/TeamAbsenceCalendar";

const day="2027-02-01";
let target;
const root=createRoot(document.getElementById("root"));
window.fetch=async path=>{
  const page2=path.includes("page=2");
  return Response.json({
    categories:["Tech"], hasMore:!page2,
    people:["first","second"].map(key=>({displayName:"Alex Example",categories:["Tech"],
      dayKeys:{[day]:key},absences:[{startsOn:day,endsOn:day}]})),
    conflictsTruncated:page2,
    conflicts:{
      first:[{role:"Audio",category:"Tech",accepted:true,start:"10:00"}],
      second:[{role:"Video",category:"tech",accepted:false,start:"10:15"},{role:"Host",category:null,accepted:true,start:null}],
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
    onConflicts={(...args)=>{target=args;}}/>);
  await waitFor(()=>document.querySelector(".team-calendar table"));
  const panel=()=>document.querySelector(".team-calendar-summary");
  if(panel())throw Error("Conflicts displayed without opting in");
  document.querySelector(".team-calendar input[type=checkbox]").click();
  await waitFor(panel);
  const groups=panel().querySelectorAll("details");
  if(groups.length!==2 || !panel().querySelector("summary").textContent.includes("(3)") ||
     groups[0].querySelectorAll("button").length!==2 || panel().textContent.includes("Hidden"))throw Error("Wrong conflict grouping");
  groups[0].querySelectorAll("button")[1].click();
  if(target.join()!==[day,day,"Tech","Alex Example",false,"second","Video","pending"].join())throw Error("Wrong conflict target");
  document.querySelector(".team-calendar nav button:last-child").click();
  await waitFor(()=>document.querySelector(".team-calendar [role=alert]"));
  if(panel())throw Error("Truncated or stale conflicts");
  root.unmount();
  document.body.textContent="PASS team absence summary";
}
test().catch(error=>{document.body.textContent=String(error);});
