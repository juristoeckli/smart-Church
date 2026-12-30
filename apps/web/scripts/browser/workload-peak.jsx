import React from "react";
import { createRoot } from "react-dom/client";
import { VolunteerWorkload } from "../../src/VolunteerWorkload";

const contacts = ["Lee", "Pat"].map(id => ({ id, firstName: id, lastName: "Example" }));
const events = [1,1,2,2,3,3].map((day, i) => ({
  id: String(i), room: i ? "Chapel" : "Studio", location: "West", title: "Event " + i, eventDate: "2027-01-0" + day, startTime: "10:00", endTime: "11:00",
  positions: [{ name: "Audio", contactId: "Lee", responseStatus: i === 5 ? "declined" : "accepted" },
    ...(i === 0 ? [{ name: "Band", contactId: "Lee" }, { name: "Video", contactId: "Pat" }] : [])],
}));
events.push({ ...events[0], id: "other", title: "Other", positions: [{ name: "Kids" }] },
  { ...events[0], id: "open", title: "Open", positions: [{ name: "Audio" }] });
let opened;
const root = createRoot(document.getElementById("root"));
root.render(<VolunteerWorkload events={events} history={events} today="2027-01-01" contacts={contacts}
  matchesCategory={position => position.name !== "Kids"} onOpenEvent={(event, target) => { opened = [event.id, target?.role]; }} onNotice={() => {}} />);
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
async function waitForChecks(container, expected, text) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (checks.length >= expected && container.textContent.includes(text) && !container.textContent.includes("Checking availability")) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error("Availability did not settle " + checks.length + " / " + expected + " " + container.textContent);
}
await tick();
const label = text => [...document.querySelectorAll("label")].find(el => el.textContent.includes(text));
label("Summarize by volunteer").querySelector("input").click();
await tick();
async function hours(field, value) {
  const input = label(field + " scheduled hours").querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
}
const listed = name => document.querySelector('button[aria-label*="' + name + ' Example · Busiest day"]');
const service = label("Service, location or room").querySelector("input");
async function filterService(value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(service, value);
  service.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
}
await filterService(" chapel ");
if (!listed("Lee") || listed("Pat")) throw Error("Room did not narrow workload");
const overlaps = [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Overlapping duties"));
overlaps.click();
await tick();
if (!overlaps.parentElement.textContent.includes("Event 0 · West · Studio") ||
    !overlaps.parentElement.textContent.includes("Event 1 · West · Chapel"))
  throw Error("Room filter hid a collision in another room");
overlaps.click();
await filterService("WEST");
if (!listed("Pat")) throw Error("Location did not restore matching volunteer");
await filterService("Event 2");
if (!listed("Lee") || listed("Pat")) throw Error("Title did not narrow workload");
await filterService("");
const consecutive = label("Minimum consecutive duty days").querySelector("input");
async function filterDays(value) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(consecutive, value);
  consecutive.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
}
await filterDays("3");
if (!listed("Lee") || listed("Pat")) throw Error("Consecutive day threshold");
document.querySelector('button[aria-label="Lee Example · Consecutive duty days · 3"]').click();
await tick();
const run = [...document.querySelectorAll("tbody li button")];
if (run.length !== 6 || run.some(el => el.textContent.includes("Event 5")) || !run.some(el => el.textContent === "Event 4 · West · Chapel"))
  throw Error("Consecutive days excluded a role or included a decline");
await filterDays("");
await hours("Maximum", "1.5");
if (listed("Lee") || !listed("Pat")) throw Error("Maximum hours");
await hours("Minimum", "3");
if (!document.querySelector('[role="alert"]') || listed("Pat")) throw Error("Invalid range");
await hours("Maximum", "3");
if (!listed("Lee") || listed("Pat")) throw Error("Inclusive hours or overlap counting");
document.querySelector('button[aria-label*="Lee Example · Scheduled"]').click();
await tick();
const week = document.querySelector(".workload-week");
if (!week?.open || !week.querySelector("summary").textContent.includes("3:00 · Events (5)") ||
    week.querySelectorAll("li").length !== 6 || week.textContent.includes("Event 5")) throw Error("Weekly hours breakdown");
