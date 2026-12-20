import React from "react";
import { createRoot } from "react-dom/client";
import { VolunteerWorkload } from "../../src/VolunteerWorkload";

const contacts = ["Lee", "Pat"].map(id => ({ id, firstName: id, lastName: "Example" }));
const events = [1,1,2,2,3,3].map((day, i) => ({
  id: String(i), title: "Event " + i, eventDate: "2027-01-0" + day, startTime: "10:00", endTime: "11:00",
  positions: [{ name: "Audio", contactId: "Lee", responseStatus: i === 5 ? "declined" : "accepted" },
    ...(i === 0 ? [{ name: "Band", contactId: "Lee" }, { name: "Video", contactId: "Pat" }] : [])],
}));
let opened;
const root = createRoot(document.getElementById("root"));
root.render(<VolunteerWorkload events={events} history={events} today="2027-01-01" contacts={contacts}
  matchesCategory={() => true} onOpenEvent={(event, target) => { opened = [event.id, target.role]; }} onNotice={() => {}} />);
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
await tick();
const label = text => [...document.querySelectorAll("label")].find(el => el.textContent.includes(text));
label("Summarize by volunteer").querySelector("input").click();
await tick();
const minimum = label("Minimum events on one day").querySelector("input");
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(minimum, "2");
minimum.dispatchEvent(new Event("input", { bubbles: true }));
await tick();
if (document.querySelector('button[aria-label*="Pat Example · Busiest day"]')) throw Error("Threshold ignored");
document.querySelector('button[aria-label="Lee Example · Busiest day · 2"]').click();
await tick();
const duties = [...document.querySelectorAll("tbody li button")];
if (duties.length !== 5 || duties.some(el => /Event [45]/.test(el.textContent))) throw Error("Incorrect peak dates");
duties.find(el => el.textContent === "Event 3").click();
if (opened.join() !== "3,Audio") throw Error("Wrong duty target");
let blob, report;
URL.createObjectURL = data => { blob = data; return "blob:workload"; };
HTMLAnchorElement.prototype.click = () => {};
window.open = () => ({ document: { open() {}, write(html) { report = html; }, close() {} }, focus() {}, print() {} });
const click = text => [...document.querySelectorAll("button")].find(el => el.textContent === text).click();
click("Export workload");
const csv = await blob.text();
if (!csv.includes("Busiest day") || !csv.includes("Lee Example") || csv.includes("Pat Example")) throw Error("Incorrect export");
click("Print workload");
const print = new DOMParser().parseFromString(report, "text/html");
if (print.querySelectorAll("thead th")[3].textContent !== "Busiest day" ||
  print.querySelector("tbody tr").cells[3].textContent !== "2") throw Error("Incorrect print columns");
click("Reset filters");
await tick();
if (minimum.value || !document.querySelector('button[aria-label="Pat Example · Busiest day · 1"]')) throw Error("Threshold not reset");
const header = index => document.querySelectorAll("thead th")[index];
const checkOrder = async (column, direction, first) => {
  header(column).querySelector("button").click();
  await tick();
  if (header(column).getAttribute("aria-sort") !== direction || document.querySelector("tbody th").textContent !== first)
    throw Error("Incorrect sort " + column + " " + direction);
};
await checkOrder(3, "descending", "Lee Example");
await checkOrder(3, "ascending", "Pat Example");
click("Export workload");
const ordered = await blob.text();
if (ordered.indexOf("Pat Example") > ordered.indexOf("Lee Example")) throw Error("CSV order");
click("Print workload");
if (report.indexOf("Pat Example") > report.indexOf("Lee Example")) throw Error("Print order");
await checkOrder(5, "descending", "Lee Example");
await checkOrder(0, "ascending", "Lee Example");
await checkOrder(0, "descending", "Pat Example");
click("Reset filters");
await tick();
if (header(2).getAttribute("aria-sort") !== "descending") throw Error("Sort not reset");
root.unmount();
document.body.textContent = "PASS workload peak";
