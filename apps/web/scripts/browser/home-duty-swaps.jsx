import React from "react";
import { createRoot } from "react-dom/client";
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
  root.unmount();
  document.body.textContent = "PASS home duty swaps";
}
test().catch(error => { document.body.textContent = String(error); });