const unknown = label("Only volunteers with untimed events").querySelector("input");
unknown.click();
await tick();
if (listed("Lee")) throw Error("Timed volunteer included");
unknown.click();
await hours("Minimum", "");
await hours("Maximum", "");
const minimum = label("Minimum events on one day").querySelector("input");
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(minimum, "2");
minimum.dispatchEvent(new Event("input", { bubbles: true }));
await tick();
if (document.querySelector('button[aria-label*="Pat Example · Busiest day"]')) throw Error("Threshold ignored");
document.querySelector('button[aria-label="Lee Example · Busiest day · 2"]').click();
await tick();
const duties = [...document.querySelectorAll("tbody li button")];
if (duties.length !== 5 || duties.some(el => /Event [45]/.test(el.textContent))) throw Error("Incorrect peak dates");
duties.find(el => el.textContent === "Event 3 · West · Chapel").click();
if (opened.join() !== "3,Audio") throw Error("Wrong duty target");
// Avoid native file reads racing the headless browser's virtual clock.
window.Blob = class extends Blob {
  constructor(parts, options) {
    super(parts, options);
    if (parts.every(part => typeof part === "string")) this.content = parts.join("");
  }
  async text() { return this.content ?? super.text(); }
};
let blob, report;
URL.createObjectURL = data => { blob = data; return "blob:workload"; };
HTMLAnchorElement.prototype.click = () => {};
window.open = () => ({ document: { open() {}, write(html) { report = html; }, close() {} }, focus() {}, print() {} });
const click = text => [...document.querySelectorAll("button")].find(el => el.textContent === text).click();
click("Export workload");
const csv = await blob.text();
if (!csv.includes("Consecutive duty days") || !csv.includes("Busiest day") || !csv.includes("Lee Example") || csv.includes("Pat Example")) throw Error("Incorrect export");
click("Export weekly workload");
const weekly = await blob.text();
if (!weekly.includes("2026-12-28") || !weekly.includes("2027-01-03") || !weekly.includes("3:00") || weekly.includes("Pat Example")) throw Error("Weekly CSV");
click("Print weekly workload");
const weeklyPrint = new DOMParser().parseFromString(report, "text/html");
if (weeklyPrint.querySelectorAll("tbody tr").length !== 1 || weeklyPrint.querySelector("tbody tr").cells[4].textContent !== "5") throw Error("Weekly event count");
click("Print workload");
const print = new DOMParser().parseFromString(report, "text/html");
if (print.querySelectorAll("thead th")[3].textContent !== "Busiest day" ||
  print.querySelector("tbody tr").cells[16].textContent !== "3" || print.querySelector("tbody tr").cells[3].textContent !== "2") throw Error("Incorrect print columns");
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
await checkOrder(16, "descending", "Lee Example");
await checkOrder(16, "ascending", "Pat Example");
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
if (!header(7).textContent.includes("n=8")) throw Error("Original event count");
label("Share of events with matching roles").querySelector("input").click();
await tick();
const included = document.querySelector(".workload-counted-events");
included.open = true;
if (!header(7).textContent.includes("n=7") || document.querySelector("tbody tr").cells[7].textContent !== "71%" ||
    included.textContent.includes("Other") || !included.textContent.includes("Open")) throw Error("Role event share");
[...included.querySelectorAll("button")].find(button => button.textContent.includes("Open")).click();
if (opened[0] !== "open") throw Error("Wrong counted event");
click("Export workload");
if (!(await blob.text()).includes("Share of events with matching roles (n=7)")) throw Error("Missing share basis");
click("Reset filters");
await tick();
if (!header(7).textContent.includes("n=8")) throw Error("Basis not reset");
await filterService("Studio");
overlaps.click();
await tick();
if (!overlaps.parentElement.textContent.includes("Overlap (minutes) · 60")) throw Error("Missing overlap length");
click("Export overlapping duties");
const collisionCsv = await blob.text();
if (collisionCsv.trim().split("\n").length !== 2 ||
    !["Lee Example", "Studio", "Chapel", "Audio / Band", "60", "Event 0", "Event 1"].every(value => collisionCsv.includes(value)) ||
    collisionCsv.includes("Pat Example") || collisionCsv.split("\n")[1].includes("Event 2")) throw Error("Filtered overlap CSV");
root.render(<VolunteerWorkload key="details" events={[
  { ...events[0], startTime: "23:15:00", endTime: "01:30:00", room: "<Studio>" },
  { ...events[1], isAllDay: true },
]} history={events} today="2027-01-01" contacts={contacts} matchesCategory={() => true}
  onOpenEvent={() => {}} onNotice={() => {}} />);
