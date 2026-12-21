import React from "react";
import { createRoot } from "react-dom/client";
import { HomeDutyRequests } from "../../src/HomeDutyRequests";

async function test() {
  const root = createRoot(document.getElementById("root"));
  const opened = [];
  const swap = { id: "offer", eventId: "late", title: "Service", date: "2099-01-01", time: "11:00",
    requesterName: "Alex $&", fromPositionName: "Host", toPositionName: "Audio",
    sourceDate: "2099-01-01", sourceTitle: "Service", sourceEventId: "early", sourceTime: "09:00" };
  window.fetch = async () => Response.json({ assignments: [], hasMore: false, swaps: [
    swap, { ...swap, id: "same", sourceEventId: "late", sourceTime: "11:00" },
    { ...swap, id: "legacy", sourceEventId: undefined, sourceTitle: "Rehearsal" },
  ] });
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
  root.unmount();
  document.body.textContent = "PASS home duty swaps";
}
test().catch(error => { document.body.textContent = String(error); });
