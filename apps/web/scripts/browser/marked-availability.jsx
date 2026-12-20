import React from "react";
import { createRoot } from "react-dom/client";
import { MarkedAvailabilityReview } from "../../src/VolunteerAvailability";

const schedule = Array.from({ length: 8 }, (_, i) => ({
  id: String(i), title: "Service " + i, eventDate: "2026-12-0" + (i+1), startTime: "09:00", rosterRevision: "1",
  cancelledAt: i === 7 ? "2026-11-01" : null, positions: [{ name: "Audio", contactId: "person" }],
}));
const calls = [];
let active = 0, peak = 0, aborted = 0;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
window.fetch = async (path, { signal }) => {
  const id = path.split("/")[3];
  calls.push(id);
  peak = Math.max(peak, ++active);
  await delay(30);
  active--;
  if (signal.aborted) aborted++;
  if (id === "2") return Response.json({}, { status: 403 });
  const item = { positionIndex: 0, contactId: "person", name: "Audio", absent: true };
  return Response.json({ incomplete: false, unverified: id === "4", rosterRevision: id === "3" ? "2" : "1",
    conflicts: id === "6" ? [item] : [] });
};
createRoot(document.getElementById("root")).render(<MarkedAvailabilityReview marked={new Set(schedule.map(e => e.id))}
  schedule={schedule} departmentId="d" onOpenSlot={() => {}} onReload={async () => {}} t={text => text} />);
async function check() {
  await delay(80);
  document.querySelector("summary").click();
  await delay(150);
  if (calls.length !== 5) throw Error("Expected one initial page");
  peak = 0;
  const panel = document.querySelector(".marked-availability-scan");
  panel.querySelector("button").click();
  await delay(200);
  const status = panel.querySelector("p").textContent;
  if (!status.includes("7 / 7") || !status.includes("conflicts · 1") || !status.includes("checks · 3") ||
      panel.querySelectorAll("li").length !== 4 || peak > 3 || calls.includes("7")) throw Error(status);
  panel.querySelector("li:last-child button").click();
  await delay(120);
  if (calls.filter(id => id === "6").length !== 2 || !document.querySelector("article").textContent.includes("Service 5"))
    throw Error("Page not rechecked");
  panel.querySelector("button").click();
  await delay(10);
  panel.querySelector("button").click();
  await delay(100);
  if (!aborted || panel.querySelector("li")) throw Error("Stop failed");
  document.body.textContent = "PASS marked availability";
}
check().catch(error => { document.body.textContent = String(error); });