await tick();
click("Export workload");
const detailedCsv = await blob.text();
if (!["Time", "Location", "Room", "23:15–01:30 (+1)", "West", "<Studio>", "Chapel"].every(value => detailedCsv.includes(value))
    || detailedCsv.includes("10:00")) throw Error("Detailed CSV scheduling fields");
click("Print workload");
const detailed = new DOMParser().parseFromString(report, "text/html");
const rowsByRoom = [...detailed.querySelectorAll("tbody tr")];
const studio = rowsByRoom.find(row => row.cells[9]?.textContent === "<Studio>");
const chapel = rowsByRoom.find(row => row.cells[9]?.textContent === "Chapel");
if (studio?.cells[7].textContent !== "23:15–01:30 (+1)" || studio.cells[8].textContent !== "West" ||
    !chapel?.cells[7].textContent || chapel.cells[7].textContent.includes("10:00")) throw Error("Detailed print scheduling fields");
const history = [1, 31].map((day, i) => ({ ...events[0], id: "past" + i, title: "Prior " + i,
  eventDate: "2026-12-" + String(day).padStart(2, "0"),
  positions: [{ name: "Audio", contactId: contacts[i].id, responseStatus: "accepted" }] }));
const overnight = { ...events[0], id: "night", title: "Night shift", eventDate: "2026-12-31", startTime: "23:00", endTime: "10:15",
  positions: [{ name: "Video", contactId: "Lee", responseStatus: "pending" }] };
history.push(overnight, { ...overnight, id: "edge", title: "Adjacent", endTime: "10:00" },
  { ...overnight, id: "hidden", title: "Hidden shift", positions: [{ name: "Audio", contactId: "Lee", sourceAssigneeName: "Name hidden in ChurchTools" }] },
  { ...overnight, id: "decline", title: "Declined shift", positions: [{ name: "Audio", contactId: "Lee", responseStatus: "declined" }] });
const checks = [];
window.fetch = async (url, options) => {
  checks.push([url, options.headers["x-department-id"]]);
  return Response.json({ absent: true, overlap: true });
};
root.render(<VolunteerWorkload key="untimed" events={[...events, { ...events[0], id: "all-day", eventDate: "2027-01-04", isAllDay: true,
  positions: [{name:"Video",contactId:"Pat"}] }]} history={events} today="2027-01-01" contacts={contacts}
  matchesCategory={() => true} onOpenEvent={() => {}} onNotice={() => {}} />);
await tick();
label("Summarize by volunteer").querySelector("input").click();
await tick();
await hours("Maximum", "1");
label("Only volunteers with untimed events").querySelector("input").click();
await tick();
if (!listed("Pat") || listed("Lee")) throw Error("All-day duty not flagged");
click("Print weekly workload");
const weeks = new DOMParser().parseFromString(report, "text/html").querySelectorAll("tbody tr");
if (weeks.length !== 2 || weeks[1].cells[3].textContent !== "0:00" || weeks[1].cells[5].textContent !== "1" ||
    report.includes("Lee Example")) throw Error("Untimed week dropped");
click("Reset filters");
await tick();
if (!listed("Pat") || !listed("Lee")) throw Error("Hours filters did not reset");
root.render(<VolunteerWorkload key="previous" departmentId="site" events={[{ ...events.at(-1), positions: [{name:"Audio"}, {name:"Audio"}] }]} history={history} today="2027-01-01"
  contacts={contacts} matchesCategory={() => true} onReviewVacancy={(event, index, id) => { opened = [event.id, index, id]; }} onOpenEvent={event => { opened = event.id; }} onNotice={() => {}} />);
await tick();
[...document.querySelectorAll("summary")].find(el => el.textContent.includes("Previous volunteers")).click();
await tick();
const days = label("Minimum days").querySelector("input");
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(days, "31");
days.dispatchEvent(new Event("input", { bubbles: true }));
await tick();
click("Export previous volunteers");
const previous = await blob.text();
if (!previous.includes("Lee Example") || previous.includes("Pat Example") || !previous.includes("2026-12-01") ||
    !["10:00–11:00", "West", "Studio"].every(value => previous.includes(value))) throw Error("Previous volunteer export");
