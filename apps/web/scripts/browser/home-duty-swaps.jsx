import { servicePlanLinkFromHash, serviceDutyLinkUrl } from "../../src/service-plan-link";
import React from "react";
import { createRoot } from "react-dom/client";
import { HomeUpcomingDuties } from "../../src/HomeUpcomingDuties";
import { HomeDutyRequests } from "../../src/HomeDutyRequests";

async function test() {
  const root = createRoot(document.getElementById("root"));
  const opened = [];
  const swap = { id: "offer", eventId: "late", title: "Service", date: "2099-01-01", time: "11:00",
    requesterName: "Alex $&", fromPositionName: "Host", toPositionName: "Audio",
    sourceDate: "2099-01-01", sourceTitle: "Service", sourceEventId: "early", sourceTime: "09:00" };
  let answered = false;
  window.fetch = async (url, options) => {
    if (options.method === "PUT") {
      answered = true;
      return Response.json({ status: "accepted" });
    }
    if (url.endsWith("?page=2")) return Response.json({ assignments: [], hasMore: false,
      swaps: answered ? [] : [{ ...swap, id: "last", title: "Last service" }] });
    return Response.json({ assignments: [], hasMore: !answered, swaps: [
    swap, { ...swap, id: "same", sourceEventId: "late", sourceTime: "11:00" },
    { ...swap, id: "legacy", sourceEventId: undefined, sourceTitle: "Rehearsal" },
  ] });
  };
  root.render(<HomeDutyRequests departmentId="site" csrfToken="token"
    onOpenEvent={id => opened.push(id)} onOpenSchedule={() => {}} />);
  for (let i = 0; i < 80 && !document.querySelector(".home-duty-item"); i++)
    await new Promise(resolve => setTimeout(resolve, 25));
  const rows = [...document.querySelectorAll(".home-duty-item")];
  if (rows.length !== 3 || rows.some(row => !row.textContent.includes("Alex $& requested a swap from Host to Audio.")))
    throw Error("Wrong swap description " + document.body.innerText);
  const links = rows.map(row => [...row.querySelectorAll("button")].filter(b => b.textContent.includes("Service")));
  if (links[0].length !== 2 || !links[0][1].textContent.includes("09:00") || links[1].length !== 1 ||
      !rows[2].textContent.includes("Rehearsal")) throw Error("Wrong source service");
  links[0].forEach(button => button.click());
  if (opened.join() !== "late,early") throw Error("Wrong service navigation");
  const button = text => [...document.querySelectorAll("button")].find(b => b.textContent === text);
  async function waitFor(check) {
    for (let i=0; i<80; i++) {
      if (check()) return;
      await new Promise(resolve => setTimeout(resolve, 25));
    }
    throw Error(document.body.innerText);
  }
  button("Next requests").click();
  await waitFor(() => button("Last service"));
  if (!button("Next requests").disabled) throw Error("Unexpected third page");
  button("Previous requests").click();
  await waitFor(() => button("Service"));
  button("Next requests").click();
  await waitFor(() => button("Last service"));
  document.querySelector(".home-duty-item .button-primary").click();
  await waitFor(() => answered && button("Service") && !button("Next requests"));
  const site = "12345678-0000-4000-8000-000000000001";
  const eventId = "12345678-0000-4000-8000-000000000002";
  window.fetch = async () => Response.json({ swaps: [], hasMore: false, assignments: [0, 39, 40].map(positionIndex => ({
    eventId, date: swap.date, time: swap.time, title: "Evening", positionIndex, positionName: "Host", category: "Welcome"
  })) });
  root.render(<HomeDutyRequests departmentId={site} csrfToken="token" onOpenEvent={() => {}} onOpenSchedule={() => {}} />);
  await waitFor(() => document.querySelectorAll(".home-duty-item a").length === 3);
  const targets = [...document.querySelectorAll(".home-duty-item a")].map(a => servicePlanLinkFromHash(a.hash));
  if (targets.some(t => !t?.openDuties || t.departmentId !== site || t.eventId !== eventId) ||
      targets[0].dutyNumbers?.join() !== "1" || targets[1].dutyNumbers?.join() !== "40" || targets[2].dutyNumbers ||
      !document.body.textContent.includes("Welcome · Host · #40")) throw Error("Wrong linked duty");
  const parse = numbers => servicePlanLinkFromHash(new URL(serviceDutyLinkUrl(location.href, site, eventId, numbers)).hash);
  if (parse([1,3,5])?.dutyNumbers?.join() !== "1,3,5" || parse([2,2])?.dutyNumbers ||
      parse([0,2])?.dutyNumbers || !parse(undefined)?.openDuties) throw Error("Incorrect grouped duty link");
  window.fetch = async () => Response.json({events:[{
    id:"upcoming", title:"Sunday", eventDate:"2099-01-01", startTime:"23:00", endTime:"00:15", positions:[
      {name:"Video", responseStatus:"assigned"}, {name:"Audio", responseStatus:"pending"},
      {name:"Band", responseStatus:"accepted"}
    ]
  }]});
  let openedDuty;
  root.render(<HomeUpcomingDuties departmentId="test" revision={1} onOpenSchedule={()=>{}}
    onOpenEvent={id=>{openedDuty=id;}} />);
  await waitFor(()=>document.querySelector(".community-upcoming-item")?.textContent.includes("Video · "));
  const duty = document.querySelector(".community-upcoming-item");
  if (!duty.textContent.includes("23:00–02.01.2099 00:15")) throw Error("Wrong overnight duty " + duty.textContent);
  const roles = [...duty.querySelectorAll("small")].slice(1).map(row=>row.textContent);
  if (roles[0]!=="Video · Assigned" || roles[1]===roles[0] || !roles[1]?.startsWith("Audio · ") ||
      !roles[2]?.startsWith("Band · ") || new Set(roles.map(value=>value.split(" · ")[1])).size!==3)
    throw Error("Upcoming response labels " + roles);
  duty.click();
  if (openedDuty!=="upcoming") throw Error("Upcoming event navigation");
  root.unmount();
  document.body.textContent = "PASS home duty swaps";
}
test().catch(error => { document.body.textContent = String(error); });
