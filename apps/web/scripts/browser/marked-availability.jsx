import "./text-download.mjs";
import { duplicateVolunteerLabels, ServiceVolunteerOptions } from "../../src/ServiceVolunteerOptions";
import { EventStaffingSuggestions } from "../../src/EventStaffingSuggestions";
import { MultiEventStaffing } from "../../src/MultiEventStaffing";
import React from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MarkedAvailabilityReview } from "../../src/VolunteerAvailability";

const schedule = Array.from({ length: 8 }, (_, i) => ({
  id: String(i), title: "Service " + i, eventDate: "2026-12-0" + (i+1), startTime: "09:00", rosterRevision: "1",
  cancelledAt: i === 7 ? "2026-11-01" : null, positions: [{ name: "Audio", contactId: "person" }],
}));
schedule[6].positions.push({ name: "Video", category: "Tech", contactId: "second" });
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
  return Response.json({ incomplete: false, unverified: !recovered && id === "4", unverifiedSlots: id === "4" ? [0] : [], rosterRevision: !recovered && id === "3" ? "2" : "1",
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
  async function scanCsv() {
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    let report;
    try {
      URL.createObjectURL = blob => { report = blob; return create.call(URL, blob); };
      HTMLAnchorElement.prototype.click = function () {
        if (this.download !== "marked-availability.csv") throw Error("Unexpected filename");
      };
      panel.querySelector(".availability-csv").click();
      return await report.text();
    } finally {
      URL.createObjectURL = create;
      HTMLAnchorElement.prototype.click = click;
    }
  }
  const roleSelect = panel.querySelector('select[aria-label="All conflict roles"]');
  const beforeFilter = calls.length;
  roleSelect.value = [...roleSelect.options].find(o => o.textContent === "Tech · Video (1)").value;
  roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await choose("all", 1, "Video");
  if (opened.join() !== "6,1") throw Error("Role filter lost position index");
  await choose("absent", 0);
  await choose("overlap", 1, "Video");
  const videoCsv = await scanCsv();
  if (videoCsv.split("\r\n").length !== 2 || !videoCsv.includes('"Service 6","Tech","Video","2","0","1"') ||
      /Audio|Parallel|person|second|denied/.test(videoCsv)) throw Error("Wrong filtered conflict CSV " + videoCsv);
  if (calls.length !== beforeFilter) throw Error("Role filtering repeated scan");
  await choose("unlinked", 1);
  const missingLink = panel.querySelector(".unverified-slot-link");
  if (!missingLink?.textContent.includes("Audio · #1")) throw Error("Missing unverified audio slot");
  missingLink.click();
  if (opened?.join() !== "4,0") throw Error("Wrong unverified event");
  const missingCsv = await scanCsv();
  if (missingCsv.split("\r\n").length !== 2 ||
      !missingCsv.includes('"Service 4","","Audio","1","","","Missing linked contact"') ||
      /person|second|Video/.test(missingCsv)) throw Error("Incorrect unlinked CSV " + missingCsv);
  await choose("incomplete", 3);
  const issuesCsv = await scanCsv();
  if (issuesCsv.split("\r\n").length !== 4 || !issuesCsv.includes("Access denied") ||
      !issuesCsv.includes("Roster changed") || !issuesCsv.includes("Missing linked contact") ||
      issuesCsv.includes("Service 6")) throw Error("Wrong incomplete check CSV");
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
  await choose("unchecked", 4);
  const pendingCsv = await scanCsv();
  if (!pendingCsv.includes("Service 6") || pendingCsv.includes("Service 2") ||
      pendingCsv.split("Not checked").length !== 5) throw Error("Unchecked export mixed results");
  await choose("clear", 3);
  const clearCsv = await scanCsv();
  if (clearCsv.includes("Service 6") || !clearCsv.includes("Service 2") ||
      clearCsv.split("No conflicts reported").length !== 4 || calls.length !== beforeResume)
    throw Error("Unchecked event reported as clear");
  panel.querySelector("button:nth-of-type(2)").click();
  await delay(150);
  if (calls.slice(beforeResume).join() !== "3,4,5,6" || !panel.textContent.includes("7 / 7") ||
      panel.querySelectorAll("li").length !== 1) throw Error("Resume lost progress");
  async function shortReview(departmentId, events) {
    flushSync(() => root.render(<MarkedAvailabilityReview marked={new Set(["5", "6"])} schedule={events}
      departmentId={departmentId} onOpenSlot={(event,index) => {opened = [event.id,index];}} onReload={async () => {}} t={s => s} />));
    await delay(100);
    const scanPanel = document.querySelector(".marked-availability-scan");
    if (!scanPanel || scanPanel.querySelector(".availability-csv")) throw Error("Missing short scan or retained results");
    return scanPanel;
  }
  async function scanShort(scanPanel) {
    scanPanel.querySelector("button").click();
    await delay(100);
    if (!scanPanel.textContent.includes("2 / 2") || !scanPanel.querySelector(".availability-csv"))
      throw Error("Single page availability scan failed");
  }
  await scanShort(await shortReview("d", schedule));
  await scanShort(await shortReview("other", schedule));
  await shortReview("other", schedule.map(event => event.id === "6" ? {...event, rosterRevision:"2"} : event));
  const article = () => document.querySelector(".event-multi-staffing article:last-child");
  if (!article().textContent.includes("Reload roster")) throw Error("Stale revision accepted");
  window.fetch = async () => Response.json({ conflicts: [], incomplete: false });
  await shortReview("missing-revision", schedule);
  if (!article().textContent.includes("Reload roster")) throw Error("Missing revision accepted");
  const conflict = {positionIndex:0, contactId:"person", name:"Audio", absent:true};
  window.fetch = async () => Response.json({ rosterRevision:"1", incomplete:false,
    conflicts:[conflict, conflict, {...conflict, name:"Outdated position", contactId:"former"}] });
  await shortReview("changed-assignee", schedule);
  if (!article().textContent.includes("Check availability again") || article().textContent.includes("Outdated position") ||
      article().querySelectorAll("li").length !== 1) throw Error("Invalid or duplicate conflict displayed");
  window.fetch = async url => Response.json({ rosterRevision:"1", incomplete:false, unverified:true,
    unverifiedSlots:url.includes("/6/") ? [1,1,-1,99,"0"] : [0], conflicts:[] });
  const lastPanel = await shortReview("unverified", schedule);
  const unknown = article().querySelectorAll(".unverified-slots button");
  if (unknown.length !== 1 || !unknown[0].textContent.includes("Tech · Video · slot 2"))
    throw Error("Wrong unverified position");
  opened = null;
  unknown[0].click();
  if (opened?.join() !== "6,1") throw Error("Wrong unverified position link");
  await scanShort(lastPanel);
  const mode = lastPanel.querySelector("select");
  mode.value = "unlinked";
  mode.dispatchEvent(new Event("change", {bubbles:true}));
  await delay(30);
  const unlinkedRoles = lastPanel.querySelector('select[aria-label="All unlinked roles"]');
  unlinkedRoles.value = [...unlinkedRoles.options].find(option => option.textContent === "Tech · Video (1)").value;
  unlinkedRoles.dispatchEvent(new Event("change", {bubbles:true}));
  await delay(30);
  const retryUrls = [];
  window.fetch = async url => {
    retryUrls.push(url);
    return Response.json({rosterRevision:"1", incomplete:false, unverified:false, conflicts:[]});
  };
  lastPanel.querySelector(".retry-unlinked").click();
  await delay(100);
  if (retryUrls.join() !== "/api/events/6/volunteer-conflicts" || lastPanel.querySelectorAll("li").length !== 1 ||
      !lastPanel.querySelector("li").textContent.includes("Service 5")) throw Error("Wrong scoped availability retry");
  const audio = { name: "Audio", staffingRoleId: "audio", canEditAssignment: true };
  const filled = { ...audio, contactId: "other", responseStatus: "accepted" };
  const declined = { ...filled, responseStatus: "declined", qualificationIds: ["dated"] };
  const dates = [
    [filled, { ...audio, qualificationIds: ["pending"] }, audio, declined],
    [declined, { ...audio, guestAssigneeName: "Guest" }, { ...audio, churchToolsManaged: true }],
    [{ ...filled, contactId: "lee" }, audio],
    [audio], [audio], [{ ...audio, canEditAssignment: false }], [filled],
  ].map((positions, i) => ({ ...schedule[i], positions, importedFrom: i === 3 ? "churchtools" : undefined,
    cancelledAt: i === 4 ? "2026-11-01" : undefined }));
  dates[5].eventDate = "2026-12-08";
  dates[6].eventDate = "2026-12-15";
  const inputs = [];
  const previews = [];
  let appliedInput, kept, openedConflict, availabilityCalls = 0;
  const otherDuty = { ...dates[1], id: "other-duty", title: "Parallel rehearsal", positions: [
    { ...filled, contactId: "lee", responseStatus: "declined" },
    { ...filled, contactId: "lee", name: "Mixer" }, { ...filled, contactId: "lee", name: "Lights" },
  ] };
  window.fetch = async (url, options) => {
    if (url.endsWith("/series-availability")) {
      const body = JSON.parse(options.body);
      if (body.contactIds.join() !== "zoe,lee" || body.dates.length !== (availabilityCalls < 3 ? 4 : 3) || body.startTime !== "09:00" ||
          options.headers["x-department-id"] !== "site" || options.headers["x-csrf-token"] !== "test") throw Error("Bad scope");
      availabilityCalls++;
      if (availabilityCalls === 1) return Response.json({}, { status: 503 });
      return Response.json({ incomplete: availabilityCalls === 2, conflicts: body.dates.includes(dates[5].eventDate) ? [{ date: dates[5].eventDate, contactId: "lee" }] : [] });
    }
    if (url.endsWith("/staffing-bulk/apply")) {
      appliedInput = JSON.parse(options.body);
      return Response.json({ applied: 1, skipped: 1, appliedEventIds: ["2"], skippedEventIds: ["1"] });
    }
    if (!url.endsWith("/staffing-bulk/preview")) throw Error("Unexpected request " + url);
    const input = JSON.parse(options.body);
    inputs.push(input);
    const ids = input.eventIds;
    previews.push(ids.join());
    if (previews.length === 3) return Response.json({ revision: "1", readyCount: ids.length, rows: ids.map(eventId => ({
      ...dates[Number(eventId)], eventId, positionIndex: eventId === "0" ? 3 : 0, status: "ready",
      positions: [{ positionIndex: eventId === "0" ? 3 : 0, name: "Audio", occupied: eventId === "0",
        ...(eventId === "0" ? { contactName: "Former volunteer", response: "declined" } : {}) }],
    })) });
    return Response.json({ revision: "1", readyCount: 1, rows: ids.map(eventId => ({
      ...dates[Number(eventId)], ...(previews.length === 1 ? { endTime: "10:30", positionIndex: 3,
        positions: [{ positionIndex: 3, name: "Audio", contactName: "Former volunteer", occupied: true, response: "declined" }] } : {}), eventId, status: previews.length === 1 || eventId === "2" ? "ready" : "ineligible",
      reasons: previews.length === 1 ? [] : [["absence", "qualification"], ["qualification"], []][Number(eventId)],
    })) });
  };
  const refreshPlanner = items => flushSync(() => root.render(<MultiEventStaffing qualifications={[
    { id: "dated", active: true, name: "Sound", contactIds: ["lee"], expirations: { lee: dates[0].eventDate } },
    { id: "pending", active: true, name: "Safety", contactIds: ["lee"], requiresVerification: true },
  ]} schedule={[...items, otherDuty]} onOpenSlot={(event, index) => { openedConflict = [event.id, index]; }} markedEvents={items} eventIds={[...dates.map(e => e.id), "missing"]}
    roles={[{ id: "audio", name: "Audio" }]} groups={[]} contacts={[{ id: "lee", firstName: "Lee", lastName: "Example" }, { id: "zoe", firstName: "Zoe", lastName: "Example" }, { id: "old", firstName: "Archived", archivedAt: "2026-01-01" }]}
    departmentId="site" csrfToken="test" t={key => key} onApplied={(_, keep) => { kept = keep; }} />));
  refreshPlanner(dates);
  async function until(find) {
    for (let i = 0; i < 100; i++) { const result = find(); if (result) return result; await delay(10); }
    throw Error("Missing " + find + " " + document.body.textContent);
  }
  const bulk = await until(() => !lastPanel.isConnected && document.querySelector(".event-multi-staffing"));
  bulk.querySelector("summary").click();
  for (const value of ["audio", "lee"]) {
    const select = await until(() => bulk.querySelector('option[value="' + value + '"]')?.parentElement.closest("select"));
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  const comparison = bulk.querySelector(".rotation-comparison");
  comparison.querySelector("summary").click();
  const compareButtons = await until(() => comparison.querySelectorAll("li > button[aria-pressed]").length === 2 && comparison.querySelectorAll("li > button[aria-pressed]"));
  if (!compareButtons[0].textContent.includes("Zoe") || comparison.textContent.includes("Archived") ||
      !compareButtons[1].closest("li").textContent.includes("Already on team 1")) throw Error("Incorrect workload ranking " + comparison.textContent);
  const duties = compareButtons[1].closest("li").querySelector(".rotation-existing");
  duties.querySelector("summary").click();
  await until(() => duties.querySelectorAll("button").length === 3);
  if (!duties.textContent.includes("Existing services (2)") || duties.textContent.split("Audio #1").length !== 2) throw Error("Counted a declined role");
  [...duties.querySelectorAll("button")].find(button => button.textContent.includes("Lights #3")).click();
  if (openedConflict?.join() !== "other-duty,2" || inputs.length) throw Error("Wrong existing workload slot");
  duties.querySelector("summary").click();
  const volunteerPicker = bulk.querySelector('option[value="lee"]').closest("select");
  compareButtons[0].click();
  await until(() => volunteerPicker.value === "zoe");
  if (comparison.querySelector(".rotation-exclude")) throw Error("Exclusions available for an unselected person");
  compareButtons[1].click();
  await until(() => volunteerPicker.value === "lee");
  if (!bulk.textContent.includes("Events missing from the schedule are excluded (1)")) throw Error("Missing date not reported");
  bulk.querySelector(".event-staffing-dates summary").click();
  const conflictDetails = comparison.querySelector(".rotation-conflicts");
  conflictDetails.querySelector("summary").click();
  const existing = conflictDetails.querySelectorAll(".staffing-person-link");
  if (existing.length !== 2 || !existing[0].textContent.includes("Parallel rehearsal · Mixer #2") ||
      !existing[1].textContent.includes("Lights #3")) throw Error("Incorrect overlapping duties");
  existing[0].click();
  if (openedConflict?.join() !== "other-duty,1") throw Error("Incorrect overlap target");
  conflictDetails.querySelector(".rotation-exclude").click();
  await until(() => !comparison.querySelector(".rotation-conflicts"));
  const initialDates = bulk.querySelectorAll("[data-staffing-date]");
  if (initialDates[1].checked || [...initialDates].filter(input => input.checked).length !== 6 ||
      !bulk.querySelector("[data-selection-scope]").checked || inputs.length) throw Error("Overlap exclusion affected unrelated dates");
  const check = comparison.querySelector(".rotation-check");
  check.click();
  await until(() => comparison.querySelector('[role="alert"]'));
  check.click();
  await until(() => comparison.querySelector(".rotation-absence"));
  if (comparison.querySelector(".rotation-matches button, .rotation-rank-coverage, .rotation-by-date")) throw Error("Incomplete check allowed selection");
  if (comparison.textContent.includes("Absent (0)") || !comparison.querySelector('[role="status"]')) throw Error("Incomplete check implied availability");
  check.click();
  await until(() => comparison.textContent.includes("Absent (0)"));
  const rank = comparison.querySelector(".rotation-rank-coverage");
  rank.click();
  await until(() => comparison.querySelectorAll(".rotation-capacity").length === 2);
  const capacities = [...comparison.querySelectorAll(".rotation-capacity")].map(el => Number(el.textContent.match(/\d+/)[0]));
  if (capacities[0] < capacities[1] || !capacities[0] || inputs.length) throw Error("Wrong compatible services " + capacities);
  comparison.querySelector(".rotation-by-date summary").click();
  await until(() => comparison.querySelector(".rotation-date-options"));
  const dateRows = [...comparison.querySelectorAll(".rotation-date-options")];
  const serviceTwo = dateRows[2]?.textContent ?? "";
  if (dateRows.length !== 4 || dateRows.slice(0, 2).some(row => row.querySelector("button")) || !serviceTwo.includes("Zoe")
      || serviceTwo.includes("Lee") || !serviceTwo.includes("Service 2") || !serviceTwo.includes("Audio #2")
      || dateRows[3].querySelectorAll("button").length !== 2 || inputs.length)
    throw Error("Wrong per-service coverage " + dateRows.map(row => row.textContent));
  if (!dateRows[0].textContent.includes("Read-only positions") || !dateRows[1].textContent.includes("All editable positions occupied"))
    throw Error("Unavailable positions must explain why no volunteer can be selected");
  refreshPlanner(dates.map((event, i) => i === 5 ? { ...event, positions: [{ ...audio, qualificationIds: ["pending"] }] } : event));
  const unavailable = await until(() => [...comparison.querySelectorAll(".rotation-date-options")].find(row =>
    row.textContent.includes("Service 5") && row.textContent.includes("Qualifications not verified (1)")));
  if (!unavailable.textContent.includes("Absent (1)") || /Lee|Zoe/.test(unavailable.textContent))
    throw Error("Missing or identifying exclusion reasons");
  refreshPlanner(dates);
  const away = comparison.querySelector(".rotation-absence");
  if (!away.textContent.includes("Service 5")) throw Error("Wrong affected service");
  away.querySelector("summary").click();
  away.querySelector("button").click();
  await until(() => !initialDates[5].checked && !comparison.querySelector(".rotation-absence"));
  if (comparison.querySelector(".rotation-by-date") || initialDates[1].checked || inputs.length || comparison.textContent.includes("Absent (0)")) throw Error("Stale check or unrelated change");
  check.click();
  const matches = compareButtons[1].closest("li").querySelector(".rotation-matches");
  matches.querySelector("summary").click();
  const useMatches = await until(() => matches.querySelector("button"));
  if (!matches.textContent.includes("Qualified slots (1)") || !matches.textContent.includes("Audio #3") ||
      matches.textContent.includes("Service 2")) throw Error("Wrong qualified slots " + matches.textContent);
  useMatches.click();
  await until(() => [...initialDates].filter(input => input.checked).length === 1 && initialDates[0].checked);
  if (bulk.querySelector(".event-staffing-dates select").value !== "2" || inputs.length)
    throw Error("Wrong suggested slot or unexpected request");
  [...bulk.querySelectorAll("button")].find(button => button.textContent.includes("Restore (7)")).click();
  await until(() => [...initialDates].every(input => input.checked));
  const rotation = bulk.querySelector(".staffing-rotation");
  rotation.querySelector("summary").click();
  const [day, interval] = rotation.querySelectorAll("select");
  for (const control of [day, interval]) {
    control.value = "2";
    control.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  const end = rotation.querySelectorAll("input")[1];
  const changeEnd = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(end, value);
    end.dispatchEvent(new Event("input", { bubbles: true }));
  };
  changeEnd("2026-11-30");
  await until(() => rotation.querySelector('[role="alert"]') && rotation.querySelector("button").disabled);
  changeEnd("2026-12-15");
  (await until(() => rotation.querySelector("button").textContent.includes("(2)") && rotation.querySelector("button"))).click();
  const checkedDates = () => [...bulk.querySelectorAll("[data-staffing-date]")].flatMap((input,i) => input.checked ? [i] : []);
  await until(() => checkedDates().join() === "0,6");
  const scope = bulk.querySelector("[data-selection-scope]");
  const invert = [...bulk.querySelectorAll("button")].find(button => button.textContent.includes("Invert date selection"));
  const shortcut = name => [...bulk.querySelectorAll("button")].find(button => button.textContent.includes(name));
  if (!scope.checked || !shortcut("First declined slot per date (1)")) throw Error("Rotation lost its scope");
  invert.click();
  await until(() => checkedDates().join() === "1,2,3,4,5");
  if (!shortcut("First vacant slot per date (0)")?.disabled) throw Error("Vacancy outside complementary dates");
  invert.click();
  await until(() => checkedDates().join() === "0,6");
  shortcut("Only editable events with this role").click();
  await delay(20);
  if (checkedDates().join() !== "0,6" || inputs.length) throw Error("Role shortcut widened selection or submitted assignments");
  const pickSlots = async (label, expectedMode, expectedSlots) => {
    (await until(() => [...bulk.querySelectorAll("button")].find(button => button.textContent.includes(label)))).click();
    await until(() => !bulk.querySelector("tbody") && bulk.querySelectorAll(".event-staffing-dates [data-staffing-date]:checked").length === expectedSlots.length);
    bulk.querySelector("form").requestSubmit();
    await until(() => bulk.querySelectorAll("tbody tr").length === expectedSlots.length);
    if (previews.length === 1 && !bulk.querySelector(".staffing-projection")?.textContent.includes("Events 2 · 0:00 h · Untimed 2 → Events 3 · 1:30 h · Untimed 2")) throw Error("Ready duty missing from projection " + bulk.querySelector(".staffing-projection")?.textContent);
    if (previews.length === 1) {
      const changes = bulk.querySelector(".staffing-replacements");
      if (!changes?.textContent.includes("Former volunteer") || !changes.textContent.includes("Lee Example") ||
          changes.querySelector("button")) throw Error("Incorrect replacement review");
    } else if (previews.length === 3) {
      const exclude = shortcut("Exclude replacements (1)");
      if (!exclude) throw Error("Missing replacement exclusion");
      exclude.click();
      await until(() => !bulk.querySelector("tbody") && checkedDates().join() === "1");
      if (bulk.querySelector(".staffing-replacements")) throw Error("Replacement remained after exclusion");
      [...bulk.querySelectorAll("button")].find(button => button.textContent === "Restore" && button.closest("li")?.textContent.includes("Service 0")).click();
      await until(() => checkedDates().join() === "0,1");
      bulk.querySelector("form").requestSubmit();
      await until(() => bulk.querySelectorAll("tbody tr").length === 2);
    } else if (bulk.querySelector(".staffing-replacements")) throw Error("Stale replacement");
    const input = inputs.at(-1);
    if (input.occupied !== expectedMode || JSON.stringify(input.slotChoices.map(s => [s.eventId, s.positionIndex])) !== JSON.stringify(expectedSlots))
      throw Error("Incorrect slot choices " + JSON.stringify(input));
  };
  const qualified = [...bulk.querySelectorAll("label")].find(label => label.textContent.includes("Skip unconfirmed")).querySelector("input");
  const warnings = [...bulk.querySelectorAll(".event-staffing-dates small")].filter(el => el.textContent.includes("Qualification unconfirmed"));
  if (warnings.length !== 2 || !warnings[0].textContent.includes("#2 · Qualification unconfirmed · Safety") ||
    !warnings[1].textContent.includes("#1 · Qualification unconfirmed · Sound")) throw Error("Wrong qualification warnings");
  qualified.click();
  await pickSlots("First declined slot per date (1)", "cover", [["0", 3]]);
  await pickSlots("First vacant slot per date (1)", "skip", [["0", 2]]);
  qualified.click();
  await until(() => shortcut("First declined slot per date (1)") && scope.checked);
  scope.click();
  await pickSlots("First declined slot per date (2)", "cover", [["0", 3], ["1", 0]]);
  await until(() => rotation.querySelector("button").textContent.includes("(1)"));
  rotation.querySelector("button").click();
  await until(() => !bulk.querySelector("tbody") && checkedDates().join() === "0");
  bulk.querySelector("form").requestSubmit();
  await until(() => bulk.querySelectorAll("tbody tr").length === 1);
  if (inputs.at(-1).slotChoices.length !== 1 || inputs.at(-1).slotChoices[0].positionIndex !== 3)
    throw Error("Narrowing dates lost selected role or included hidden dates");
  await pickSlots("First vacant slot per date (1)", "skip", [["0", 1]]);
  const picker = bulk.querySelector(".event-staffing-dates select");
  if (picker.value !== "1" || !picker.querySelector('[value="0"]').disabled || !picker.querySelector('[value="3"]').disabled)
    throw Error("Vacancy picker offered an occupied slot");
  picker.value = "2";
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  await until(() => bulk.textContent.includes("Service 0") && bulk.querySelector("button.button-primary")?.disabled);
  const volunteer = bulk.querySelector('option[value="lee"]').closest("select");
  for (const value of ["", "lee"]) {
    volunteer.value = value;
    volunteer.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  for (const index of [1, 2, 0, 0]) {
    bulk.querySelectorAll(".event-staffing-dates [data-staffing-date]")[index].click();
    await delay(10);
  }
  bulk.querySelector("form").requestSubmit();
  const exceptions = await until(() => [...bulk.querySelectorAll("label")].find(l => l.textContent.includes("Show only exceptions")));
  const projection = bulk.querySelector(".staffing-projection");
  if (!projection || !projection.textContent.includes("2026-12") || !projection.textContent.includes("Events 2 · 0:00 h · Untimed 2 → Events 2 · 0:00 h · Untimed 2"))
    throw Error("Duplicate assignment or exceptions counted " + projection?.textContent);
  const readyFilter = [...bulk.querySelectorAll("label")].find(l => l.textContent.includes("Show only ready dates")).querySelector("input");
  readyFilter.click();
  await until(() => bulk.querySelectorAll("tbody tr").length === 1);
  if (!bulk.querySelector("tbody").textContent.includes("Service 2") || !bulk.querySelector("button.button-primary")?.disabled ||
      !bulk.textContent.includes("CSV (1)") || !bulk.textContent.includes("Print staffing preview (1)") || exceptions.querySelector("input").checked)
    throw Error("Ready filter lost scope or enabled partial apply");
  const clickBeforeReady = HTMLAnchorElement.prototype.click;
  let readyDownload;
  try {
    HTMLAnchorElement.prototype.click = function () { readyDownload = [this.download, new Promise(resolve => {
      const xhr = new XMLHttpRequest();
      xhr.open("GET", this.href);
      xhr.onloadend = () => resolve(xhr.responseText);
      xhr.send();
    })]; };
    shortcut("CSV (1)").click();
    const readyCsv = await readyDownload[1];
    if (readyDownload[0] !== "staffing-ready.csv" || !readyCsv.includes("Service 2") || /Service [01]/.test(readyCsv))
      throw Error("Ready export included unavailable dates");
  } finally {
    HTMLAnchorElement.prototype.click = clickBeforeReady;
  }
  exceptions.querySelector("input").click();
  await until(() => !readyFilter.checked);
  const reason = await until(() => bulk.querySelector('option[value="absence"]')?.parentElement);
  if (!reason.querySelector('[value="qualification"]').textContent.includes("(2)")) throw Error("Lost multi-cause dates");
  if (bulk.querySelector(".staffing-projection")) throw Error("Projection shown for exception subset");
  reason.value = "absence";
  reason.dispatchEvent(new Event("change", { bubbles: true }));
  const skip = await until(() => [...bulk.querySelectorAll("button")].find(b => b.textContent.includes("Exclude shown dates (1)")));
  if (bulk.querySelectorAll("tbody tr").length !== 1 || !bulk.querySelector("tbody").textContent.includes("Service 0") ||
    !bulk.textContent.includes("CSV (1)") || !bulk.querySelector("button.button-primary")?.disabled || !bulk.textContent.includes("Show all dates to apply")) throw Error("Incorrect filtered review");
  const originalOpen = window.open;
  const originalClick = HTMLAnchorElement.prototype.click;
  const originalUrl = URL.createObjectURL;
  const output = document.implementation.createHTMLDocument();
  let download, file, printed = false;
  try {
    window.open = () => ({ document: output, focus() {}, print() { printed = true; } });
    HTMLAnchorElement.prototype.click = function () { download = this.download; };
    URL.createObjectURL = blob => { file = blob; return originalUrl.call(URL, blob); };
    const buttons = [...bulk.querySelectorAll("button")];
    buttons.find(button => button.textContent.includes("CSV (1)")).click();
    buttons.find(button => button.textContent.includes("Print staffing preview (1)")).click();
  } finally {
    window.open = originalOpen;
    HTMLAnchorElement.prototype.click = originalClick;
    URL.createObjectURL = originalUrl;
  }
  const csv = await file.text();
  if (download !== "staffing-exceptions.csv" || !printed || csv.split("\r\n").length !== 2 ||
      output.querySelectorAll("tbody tr").length !== 1 || output.querySelector("p").textContent !== "1 / 3" ||
      [csv, output.body.textContent].some(text => !text.includes("Current assignment") || !text.includes("Proposed volunteer") || text.includes("Lee Example") || !text.includes("Service 0") || /Service [12]/.test(text)))
    throw Error("Export did not respect exception filter");
  skip.click();
  await until(() => !bulk.querySelector("tbody"));
  bulk.querySelector("form").requestSubmit();
  await until(() => bulk.querySelectorAll("tbody tr").length === 2);
  if (inputs.at(-2).slotChoices.length !== 1 || inputs.at(-2).slotChoices[0].positionIndex !== 2 ||
      inputs.at(-2).slotChoices[0].eventId !== "0" || inputs.at(-1).slotChoices.length) throw Error("Incorrect retained slot choices");
  if (previews.join("|") !== "0|0|0,1|0,1|0|0|0,1,2|1,2") throw Error("Excluded unrelated dates");
  (await until(() => bulk.querySelector("button.button-primary:enabled"))).click();
  await until(() => kept && !bulk.querySelector("tbody"));
  if (appliedInput.expectedRevision !== "1" || appliedInput.eventIds.join() !== "1,2" ||
      checkedDates().join() !== "1,2" || !scope.checked || volunteer.value !== "")
    throw Error("Applying changed rotation or retained the previous volunteer");
  if (!bulk.querySelector('.staffing-receipt [data-saved="true"]') || !bulk.querySelector('.staffing-receipt [data-saved="false"]'))
    throw Error("Missing saved or skipped date");
  const resultCsv = async () => {
    try {
      HTMLAnchorElement.prototype.click = function () { download = this.download; };
      URL.createObjectURL = blob => { file = blob; return originalUrl.call(URL, blob); };
      bulk.querySelector(".staffing-receipt button").click();
      if (download !== "staffing-results.csv") throw Error("Missing staffing results download");
      return await file.text();
    } finally {
      HTMLAnchorElement.prototype.click = originalClick;
      URL.createObjectURL = originalUrl;
    }
  };
  const results = await resultCsv();
  if (!bulk.querySelector(".staffing-receipt").textContent.includes("Required qualifications are missing") ||
      !results.includes("Required qualifications are missing") || !results.includes("Service 2") ||
      /Service 0|Lee Example|Former volunteer/.test(results)) throw Error("Wrong results " + results);
  refreshPlanner(dates.map(row => row.id==="1" ? {...row, positions:row.positions.map(slot=>({...slot,canEditAssignment:false}))} : row));
  if (bulk.querySelector('.staffing-receipt [data-saved="false"]') || bulk.querySelector(".staffing-retry-skipped") || !bulk.querySelector(".staffing-revisit"))
    throw Error("Retry ignored current roster access");
  const printedResults = document.implementation.createHTMLDocument();
  printed = false;
  try {
    window.open = () => ({ document: printedResults, focus() {}, print() { printed = true; } });
    bulk.querySelector(".staffing-receipt button:last-of-type").click();
  } finally { window.open = originalOpen; }
  if (!printed || !printedResults.body.textContent.includes("Service 2") ||
      /Service 1|Lee Example|Former volunteer/.test(printedResults.body.textContent))
    throw Error("Printed results failed access check");
  if ((await resultCsv()).includes("Service 1")) throw Error("Export included restricted date");
  refreshPlanner(dates.map(row => row.id==="2" ? {...row,eventDate:"2027-05-01"} : row));
  if (bulk.querySelector('.staffing-receipt [data-saved="true"]') || (await resultCsv()).includes("Service 2"))
    throw Error("Reported a saved assignment against a different date");
  refreshPlanner(dates.map(row => ({...row,rosterRevision:"2"})));
  const skippedButton = await until(()=>bulk.querySelector(".staffing-retry-skipped"));
  if (!skippedButton.textContent.includes("(1)")) throw Error("Skipped assignment scope");
  skippedButton.click();
  await until(()=>checkedDates().join()==="1");
  if (volunteer.value || bulk.querySelector("tbody") || previews.length!==8 || bulk.querySelector(".staffing-retry-skipped"))
    throw Error("Skipped-date review reused an assignment");
  const revisit = await until(()=>bulk.querySelector(".staffing-revisit"));
  if (!revisit.textContent.includes("(1)")) throw Error("Unexpected number of excluded exceptions");
  revisit.click();
  await until(()=>checkedDates().join()==="0");
  if (bulk.querySelector(".staffing-revisit") || volunteer.value || bulk.querySelector("tbody") ||
      bulk.querySelector('option[value="skip"]').closest("select").value !== "skip" ||
      bulk.querySelector('option[value="requested"]').closest("select").value !== "requested" ||
      bulk.querySelector(".event-staffing-dates select").value || previews.length!==8)
    throw Error("Revisiting exceptions carried over an assignment or submitted a preview");
  volunteer.value = "zoe";
  volunteer.dispatchEvent(new Event("change",{bubbles:true}));
  await delay(10);
  bulk.querySelector("form").requestSubmit();
  await until(()=>previews.length===9 && bulk.querySelector("tbody") && !volunteer.matches(":disabled"));
  const replacement = inputs.at(-1);
  if (replacement.contactId!=="zoe" || replacement.eventIds.join()!=="0" || replacement.slotChoices.length ||
      replacement.confirm || replacement.occupied!=="skip" || appliedInput.contactId!=="lee")
    throw Error("Wrong replacement preview " + JSON.stringify(replacement));
  bulk.querySelector(".event-staffing-dates [data-staffing-date]").click();
  await delay(10);
  const role = bulk.querySelector('option[value="audio"]').closest("select");
  for (const value of ["", "audio"]) {
    role.value = value;
    role.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  bulk.querySelector(".event-staffing-dates [data-staffing-date]").click();
  const resetPicker = await until(() => bulk.querySelector(".event-staffing-dates select"));
  if (resetPicker.value !== "" || volunteer.value !== "" || bulk.querySelector("tbody")) throw Error("Role change retained a stale choice");
  const expiryDates = dates.slice(0, 2).map(event => ({ ...event, positions: [audio, declined] }));
  expiryDates.push({ ...expiryDates[0], id: "long", title: "Long service", endTime: "11:00" },
    { ...expiryDates[0], id: "middle", title: "Second service", startTime: "10:00", endTime: "11:00" },
    { ...expiryDates[0], id: "after", title: "Overnight service", eventDate: "2026-11-29", startTime: "23:30", endTime: "00:15" });
  root.render(<MultiEventStaffing key="expiry" onOpenSlot={(event, index) => { openedConflict = [event.id, index]; }} coverageRoleId="audio" fixedSlots={{ 0: 1, 1: 1, long: 1, middle: 1, after: 1 }}
    qualifications={[{ id: "dated", active: true, name: "Sound", contactIds: ["lee"], expirations: { lee: dates[0].eventDate } }]}
    schedule={[...expiryDates, {...otherDuty, id:"existing", eventDate:"2026-12-03", startTime:"09:00", endTime:"10:00"}]} markedEvents={expiryDates} eventIds={expiryDates.map(event => event.id)} roles={[{ id: "audio", name: "Audio" }]}
    groups={[]} contacts={[{ id: "lee", firstName: "Lee", lastName: "Example" }]} departmentId="site" csrfToken="test" t={key => key} />);
  const expiry = await until(() => !bulk.isConnected && document.querySelector(".event-multi-staffing"));
  expiry.querySelector("summary").click();
  await until(() => expiry.querySelector(".selected-staffing-slot"));
  const selectedSlots = expiry.querySelectorAll(".selected-staffing-slot");
  const target = [...selectedSlots].find(button => button.getAttribute("aria-label").includes("Service 0"));
  if (selectedSlots.length !== 5 || !target?.textContent.includes("Audio · #2") || !target.textContent.includes("Declined"))
    throw Error("Incorrect fixed position " + target?.textContent);
  const previewCount = previews.length;
  target.click();
  if (openedConflict?.join() !== "0,1" || previews.length !== previewCount)
    throw Error("Incorrect fixed position link");
  (await until(() => expiry.querySelector(".rotation-comparison summary"))).click();
  const fixed = await until(() => expiry.querySelector(".rotation-matches"));
  if (!fixed.textContent.includes("Service 0") || fixed.textContent.includes("Service 1") ||
      !fixed.textContent.includes("Audio #2") || fixed.textContent.includes("Audio #1"))
    throw Error("Did not enforce fixed slot and qualification expiration " + fixed.textContent);
  fixed.querySelector("summary").click();
  const option = title => [...fixed.querySelectorAll("label")].find(label => label.textContent.includes(title)).querySelector("input");
  const short = option("Service 0"), long = option("Long service");
  if (!short.checked || !long.disabled || !fixed.textContent.includes("(3/4)")) throw Error("Suggested overlapping services");
  const middle = option("Second service"), later = option("Overnight service");
  const workloadChange = () => fixed.querySelector(".rotation-workload")?.textContent;
  if (!workloadChange()?.includes("Events 1 · 1:00 h · Untimed 0 → Events 4 · 2:45 h · Untimed 1"))
    throw Error("Incorrect existing workload " + workloadChange());
  const selectedTime = () => fixed.querySelector(".rotation-duration")?.textContent ?? "";
  if (!selectedTime().includes("1:45 h") || !selectedTime().includes("Duration unknown (1)"))
    throw Error("Missing overnight or unknown time " + selectedTime());
  const weeks = () => [...fixed.querySelectorAll(".rotation-weeks li")].map(row => row.textContent);
  if (weeks().length !== 2 || !weeks()[0].includes("0:30 h") || !weeks()[1].includes("1:15 h") ||
      !weeks()[1].includes("Duration unknown (1)")) throw Error("Incorrect split across Sunday " + weeks());
  const replaceShort = fixed.querySelector(".rotation-replace");
  if (!replaceShort?.textContent.includes("Service 0") || !replaceShort.textContent.includes("Second service") || replaceShort.textContent.includes("Overnight service") || !replaceShort.textContent.includes("Audio #2") ||
      !replaceShort.getAttribute("aria-label").includes("Long service")) throw Error("Missing overlap details");
  replaceShort.click();
  await until(() => long.checked && short.disabled);
  if (!selectedTime().includes("2:45 h") || selectedTime().includes("unknown") || !weeks()[1]?.includes("2:15 h")) throw Error("Stale selected hours");
  if (!workloadChange()?.includes("Events 1 · 1:00 h · Untimed 0 → Events 3 · 3:45 h · Untimed 0"))
    throw Error("Incorrect revised workload " + workloadChange());
  if (middle.checked || !later.checked || previews.length !== previewCount) throw Error("Switch affected unrelated dates or started a preview");
  fixed.querySelector(".button-quiet").click();
  await until(() => short.checked && long.disabled);
  short.click();
  await until(() => !short.checked);
  middle.click();
  await until(() => !long.disabled);
  long.click();
  await until(() => short.disabled && long.checked);
  fixed.querySelector(".button-quiet").click();
  await until(() => short.checked && long.disabled);
  const firstDate = target.previousElementSibling.querySelector("[data-staffing-date]");
  firstDate.click();
  await until(() => !target.isConnected);
  if (expiry.querySelectorAll(".selected-staffing-slot").length !== 4 || previews.length !== previewCount)
    throw Error("Excluded date retained a position or started a preview");
  const existingDuty = (contactId, day, endTime) => ({
    ...dates[0], id:contactId + day, eventDate:"2026-12-" + day, startTime:"09:00", endTime,
    positions:[{...filled, contactId}]
  });
  const existingServices = [existingDuty("Alex","10","12:00"), existingDuty("Bea","10","11:00"),
    existingDuty("Bea","17","11:00"), existingDuty("Cam","10",undefined),
    {...existingDuty("Cam","11","10:00"), title:"Private duty", positions:[
      {...filled, contactId:"Cam", assigneeName:"Name hidden in ChurchTools"}]},
    {...existingDuty("Cam","12","10:00"), title:"Timed service"}];
  root.render(<MultiEventStaffing key="time-ranking" coverageRoleId="audio" onOpenSlot={() => {}}
    schedule={[...expiryDates,...existingServices]} markedEvents={expiryDates} eventIds={expiryDates.map(event => event.id)}
    roles={[{id:"audio",name:"Audio"}]} groups={[]} contacts={["Alex","Bea","Cam"].map(id=>({id,firstName:id}))}
    departmentId="site" csrfToken="test" t={key=>key} />);
  const ranking = await until(() => !expiry.isConnected && document.querySelector(".event-multi-staffing"));
  ranking.querySelector("summary").click();
  (await until(() => ranking.querySelector(".rotation-comparison summary"))).click();
  const sort = await until(() => ranking.querySelector(".rotation-sort"));
  const order = () => [...ranking.querySelectorAll(".rotation-comparison li > button[aria-pressed]")].map(b=>b.textContent.trim()).join();
  sort.value = "hours";
  sort.dispatchEvent(new Event("change",{bubbles:true}));
  await until(() => order() === "Alex,Bea,Cam");
  if (![...ranking.querySelectorAll(".rotation-hours")].at(-1).textContent.includes("Untimed events (1)"))
    throw Error("Incomplete workload treated as zero");
  sort.value = "peak";
  sort.dispatchEvent(new Event("change",{bubbles:true}));
  await until(() => order() === "Bea,Alex,Cam");
  if (!ranking.querySelector(".rotation-hours").textContent.includes("2:00 h")) throw Error("Wrong weekly peak");
  const breakdown = ranking.querySelector(".rotation-existing");
  breakdown.querySelector("summary").click();
  const scopePicker = await until(() => breakdown.querySelector("select"));
  scopePicker.value = "peak";
  scopePicker.dispatchEvent(new Event("change",{bubbles:true}));
  await until(() => breakdown.querySelector("small") && breakdown.querySelectorAll("button").length === 2);
  if (!breakdown.textContent.includes("Busiest weeks (2)")) throw Error("Missing tied weeks");
  const incomplete = [...ranking.querySelectorAll(".rotation-existing")].at(-1);
  incomplete.querySelector("summary").click();
  const incompleteFilter = await until(() => incomplete.querySelector("select"));
  if (incomplete.textContent.includes("Private duty") || !incomplete.textContent.includes("Timed service"))
    throw Error("Incorrect visible roles");
  incompleteFilter.value = "untimed";
  incompleteFilter.dispatchEvent(new Event("change",{bubbles:true}));
  await until(() => incomplete.querySelectorAll("button").length === 1);
  if (incomplete.textContent.includes("Timed service")) throw Error("Timed duty in unknown durations");
  let profile;
  const duplicates = ["abcdef111","abcdef222"].map(id=>({id,firstName:"Chris",lastName:"Lee",email:"private@example.org"}));
  root.render(<MultiEventStaffing key="duplicates" coverageRoleId="audio" onOpenSlot={() => {}} openProfile={id => { profile = id; }}
    schedule={expiryDates} markedEvents={expiryDates} eventIds={expiryDates.map(event => event.id)}
    roles={[{id:"audio",name:"Audio"}]} groups={[]} contacts={duplicates}
    departmentId="site" csrfToken="test" t={key=>key} />);
  const duplicatePanel = await until(() => !ranking.isConnected && document.querySelector(".event-multi-staffing"));
  duplicatePanel.querySelector("summary").click();
  const secondPerson = await until(() => duplicatePanel.querySelector('option[value="abcdef222"]'));
  if (secondPerson.textContent !== "Chris Lee · #abcdef2" ||
      duplicatePanel.querySelector('option[value="abcdef111"]').textContent !== "Chris Lee · #abcdef1")
    throw Error("Ambiguous names in dropdown");
  duplicatePanel.querySelector(".rotation-comparison summary").click();
  const chooseSecond = await until(() => [...duplicatePanel.querySelectorAll(".rotation-comparison button[aria-pressed]")]
    .find(item => item.textContent === secondPerson.textContent));
  chooseSecond.click();
  (await until(() => duplicatePanel.querySelector(".rotation-profile"))).click();
  if (profile !== "abcdef222" || secondPerson.closest("select").value !== profile || duplicatePanel.textContent.includes("private@example.org"))
    throw Error("Incorrect duplicate profile or exposed email");
  const searchVolunteer = duplicatePanel.querySelector('input[type="search"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(searchVolunteer, "#abcdef2");
  searchVolunteer.dispatchEvent(new Event("input", {bubbles:true}));
  await until(() => !duplicatePanel.querySelector('option[value="abcdef111"]'));
  if (!secondPerson.selected || secondPerson.textContent !== "Chris Lee · #abcdef2") throw Error("Reference changed after search");
  const beforePreview = window.fetch;
  let previewPerson;
  window.fetch = async (url, options) => {
    if (!url.endsWith("/staffing-bulk/preview")) return beforePreview(url, options);
    previewPerson = JSON.parse(options.body).contactId;
    return Response.json({revision:"1", readyCount:1, rows:[{
      ...expiryDates[0], eventId:"0", positionIndex:1, status:"ready",
      positions:[{positionIndex:1, name:"Audio", occupied:true, response:"declined", contactName:"Former volunteer"}]
    }]});
  };
  duplicatePanel.querySelector("form").requestSubmit();
  const replacements = await until(() => duplicatePanel.querySelector(".staffing-replacements"));
  window.fetch = beforePreview;
  if (previewPerson !== "abcdef222" || !replacements.textContent.includes("Chris Lee · #abcdef2"))
    throw Error("Replacement preview lost contact reference");
  const labels = duplicateVolunteerLabels([...duplicates, {...duplicates[1], id:"abcdef233", archivedAt:"2026-01-01"}]);
  const eligible = duplicates.slice(1);
  let chosen;
  const positions = [{index:1,name:"Audio"}];
  window.fetch = async () => Response.json({positions,total:2,
    candidates:duplicates.map(person => ({contactId:person.id,score:10,reasons:[]}))});
  flushSync(() => root.render(<div className="single-volunteer-test">
    <select><ServiceVolunteerOptions contacts={eligible} labels={labels} roles={[]} groups={[]} positions={positions} t={s=>s} /></select>
    <EventStaffingSuggestions contacts={eligible} labels={labels} eventId="0" departmentId="site"
      positions={positions} t={s=>s} onChoose={id=>{chosen=id;}} selectedId="" disabled={false} />
  </div>));
  const single = document.querySelector(".single-volunteer-test");
  single.querySelector("button").click();
  const suggestion = await until(() => single.querySelector("li button"));
  window.fetch = beforePreview;
  suggestion.click();
  if (chosen !== "abcdef222" || single.querySelectorAll("li").length !== 1 ||
      single.querySelector("option").textContent !== "Chris Lee · #abcdef2" ||
      single.querySelector("strong").textContent !== "Chris Lee · #abcdef2")
    throw Error("Filtered suggestions changed visible identity");
  const series = Array.from({ length: 42 }, (_, i) => ({ ...dates[0], id: "series-" + i,
    eventDate: new Date(Date.UTC(2028, 0, i + 1)).toISOString().slice(0, 10) })).reverse();
  let changedTarget;
  const renderSeries = items => root.render(<MultiEventStaffing key="batches" onOpenSlot={(event, index) => { changedTarget = [event, index]; }} qualifications={[]} schedule={items} markedEvents={items}
    eventIds={series.map(item => item.id)} roles={[{ id: "audio", name: "Audio" }]}
    groups={[]} contacts={[{ id: "lee", firstName: "Lee", lastName: "Example" }]} departmentId="site" csrfToken="test" t={key => key} />);
  renderSeries(series);
  const planner = await until(() => !single.isConnected && document.querySelector(".event-multi-staffing"));
  planner.querySelector("summary").click();
  (await until(() => planner.querySelector(".event-staffing-dates summary"))).click();
  const batchRequests = [];
  let releasePreview;
  window.fetch = async (url, options) => {
    const input = JSON.parse(options.body);
    batchRequests.push({ url, ...input });
    if (batchRequests.length === 4) await new Promise(resolve => { releasePreview = resolve; });
    return Response.json({ revision: "batch", readyCount: input.eventIds.length, rows: input.eventIds.map(eventId => ({
      ...series.find(item => item.id === eventId), eventId, positionIndex: 2, status: "ready",
      pendingSwaps: eventId === input.eventIds[0] && input.eventIds.length > 1 ? 1 : 0,
      positions: [{ positionIndex: 2, name: "Audio", occupied: false }],
    })) });
  };
  for (const value of ["audio", "lee"]) {
    const select = await until(() => planner.querySelector('option[value="' + value + '"]')?.closest("select"));
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await delay(10);
  }
  const previewBatch = async expected => {
    if (planner.querySelector("tbody")) throw Error("Old preview still visible");
    planner.querySelector("form").requestSubmit();
    await until(() => planner.querySelectorAll("tbody tr").length === expected.length);
    const request = batchRequests.at(-1);
    if (!request.url.endsWith("/staffing-bulk/preview") || request.contactId !== "lee" ||
        request.eventIds.length !== expected.length || expected.some(id => !request.eventIds.includes(id)))
      throw Error("Batch preview included unexpected dates");
  };
  const boxes = () => [...planner.querySelectorAll("[data-staffing-date]")];
  boxes()[1].click();
  await until(() => !boxes()[1].checked);
  const parts = () => planner.querySelectorAll(".staffing-date-batches button");
  parts()[0].click();
  await until(() => boxes().filter(item => item.checked).length === 40);
  if (boxes()[1].checked || boxes()[41].checked || !boxes()[40].checked) throw Error("Incorrect first batch");
  await previewBatch(series.slice(1).filter(item => item.id !== "series-1").map(item => item.id));
  const batchReady = [...planner.querySelectorAll("label")].find(label => label.textContent.includes("Show only ready dates"));
  if (!batchReady?.textContent.includes("(39/40)")) throw Error("Pending swap counted as ready");
  batchReady.querySelector("input").click();
  await until(() => planner.querySelectorAll("tbody tr").length === 39);
  if (planner.querySelector("tbody [role=status]") || !planner.querySelector("button.button-primary").disabled)
    throw Error("Pending swap visible or partial batch enabled");
  parts()[1].click();
  await until(() => boxes().filter(item => item.checked).length === 1);
  if (!boxes()[41].checked) throw Error("Lost final date");
  const omitted = planner.querySelector(".staffing-excluded-dates");
  if (!omitted || omitted.open || !omitted.querySelector("summary").textContent.includes("(41)"))
    throw Error("Long exclusion list obscures batch review");
  omitted.querySelector("summary").click();
  if (omitted.querySelectorAll("li button").length !== 41) throw Error("Missing individual restore controls");
  await previewBatch(["series-41"]);
  renderSeries(series.map(item => item.id === "series-1" ? { ...item, rosterRevision: "excluded" } : item));
  await delay(30);
  if (!planner.querySelector("tbody")) throw Error("Excluded date invalidated preview");
  const moved = { ...series[0], room: "Studio B" };
  renderSeries(series.map(item => item.id === "series-41" ? moved : item));
  await until(() => planner.querySelector(".staffing-roster-changed"));
  if (planner.querySelector("tbody") || planner.querySelector("button.button-primary")) throw Error("Stale assignment still actionable");
  const changedPanel = planner.querySelector(".staffing-roster-changed");
  if (changedPanel.querySelectorAll("li").length !== 1 || !changedPanel.textContent.includes("Studio B"))
    throw Error("Changed room not shown");
  const currentSlot = [...changedPanel.querySelectorAll("button")].find(button => button.textContent.includes("Audio #3"));
  currentSlot.click();
  if (changedTarget?.[0] !== moved || changedTarget[1] !== 2) throw Error("Wrong refreshed duty");
  await previewBatch(["series-41"]);
  if (planner.querySelector(".staffing-roster-changed")) throw Error("New preview still stale");
  planner.querySelector("form").requestSubmit();
  await until(() => releasePreview);
  renderSeries(series.map(item => item.id === "series-41" ? { ...moved, rosterRevision: "changed", positions: [{ name: "Video", staffingRoleId: "video" }, audio] } : item));
  await until(() => planner.querySelector(".staffing-roster-changed"));
  const refreshedLinks = planner.querySelectorAll(".staffing-roster-changed button");
  if (refreshedLinks.length !== 1 || !refreshedLinks[0].textContent.includes("Audio #2"))
    throw Error("Roster refresh exposed an unrelated role");
  releasePreview();
  await until(() => !planner.querySelector('button[type="submit"]').disabled);
  if (planner.querySelector("tbody") || !planner.querySelector(".staffing-roster-changed"))
    throw Error("Late response revived outdated preview");
  parts()[2].click();
  await until(() => boxes().filter(item => item.checked).length === 41);
  if (boxes()[1].checked || planner.querySelector("tbody") || batchRequests.length !== 4 ||
      !planner.querySelector('button[type="submit"]').disabled) throw Error("Invalid restored batch selection");
  document.body.textContent = "PASS marked availability";
}
check().catch(error => { document.body.textContent = String(error).slice(0, 360); });