const vacancies = [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Review matching open roles"));
vacancies.click();
await waitForChecks(vacancies.parentElement, 1, "Recorded absence · Overlapping duty");
if (checks.length !== 1 || checks[0].join() !== "/api/events/open/staffing-availability/Lee,site" ||
    !vacancies.parentElement.textContent.includes("Recorded absence · Overlapping duty")) throw Error("Incorrect vacancy availability");
const conflict = vacancies.parentElement.querySelector(".staffing-person-link");
if (!conflict?.textContent.includes("Night shift") || /Adjacent|Hidden shift|Declined shift/.test(vacancies.parentElement.textContent))
  throw Error("Wrong vacancy conflicts");
conflict.click();
if (opened !== "night") throw Error("Wrong conflicting event");
const hide = label("Hide roles with overlapping duties").querySelector("input");
hide.click();
await tick();
if (vacancies.parentElement.querySelector("button")) throw Error("Overlapping vacancy still visible");
hide.click();
await tick();
vacancies.parentElement.querySelector("button").click();
if (opened.join() !== "open,0,Lee") throw Error("Wrong vacancy or volunteer");
click("Prior 0 · West · Studio");
if (opened !== "past0") throw Error("Wrong previous duty");
click("Reset filters");
await tick();
if (days.value || !document.body.innerText.includes("Prior 1")) throw Error("Previous filter reset");
checks.length = 0;
window.fetch = async url => {
  checks.push(url);
  return url.includes("/slot-5/") && checks.length === 6 ? Response.json({}, { status: 503 }) : Response.json({ absent: url.includes("/slot-1/"), overlap: url.includes("/slot-2/") });
};
const upcoming = Array.from({length: 6}, (_, i) => ({ ...events.at(-1), id: "slot-" + i }));
root.render(<VolunteerWorkload key="pages" departmentId="site" events={upcoming} history={history.slice(0, 2)} today="2027-01-01"
  contacts={contacts} matchesCategory={() => true} onReviewVacancy={() => {}} onOpenEvent={() => {}} onNotice={() => {}} />);
await tick();
[...document.querySelectorAll("summary")].find(el => el.textContent.includes("Previous volunteers")).click();
await tick();
const more = [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Review matching open roles"));
more.click();
await waitForChecks(more.parentElement, 5, "No absence or overlap found");
if (checks.length !== 5 || !more.parentElement.textContent.includes("No absence or overlap found")) throw Error("First availability page");
click("Show more events (1)");
await waitForChecks(more.parentElement, 6, "Availability could not be checked");
if (checks.length !== 6 || !more.parentElement.textContent.includes("Availability could not be checked")) throw Error("Missing failed check");
label("Hide roles with overlapping duties").querySelector("input").click();
await tick();
label("Hide roles during recorded absences").querySelector("input").click();
await tick();
const visible = () => more.parentElement.querySelectorAll("button[data-no-translate]").length;
if (visible() !== 4 || checks.length !== 6) throw Error("Remote filters or duplicate lookup");
click("Retry availability check");
await waitForChecks(more.parentElement, 7, "No absence or overlap found");
if (checks.length !== 7 || !checks.at(-1).includes("/slot-5/") || more.parentElement.textContent.includes("Availability could not be checked"))
  throw Error("Failed retry");
click("Reset filters");
await tick();
if (visible() !== 6 || checks.length !== 7) throw Error("Reset availability filters");
const splitWeeks = [...events, { ...events[0], id: "next", eventDate: "2027-01-04" }];
root.render(<VolunteerWorkload key="weekly" events={splitWeeks} history={splitWeeks} contacts={contacts}
  today="2027-01-01" matchesCategory={() => true} onOpenEvent={() => {}} onNotice={() => {}} />);
await tick();
label("Summarize by volunteer").querySelector("input").click();
await tick();
const weeklyInput = label("in a single week").querySelector("input");
async function weeklyLimit(value, input = weeklyInput) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
}
await checkOrder(12, "descending", "Lee Example");
document.querySelector('button[aria-label="Lee Example · Busiest week (h:mm) · 3:00"]').click();
await tick();
if (document.querySelectorAll(".workload-week").length !== 1 || !document.querySelector(".workload-week").open)
  throw Error("Busiest week included a quieter week");
click("Print workload");
const peakRow = new DOMParser().parseFromString(report, "text/html").querySelector("tbody tr");
if (peakRow.cells[5].textContent !== "4:00" || peakRow.cells[12].textContent !== "3:00") throw Error("Peak week print");
click("Export workload");
const peakCsv = await blob.text();
if (!peakCsv.includes("Busiest week (h:mm)") || !peakCsv.includes("3:00") || !peakCsv.includes("4:00")) throw Error("Peak week CSV");
document.querySelector('button[aria-label="Pat Example · Busiest week (h:mm) · 1:00"]').click();
await tick();
if (document.querySelectorAll(".workload-week").length !== 2) throw Error("Tied busiest weeks");
await weeklyLimit("3.5");
if (listed("Lee")) throw Error("Combined hours from separate weeks");
await weeklyLimit("3");
if (!listed("Lee") || listed("Pat")) throw Error("Weekly threshold");
click("Export weekly workload");
const filteredWeeks = await blob.text();
if (!filteredWeeks.includes("2026-12-28") || filteredWeeks.includes("2027-01-04") || filteredWeeks.includes("Pat Example"))
  throw Error("Weekly threshold export");
click("Print weekly workload");
if (!report.includes("in a single week 3") || report.includes("Pat Example")) throw Error("Weekly threshold print");
click("Reset filters");
await tick();
if (weeklyInput.value || !listed("Pat")) throw Error("Weekly reset");
const cap = label("Maximum hours in the busiest week").querySelector("input");
await weeklyLimit("1", cap);
if (!listed("Pat") || listed("Lee")) throw Error("Weekly cap");
click("Export weekly workload");
const capped = await blob.text();
if (capped.includes("Lee Example") || capped.split("Pat Example").length !== 3) throw Error("Weekly cap CSV");
click("Print weekly workload");
if (!report.includes("busiest week 1") || report.includes("Lee Example")) throw Error("Weekly cap print");
await weeklyLimit("2");
if (!document.querySelector('[role="alert"]') || listed("Pat") || listed("Lee")) throw Error("Invalid weekly range");
await weeklyLimit("3", cap);
if (!listed("Lee") || listed("Pat")) throw Error("Inclusive weekly cap");
click("Reset filters");
await tick();
if (cap.value || !listed("Pat")) throw Error("Weekly cap reset");
const imported = { ...events[0], id: "imported", importedFrom: "churchtools", positions: [
  { name: "Audio", sourceAssigneeName: "Name hidden in ChurchTools" },
  { name: "Audio", sourceAssigneeName: "External Example" },
  { name: "Audio", sourceAssigneeName: "External Example" },
  { name: "Video", guestAssigneeName: "Guest Example" },
  { name: "Band", contactId: "Lee" },
] };
root.render(<VolunteerWorkload key="imported" events={[imported]} history={[imported]} today="2027-01-01" contacts={contacts}
  matchesCategory={() => true} onOpenEvent={(event, target) => { opened = { event, target }; }} onNotice={() => {}} />);
await tick();
const importedDuties = [...document.querySelectorAll("li button[data-no-translate]")];
if (importedDuties.length !== 4 || document.body.textContent.includes("Name hidden in ChurchTools"))
  throw Error("Hidden or repeated imported roles");
const visited = new Set();
for (const button of importedDuties) {
  button.click();
  const slot = opened.target?.roleNumber;
  if (opened.event !== imported || !slot || opened.target.snapshot !== imported.positions[slot - 1])
    throw Error("Missing assignment snapshot");
  visited.add(slot);
}
if ([...visited].sort().join() !== "2,3,4,5") throw Error("Wrong imported workload slots");
const overlap = [
  { ...events[0], eventDate:"2027-01-03", startTime:"23:00", endTime:"00:30" },
  { ...events[1], eventDate:"2027-01-03", startTime:"23:30", endTime:"01:30",
    positions:[{name:"Audio",contactId:"Lee",sourceResponseStatus:"pending"}] },
  { ...events[5], eventDate:"2027-01-04" },
];
root.render(<VolunteerWorkload key="commitment" events={overlap} history={overlap} contacts={contacts}
  today="2027-01-01" matchesCategory={() => true} onOpenEvent={(event,target) => { opened = { event, target }; }} onNotice={() => {}} />);
await tick();
label("Summarize by volunteer").querySelector("input").click();
await tick();
await checkOrder(14, "descending", "Lee Example");
const lee = document.querySelector("tbody tr").cells;
if (lee[5].textContent !== "2:30" || lee[14].textContent !== "1:30" || lee[15].textContent !== "1:00")
  throw Error("Overlapping hours split");
if (lee[17].textContent !== "1:00") throw Error("Overnight overlap duration");
lee[17].querySelector("button").click();
await tick();
const overlapList = lee[17].closest("tr").nextElementSibling;
if (overlapList.querySelectorAll("li").length !== 3 || !["Event 0","Event 1","Band"].every(value=>overlapList.textContent.includes(value))
    || overlapList.textContent.includes("Event 5")) throw Error("Wrong overlapping duties " + overlapList.textContent);
lee[14].querySelector("button").click();
await tick();
if (lee[14].closest("tr").nextElementSibling.querySelectorAll("li").length !== 1) throw Error("Pending duty in confirmed hours");
lee[15].querySelector("button").click();
await tick();
const extra = lee[15].closest("tr").nextElementSibling;
if (extra.querySelectorAll("li").length !== 1 || !extra.textContent.includes("Event 1") || !extra.textContent.includes("23:30–01:30"))
  throw Error("Fully covered request or declined duty in additional hours");
extra.querySelector("li button").click();
if (opened.event !== overlap[1] || opened.target.roleNumber !== 1 || opened.target.snapshot !== overlap[1].positions[0])
  throw Error("Additional hours opened the wrong roster slot");
click("Print weekly workload");
const breakdown = [...new DOMParser().parseFromString(report, "text/html").querySelectorAll("tbody tr")]
  .filter(row => row.cells[0].textContent.includes("Lee")).map(row => [row.cells[7].textContent,row.cells[8].textContent,row.cells[9].textContent].join("/"));
if (breakdown.join() !== "1:00/0:00/0:30,0:30/1:00/0:30") throw Error("Weekly confirmation hours " + breakdown);
click("Export workload");
const hoursCsv = await blob.text();
if (!hoursCsv.includes("Overlapping time (h:mm)") || !hoursCsv.split("\n").find(row=>row.includes("Lee Example"))?.trim().endsWith('"1:00"')) throw Error("Overlap CSV " + hoursCsv);
if (!hoursCsv.includes("Additional unconfirmed (h:mm)")) throw Error("Missing confirmation hours export");

const overlapFilter = label("Only volunteers with overlapping timed events").querySelector("input");
overlapFilter.click();
await tick();
if (!listed("Lee") || listed("Pat")) throw Error("Wrong overlapping volunteers");
overlapFilter.click();
await tick();
if (!listed("Pat")) throw Error("Overlap filter failed to clear");
const limitInput = label("Maximum hours in the busiest week").querySelector("input");
await weeklyLimit("1",limitInput);
const mode = label("Weekly limit review").querySelector("select");
async function chooseMode(value) {
  mode.value = value;
  mode.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
}
await chooseMode("crossing");
const flagged = document.querySelector('button[aria-label="Lee Example · Weeks over limit · 1"]');
if (!flagged || listed("Pat")) throw Error("Weekly limit boundary");
flagged.click();
await tick();
if (document.querySelectorAll(".workload-week").length !== 1 || !document.querySelector(".workload-week").textContent.includes("Event 1"))
  throw Error("Missing weekly review duties");
click("Export weekly workload");
const crossingCsv = await blob.text();
if (!crossingCsv.includes("Overlapping time (h:mm)") || !crossingCsv.trim().endsWith('"0:30"')) throw Error("Wrong weekly overlap " + crossingCsv);
if (!crossingCsv.includes("2027-01-04") || crossingCsv.includes("2026-12-28")) throw Error("Weekly risk CSV");
await chooseMode("exceeded");
if (listed("Lee")) throw Error("Exact confirmed limit counted as exceeded");
await weeklyLimit("0.75",limitInput);
click("Print weekly workload");
const exceededReport = new DOMParser().parseFromString(report,"text/html");
if (!report.includes("Confirmed duties exceed limit") || exceededReport.querySelectorAll("tbody tr").length !== 1 ||
    exceededReport.querySelector("tbody tr").cells[7].textContent !== "1:00") throw Error("Confirmed overload report");
click("Reset filters");
await tick();
if (label("Weekly limit review") || !listed("Pat")) throw Error("Limit review reset");
root.unmount();
document.body.textContent = "PASS workload peak";
