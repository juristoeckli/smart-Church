import { MultiEventStaffing } from "../../src/MultiEventStaffing";
import React from "react";
import { createRoot } from "react-dom/client";
import { MarkedAvailabilityReview } from "../../src/VolunteerAvailability";

const schedule = Array.from({ length: 8 }, (_, i) => ({
  id: String(i), title: "Service " + i, eventDate: "2026-12-0" + (i+1), startTime: "09:00", rosterRevision: "1",
  cancelledAt: i === 7 ? "2026-11-01" : null, positions: [{ name: "Audio", contactId: "person" }],
}));
schedule[6].positions.push({ name: "Video", contactId: "second" });
const marked = new Set(schedule.map(e => e.id));
schedule.push({ ...schedule[6], id: "other", title: "Parallel", positions: [
  { name: "Audio", contactId: "other" }, { name: "Band", contactId: "second", responseStatus: "declined" },
  { name: "Camera", contactId: "second" },
] });
const camera = { eventId: "other", positionIndex: 2, name: "Camera" };
const duties = [camera, camera, { ...camera, name: "Renamed" }, { ...camera, eventId: "unknown" },
  { ...camera, positionIndex: 1, name: "Band" }, { ...camera, positionIndex: 0, name: "Audio" }];
let opened;
const calls = [];
let active = 0, peak = 0, aborted = 0, recovered = false;
const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
window.fetch = async (path, { signal }) => {
  const id = path.split("/")[3];
  calls.push(id);
  peak = Math.max(peak, ++active);
  await delay(30);
  active--;
  if (signal.aborted) aborted++;
  if (!recovered && id === "2") return Response.json({}, { status: 403 });
  const item = { positionIndex: 0, contactId: "person", name: "Audio", absent: true };
  return Response.json({ incomplete: false, unverified: !recovered && id === "4", rosterRevision: !recovered && id === "3" ? "2" : "1",
    conflicts: id === "6" ? [item, item, { positionIndex: 1, contactId: "second", name: "Video", overlap: true, duties }] : [] });
};
const root = createRoot(document.getElementById("root"));
root.render(<MarkedAvailabilityReview marked={marked}
  schedule={schedule} departmentId="d" onOpenSlot={(event, index) => { opened = [event.id, index]; }} onReload={async () => {}} t={text => text} />);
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
  for (const label of ["Access denied", "Roster changed", "Missing linked contact"]) {
    if (!panel.textContent.includes(label)) throw Error("Missing reason " + label);
  }
  const filter = panel.querySelector("select");
  async function choose(value, count, role) {
    filter.value = value;
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(15);
    const slots = panel.querySelectorAll(".staffing-person-link");
    if (panel.querySelectorAll("li").length !== count || slots.length !== (role ? 1 : 0) ||
        (role && !slots[0].textContent.includes(role))) throw Error("Incorrect filter " + value);
    if (role) slots[0].click();
  }
  await choose("incomplete", 3);
  await choose("absent", 1, "Audio");
  if (opened.join() !== "6,0") throw Error("Wrong absence position");
  await choose("overlap", 1, "Video");
  if (opened.join() !== "6,1") throw Error("Wrong overlap position");
  function checkTarget(container) {
    const links = container.querySelectorAll(".overlapping-duty-link button");
    if (links.length !== 1 || !links[0].textContent.includes("Parallel · Camera")) throw Error("Wrong linked duties");
    opened = null;
    links[0].click();
    if (opened?.join() !== "other,2") throw Error("Wrong linked position");
  }
  checkTarget(panel);
  const beforeRetry = calls.length;
  recovered = true;
  panel.querySelector("button:nth-of-type(2)").click();
  await delay(120);
  if (calls.slice(beforeRetry).join() !== "2,3,4" || panel.querySelectorAll("li").length !== 1 ||
      !panel.querySelector("p").textContent.includes("checks · 0")) throw Error("Wrong retry scope");
  panel.querySelector("li:last-child button").click();
  await delay(120);
  if (calls.filter(id => id === "6").length !== 2 || !document.querySelector("article").textContent.includes("Service 5"))
    throw Error("Page not rechecked");
  checkTarget(document.querySelector(".event-multi-staffing article:last-child"));
  panel.querySelector("button").click();
  await delay(45);
  panel.querySelector("button").click();
  await delay(100);
  if (!aborted || panel.querySelector("li") || !panel.textContent.includes("Resume unchecked events (4)")) throw Error("Stop failed " + panel.textContent);
  const beforeResume = calls.length;
  panel.querySelector("button:nth-of-type(2)").click();
  await delay(150);
  if (calls.slice(beforeResume).join() !== "3,4,5,6" || !panel.textContent.includes("7 / 7") ||
      panel.querySelectorAll("li").length !== 1) throw Error("Resume lost progress");
  const dates = schedule.slice(0, 3).map(item => ({ ...item, positions: [{ name: "Audio", staffingRoleId: "audio" }] }));
  const previews = [];
  window.fetch = async (url, options) => {
    if (!url.endsWith("/staffing-bulk/preview")) throw Error("Unexpected request " + url);
    const ids = JSON.parse(options.body).eventIds;
    previews.push(ids.join());
    return Response.json({ revision: "1", readyCount: 1, rows: ids.map(eventId => ({
      ...dates[Number(eventId)], eventId, status: eventId === "2" ? "ready" : "ineligible",
      reasons: [["absence", "qualification"], ["qualification"], []][Number(eventId)],
    })) });
  };
  root.render(<MultiEventStaffing schedule={dates} markedEvents={dates} eventIds={dates.map(e => e.id)}
    roles={[{ id: "audio", name: "Audio" }]} groups={[]} contacts={[{ id: "lee", firstName: "Lee", lastName: "Example" }]}
    departmentId="site" csrfToken="test" t={key => key} />);
  async function until(find) {
    for (let i = 0; i < 100; i++) { const result = find(); if (result) return result; await delay(10); }
    throw Error("Missing " + find + " " + document.body.textContent);
  }
  const bulk = await until(() => !panel.isConnected && document.querySelector(".event-multi-staffing"));
  bulk.querySelector("summary").click();
  for (const value of ["audio", "lee"]) {
    const select = await until(() => bulk.querySelector('option[value="' + value + '"]')?.parentElement.closest("select"));
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  bulk.querySelector("form").requestSubmit();
  (await until(() => [...bulk.querySelectorAll("label")].find(l => l.textContent.includes("Show only exceptions")))).querySelector("input").click();
  const reason = await until(() => bulk.querySelector('option[value="absence"]')?.parentElement);
  if (!reason.querySelector('[value="qualification"]').textContent.includes("(2)")) throw Error("Lost multi-cause dates");
  reason.value = "absence";
  reason.dispatchEvent(new Event("change", { bubbles: true }));
  const skip = await until(() => [...bulk.querySelectorAll("button")].find(b => b.textContent.includes("Exclude shown dates (1)")));
  if (bulk.querySelectorAll("tbody tr").length !== 1 || !bulk.querySelector("tbody").textContent.includes("Service 0") ||
    !bulk.textContent.includes("CSV (1)") || !bulk.querySelector("button.button-primary")?.disabled || !bulk.textContent.includes("Show all dates to apply")) throw Error("Incorrect filtered review");
  skip.click();
  await until(() => !bulk.querySelector("tbody"));
  bulk.querySelector("form").requestSubmit();
  await until(() => bulk.querySelectorAll("tbody tr").length === 2);
  if (previews.join("|") !== "0,1,2|1,2") throw Error("Excluded unrelated dates");
  document.body.textContent = "PASS marked availability";
}
check().catch(error => { document.body.textContent = String(error); });
