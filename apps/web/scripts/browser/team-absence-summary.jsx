import React from "react";
import {createRoot} from "react-dom/client";
import {TeamAbsenceCalendar} from "../../src/modules/event-absences/TeamAbsenceCalendar";

const day="2027-02-01";
let opened, target, mode="complete";
const root=createRoot(document.getElementById("root"));
window.fetch=async (path, options)=>{
  if(path.includes("role-conflicts?")){
    const query=new URL(path,location.href).searchParams;
    if(query.get("dayKey")!=="second" || query.get("role")!=="Video" || query.get("response")!=="pending")throw Error("Wrong query");
    const row={eventId:"service",role:"Video",category:"tech",startTime:"10:15",roleNumber:4,contactId:"alex",responseStatus:"pending"};
    return Response.json(mode==="ambiguous"?[row,{...row,eventId:"other"}]:[row],{headers:{"x-smart-church-has-more":String(mode==="paged")}});
  }
  const page2=path.includes("page=2");
  if(page2 && mode==="waiting") return new Promise((_,reject)=>{
    options.signal.addEventListener("abort",()=>reject(new Error("Cancelled")),{once:true});
  });
  if(page2 && mode!=="duplicate")return Response.json({
    categories:["Tech"],hasMore:false,total:3,conflictsTruncated:mode==="truncated",
    people:[{displayName:"Sam",categories:["Tech"],dayKeys:{[day]:"third"},absences:[{startsOn:day,endsOn:day}]}],
    conflicts:{third:[{role:"Lights",category:"Tech",accepted:true,start:"11:00"}]}
  });
  return Response.json({
    total:3,categories:["Tech"], hasMore:!page2,
    people:["first","second"].map(key=>({displayName:"Alex Example",categories:["Tech"],
      dayKeys:{[day]:key},absences:[{startsOn:day,endsOn:day}]})),
    conflictsTruncated:false,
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
    onOpenEventRole={(...args)=>{opened=args;}} onConflicts={(...args)=>{target=args;}}/>);
  await waitFor(()=>document.querySelector(".team-calendar table"));
  const panel=()=>document.querySelector(".team-calendar-summary");
  if(panel())throw Error("Conflicts displayed without opting in");
  document.querySelector(".team-calendar input[type=checkbox]").click();
  await waitFor(panel);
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
  for(mode of ["ambiguous","paged"]){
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
  if(!panel().textContent.includes("(4)") || panel().textContent.includes("Hidden"))throw Error("Wrong totals across pages");
  [...panel().querySelectorAll("button")].find(b=>b.textContent.includes("Lights")).click();
  if(target[5]!=="third"||target[6]!=="Lights")throw Error("Wrong second-page target");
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
  root.unmount();
  document.body.textContent="PASS team absence summary";
}
test().catch(error=>{document.body.textContent=String(error);});
