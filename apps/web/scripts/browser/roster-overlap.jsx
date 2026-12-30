import "./text-download.mjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { RunSheetRoleReview } from "../../src/RunSheetRoleReview";
import { StaffingRosterMatrix, buildStaffingMatrix } from "../../src/StaffingRosterMatrix";

const role = { contactId: "person", name: "Audio", category: "Tech" };
const early = { id: "a", rosterRevision: "1", title: "Early", eventDate: "2026-11-29", startTime: "09:00", endTime: "10:30",
  positions: [role, { ...role, name: "Declined", responseStatus: "declined" }] };
const late = { ...early, id: "b", title: "Late", startTime: "10:00", endTime: "11:00",
  positions: [{ name: "Open" }, { ...role, name: "Video" }, { ...role, name: "Band", sourceResponseStatus: "declined" }] };
const schedule = [early, late, { ...late, id: "c", cancelledAt: "2026-10-01" }, { ...late, id: "d", startTime: "10:30" }];
const matrix = buildStaffingMatrix([early], [{ id: "person", firstName: "Lee", lastName: "Example" }],
  () => true, d => d, event => event.startTime);
let opened, reviewed, calls = 0;
let noteReads = 0;
window.fetch = async (path, options) => {
  if (path === "/api/events/b/agenda-group-notes" && options.headers["x-department-id"] === "dept") {
    if (++noteReads > 1) return Response.json({}, { status: 403 });
    return Response.json({ columns: [{ key: "tech", label: "Tech" }, { key: "stage", label: "Stage" }],
      notes: [{ itemId: "camera-cue", category: "Tech", note: "Local camera note" },
        { itemId: "other", category: "Tech", note: "Wrong cue" },
        { itemId: "camera-cue", category: "Stage", note: "Wrong team" }],
      importedNotes: [{ itemId: "camera-cue", category: "TECH", note: "Imported camera note" },
        { itemId: "camera-cue", category: "Other", note: "Unrelated source" }] });
  }
  calls++;
  if (path !== "/api/events/a/volunteer-conflicts" || options.headers["x-department-id"] !== "dept") throw Error("Wrong absence scope");
  const conflict = { positionIndex: 0, name: "Audio", contactId: "person", absent: true };
  const base = { conflicts: [], incomplete: false, rosterRevision: "1" };
  if (calls === 2) return Response.json({ ...base, conflicts: [{ ...conflict, contactId: "changed" }] });
  if (calls === 3) return Response.json({}, { status: 403 });
  if (calls === 4) return Response.json({ ...base, incomplete: true });
  if (calls === 5) return Response.json({ ...base, rosterRevision: "2", conflicts: [conflict] });
  if (calls === 6) return Response.json({ ...base, unverified: true });
  if (calls === 7) return Response.json({ ...base, conflicts: [{ ...conflict, absent: false, overlap: true }] });
  return Response.json({ ...base, conflicts: [conflict, conflict, { ...conflict, positionIndex: 1, name: "Declined" }] });
};
let openedCue;
const root = createRoot(document.getElementById("root"));
function render(matrix, schedule, onPendingDraft, renderPlanner, activeRoleIds) {
  root.render(<StaffingRosterMatrix activeRoleIds={activeRoleIds} onOpenCue={(event, cue, focus) => { openedCue = [event.id, cue, focus]; }} renderPlanner={renderPlanner} onPendingDraft={onPendingDraft} departmentId="dept" onReviewAbsences={origin => { reviewed = origin; }} matrix={matrix} schedule={schedule}
  markedEvents={new Set()} today="2026-11-20" onOpenSlot={(event, index) => { opened = [event.id, index]; }} />);
 }
render(matrix, schedule);
const pause = () => new Promise(resolve => setTimeout(resolve, 80));
async function check() {
  await pause();
  const panel = document.querySelector(".roster-absences");
  const checkAbsences = async () => { panel.querySelector("button").click(); await pause(); };
  if (calls || !panel) throw Error("Unexpected automatic check");
  await checkAbsences();
  const roles = panel.querySelectorAll("small button");
  if (roles.length !== 1 || !roles[0].textContent.includes("Audio") || panel.textContent.includes("Private reason")) throw Error("Wrong absence result");
  roles[0].click();
  if (opened.join() !== "a,0") throw Error("Wrong absent role");
  panel.querySelector(".button-secondary").click();
  if (reviewed.id !== "a" || reviewed.eventDate !== early.eventDate || reviewed.positions) throw Error("Wrong absence navigation");
  for (const label of ["incomplete", "Could not check", "incomplete", "incomplete", "incomplete", "No absence conflicts"]) {
    await checkAbsences();
    if (!panel.textContent.includes(label) || panel.querySelector("small button")) throw Error("Incorrect absence status " + panel.textContent);
  }
  const toggle = document.querySelector(".staffing-roster-tools input[type=checkbox]");
  const links = () => document.querySelectorAll(".staffing-roster-table .user-access-feedback button");
  if (!toggle || links().length) throw Error("Unexpected initial conflict state");
  toggle.click();
  await pause();
  if (links().length !== 1 || !links()[0].textContent.includes("Video")) throw Error("Wrong conflicts " + links().length);
  links()[0].click();
  if (opened?.join() !== "b,1") throw Error("Opened wrong duty");
  const review = document.querySelector(".roster-overlap-review");
  review.querySelector("summary").click();
  const duties = review.querySelectorAll("li button");
  if (duties.length !== 2 || !review.textContent.includes("Lee Example")) throw Error("Missing pair");
  duties[0].click();
  if (opened.join() !== "a,0") throw Error("Wrong first duty");
  duties[1].click();
  if (opened.join() !== "b,1") throw Error("Wrong second duty");
  const both = [early, { ...late, title: "=Late", endTime: "01:00" }];
  render(buildStaffingMatrix(both, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), both);
  await pause();
  if (links().length !== 2 || review.querySelectorAll("li").length !== 1) throw Error("Duplicate pair");
  let csv, filename;
  URL.createObjectURL = blob => { csv = blob; return "blob:fixture"; };
  HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  review.querySelector("button").click();
  const text = await csv.text();
  if (filename !== "overlapping-duties.csv" || text.split("\r\n").length !== 2 ||
      !text.includes("10:00–01:00 (+1)") || !text.includes("'=Late") || !text.includes("Video") || !text.includes("Audio") || text.includes("Band")) {
    throw Error("Incorrect overlap export " + text);
  }
  toggle.click();
  await pause();
  if (links().length || document.querySelector(".roster-overlap-review")) throw Error("Conflict remained after toggle");
  toggle.click();
  await pause();
  const confirmedOnly = [...document.querySelectorAll(".staffing-roster-tools label")]
    .find(el => el.textContent.includes("Both duties confirmed")).querySelector("input");
  confirmedOnly.click();
  await pause();
  if (links().length || document.querySelector(".roster-overlap-review")) throw Error("Requested pair included");
  const acceptedPair = [
    { ...early, room: "Studio", positions: [{ ...role, responseStatus: "accepted" }] },
    { ...late, room: "Chapel", positions: [{ ...role, name: "Video", sourceResponseStatus: "accepted" }, role] },
  ];
  render(buildStaffingMatrix(acceptedPair, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), acceptedPair);
  await pause();
  const confirmedReview = document.querySelector(".roster-overlap-review");
  if (links().length !== 2 || !confirmedReview?.textContent.includes("30 min") ||
      !confirmedReview.textContent.includes("Chapel") || confirmedReview.textContent.includes("Requested"))
    throw Error("Confirmed local and imported overlap");
  confirmedReview.querySelector("button").click();
  const confirmedText = await csv.text();
  if (!["Studio", "Chapel", "Confirmed", "30"].every(value => confirmedText.includes(value)) ||
      confirmedText.split("\r\n").length !== 2) throw Error("Confirmed pair export");
  toggle.click();
  await pause();
  const coverageEvents = [{ ...early, positions: [{ ...role, lastUnansweredReminderEmailSentAt: "2026-11-24T10:00:00Z" }, early.positions[1]] }, { ...both[1], positions: late.positions.map((position, index) =>
    index === 2 ? { ...position, sourceAssigneeName: "Name hidden in ChurchTools" } : position) }, schedule[2]];
  render(buildStaffingMatrix(coverageEvents, [{ id: "person", firstName: "Lee", lastName: "Example" }], () => true, d => d, event => event.startTime), coverageEvents);
  await pause();
  const compact = [...document.querySelectorAll("label")].find(label=>label.textContent.trim()==="Compact roster").querySelector("input");
  compact.click();
  await pause();
  const table = document.querySelector(".staffing-roster-table");
  const cell = table.querySelector('summary[aria-label^="=Late"][aria-label*="Tech"]');
  if (table.tBodies[0].rows.length!==2 || cell?.textContent!=="Declined 1 · Requested 1") throw Error("Incorrect compact status");
  cell.click();
  [...cell.parentElement.querySelectorAll("button")].find(button=>button.textContent==="Video").click();
  if (opened.join()!=="b,1") throw Error("Compact roster opened wrong duty");
  const matrixButton = label=>[...document.querySelectorAll(".staffing-roster-tools button")].find(button=>button.textContent===label);
  matrixButton("Export matrix").click();
  const compactCsv = await csv.text();
  if (filename!=="event-staffing-counts.csv" || !compactCsv.includes("'=Late") || !compactCsv.includes("Unfilled 1") ||
    /Lee Example|Name hidden|Cancelled/.test(compactCsv)) throw Error("Wrong compact CSV "+compactCsv);
  let compactHtml;
  window.open=()=>({document:{open(){},write(value){compactHtml=value;},close(){},getElementById(){return null;}}});
  matrixButton("Print matrix").click();
  if (!compactHtml.includes("Declined 1 · Requested 1") || /Lee Example|Name hidden|Cancelled/.test(compactHtml))
    throw Error("Wrong compact print output");
  const byRole = [...document.querySelectorAll("label")].find(label=>label.textContent.trim()==="One column per role").querySelector("input");
  byRole.click();
  await pause();
  const headings = [...table.tHead.rows[0].cells].map(cell=>cell.textContent);
  const columns = document.querySelector(".roster-role-columns");
  columns.open = true;
  const [allRoles, clearRoles] = columns.querySelectorAll("button");
  clearRoles.click();
  await pause();
  if (!matrixButton("Print matrix").disabled || !matrixButton("Export matrix").disabled)
    throw Error("Empty role selection allowed an export");
  const chooseColumn = name => [...columns.querySelectorAll("label")].find(label=>label.textContent.trim()===name).querySelector("input").click();
  chooseColumn("Tech · Audio");
  await pause();
  chooseColumn("Tech · Video");
  await pause();
  matrixButton("Export matrix").click();
  const chosenCsv = await csv.text();
  matrixButton("Print matrix").click();
  for (const output of [chosenCsv, compactHtml, table.tHead.textContent]) {
    if (!output.includes("Tech · Audio") || !output.includes("Tech · Video") || output.includes("Tech · Band"))
      throw Error("Role column selection ignored");
  }
  allRoles.click();
  await pause();
  const roleStatus = document.querySelector(".roster-role-status");
  const setStatus = async value => {
    roleStatus.value = value;
    roleStatus.dispatchEvent(new Event("change", { bubbles:true }));
    await pause();
  };
  await setStatus("Cover");
  if (table.tBodies[0].rows.length !== 2) throw Error("Expected both declined and unfilled dates");
  matrixButton("Export matrix").click();
  const coverCsv = await csv.text();
  const coverPanel = [...document.querySelectorAll("label")].find(label=>label.textContent.trim()==="Coverage by event").closest("details");
  const coverRoles = [...coverPanel.querySelectorAll("tbody tr")].map(row=>row.cells[1].textContent).sort();
  if (coverRoles.join()!=="Band,Declined,Open") throw Error("Coverage included other duties " + coverRoles);
  if (!coverCsv.includes("Needs cover (unfilled or declined)") || !coverCsv.includes("Early") || !coverCsv.includes("=Late"))
    throw Error("Wrong cover export " + coverCsv);
  await setStatus("Unfilled");
  if (table.tBodies[0].rows.length !== 1 || !table.textContent.includes("=Late")) throw Error("Vacancy scope");
  clearRoles.click();
  await pause();
  chooseColumn("Tech · Video");
  await pause();
  if (table.tBodies[0].rows.length || !matrixButton("Export matrix").disabled) throw Error("Absent slot treated as unfilled");
  const coverageControl = () => [...document.querySelectorAll("label")].find(label=>label.textContent.trim()==="Coverage by event");
  if (coverageControl()) throw Error("Unrelated coverage on empty roster");
  await setStatus("Cover");
  if (table.tBodies[0].rows.length || coverageControl()) throw Error("Requested or missing role needs cover");
  await setStatus("Missing");
  if (coverageControl()) throw Error("Missing slot offered unrelated assignments");
  matrixButton("Export matrix").click();
  const missingCsv = await csv.text();
  matrixButton("Print matrix").click();
  if (table.tBodies[0].rows.length !== 1 || [missingCsv,compactHtml].some(report =>
      !report.includes("Missing role slot") || !report.includes("No slot") || !report.includes("Early") || report.includes("=Late")))
    throw Error("Missing video role report");
  const filtered = [{...early, positions:[...early.positions, {...role,name:"Video",hiddenByFilter:true}]},coverageEvents[1]];
  render(buildStaffingMatrix(filtered, [], slot=>!slot.hiddenByFilter, d=>d, e=>e.startTime),filtered);
  await pause();
  if (table.tBodies[0].rows.length || !matrixButton("Print matrix").disabled) throw Error("Filtered video treated as missing");
  await setStatus("");
  matrixButton("Export matrix").click();
  const filteredCsv = await csv.text();
  matrixButton("Print matrix").click();
  for (const output of [table.textContent, filteredCsv, compactHtml])
    if (!output.includes("Filtered out") || output.includes("No slot")) throw Error("Hidden position misclassified");
  render(buildStaffingMatrix(coverageEvents, [{id:"person",firstName:"Lee",lastName:"Example"}],()=>true,d=>d,e=>e.startTime),coverageEvents);
  await pause();
  await setStatus("Requested");
  if (table.tBodies[0].rows.length !== 1 || !table.textContent.includes("=Late")) throw Error("Video request scope");
  const videoCoverage = coverageControl().closest("details");
  videoCoverage.open = true;
  const visibleDuties = videoCoverage.querySelectorAll("tbody tr");
  if (visibleDuties.length !== 1 || visibleDuties[0].cells[0].textContent!=="Tech" ||
      visibleDuties[0].cells[1].textContent!=="Video") throw Error("Coverage ignored selected role or category");
  [...videoCoverage.querySelectorAll("button")].find(b=>b.textContent==="Export coverage").click();
  const filteredCoverage = await csv.text();
  if (!filteredCoverage.includes("Video") || /Band|Audio|Open/.test(filteredCoverage)) throw Error("Coverage export escaped role scope");
  await setStatus("");
  allRoles.click();
  await pause();
  const videoColumn = headings.indexOf("Tech · Video");
  const band = headings.indexOf("Tech · Band");
  if (videoColumn<1 || band<1 || table.tBodies[0].rows[1].cells[videoColumn].querySelector("summary")?.textContent!=="Requested 1" ||
      table.tBodies[0].rows[1].cells[band].querySelector("summary")?.textContent!=="Declined 1") throw Error("Role columns "+headings);
  matrixButton("Export matrix").click();
  const roleCsv = await csv.text();
  matrixButton("Print matrix").click();
  for (const report of [roleCsv, compactHtml]) {
    if (!report.includes("Tech · Video") || !report.includes("Tech · Band") || /Lee Example|Name hidden|Cancelled/.test(report))
      throw Error("Wrong role report");
  }
  compact.click();
  await pause();
  opened = undefined;
  table.tBodies[0].rows[1].cells[videoColumn].querySelector("button").click();
  if (opened?.join()!=="b,1") throw Error("Detailed column opened wrong duty");
  matrixButton("Export matrix").click();
  const fullRoleCsv = await csv.text();
  if (!fullRoleCsv.includes("Tech · Video") || !fullRoleCsv.includes("Lee Example")) throw Error("Detailed role CSV");
  byRole.click();
  await pause();
  const totals = [...document.querySelectorAll("label")].find(label => label.textContent.trim() === "Coverage by event");
  const coveragePanel = totals.closest("details");
  coveragePanel.open = true;
  const pendingRole = coveragePanel.querySelector('summary[aria-label^="Requested"][aria-label$="Audio"]');
  pendingRole.click();
  const roleLink = pendingRole.parentElement.querySelector("button");
  if (!roleLink.textContent.includes("Lee Example") || !roleLink.textContent.includes("Early")) throw Error("Missing pending role details");
  roleLink.click();
  if (opened.join() !== "a,0") throw Error("Wrong role link");
  const grouped = [...coveragePanel.querySelectorAll("label")].find(label=>label.textContent.trim()==="Coverage by category").querySelector("input");
  grouped.click();
  await pause();
  const tech = [...coveragePanel.querySelectorAll("tbody tr")].find(row=>row.cells[0].textContent==="Tech");
  const values = [...tech.cells].map(cell=>(cell.querySelector("summary")??cell).textContent).join();
  if (values!=="Tech,4,4,0,2,2,0,0,2") throw Error("Wrong category coverage "+values);
  const requested = tech.cells[5].querySelectorAll("button");
  if (!requested[1].textContent.includes("Video")) throw Error("Missing role in category details");
  requested[1].click();
  if (opened.join()!=="b,1") throw Error("Category opened wrong slot");
  [...coveragePanel.querySelectorAll("button")].find(button=>button.textContent==="Export coverage").click();
  const categoryCsv=await csv.text();
  if (filename!=="category-coverage.csv" || !categoryCsv.includes("Distinct roles") || categoryCsv.includes("Lee Example") ||
      categoryCsv.split("\r\n").length!==3) throw Error("Wrong category export "+categoryCsv);
  totals.querySelector("input").click();
  await pause();
  const rows = [...coveragePanel.querySelectorAll("tbody tr")];
  const counts = rows.map(row => [...row.cells].slice(4).map(cell => (cell.querySelector("summary") ?? cell).textContent).join());
  if (counts.join("|") !== "2,0,1,1,0,0,1|3,1,1,1,0,0,2") throw Error("Incorrect coverage " + counts);
  const declined = rows[1].cells[6].textContent;
  if (!declined.includes("Name hidden in ChurchTools") || declined.includes("Lee Example")) throw Error("Hidden name leaked");
  const pending = rows[1].cells[7];
  pending.querySelector("summary").click();
  if (!pending.textContent.includes("Video · Lee Example")) throw Error("Missing pending name");
  pending.querySelector("button").click();
  if (opened.join() !== "b,1") throw Error("Wrong pending slot");
  rows[1].cells[10].querySelectorAll("button")[1].click();
  if (opened.join() !== "b,2") throw Error("Wrong coverage slot");
  [...coveragePanel.querySelectorAll("button")].find(button => button.textContent === "Export coverage").click();
  const totalsCsv = await csv.text();
  if (filename !== "event-coverage.csv" || totalsCsv.includes("Lee Example") || !totalsCsv.includes("'=Late") || totalsCsv.split("\r\n").length !== 3)
    throw Error("Incorrect coverage export " + totalsCsv);
  let reportHtml, printed = false;
  window.open = () => ({ document: { open() {}, write(html) { reportHtml = html; }, close() {} }, print() { printed = true; } });
  [...coveragePanel.querySelectorAll("button")].find(button => button.textContent === "Print coverage").click();
  const report = new DOMParser().parseFromString(reportHtml, "text/html");
  if (!printed || reportHtml.includes("Lee Example") || report.title !== "Coverage by event" || report.querySelectorAll("tbody tr").length !== 2 ||
    report.querySelectorAll("thead th").length !== 11) throw Error("Incorrect printed event coverage");
  const imported = { ...early, id: "imported", title: "Imported", importedFrom: "churchtools" };
  const requests = [...coverageEvents, imported];
  render(buildStaffingMatrix(requests, [], () => true, d => d, event => event.startTime), requests);
  await pause();
  coveragePanel.querySelector('input[type="checkbox"]').click();
  await pause();
  const requestFilter = coveragePanel.querySelector("select");
  for (const [value, titles] of [["Requested", "Early,=Late,Imported"], ["external", "Imported"], ["missing", "=Late"], ["sent", "Early"]]) {
    requestFilter.value = value;
    requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
    const matching = [...coveragePanel.querySelectorAll("tbody tr")];
    if (matching.map(row => row.cells[2].textContent).join() !== titles || matching.some(row => row.cells.length !== 9))
      throw Error("Reminder filter " + value + " " + coveragePanel.innerText);
    if (value === "sent" && !matching[0].cells[8].textContent.includes("2026")) throw Error("Missing reminder date");
  }
  [...coveragePanel.querySelectorAll("button")].find(button => button.textContent === "Export positions").click();
  const reminderCsv = await csv.text();
  if (!reminderCsv.includes("Last unanswered request reminder") || !reminderCsv.includes("Early") || reminderCsv.includes("Late"))
    throw Error("Wrong reminder export");
  let draft;
  render(buildStaffingMatrix(requests, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), requests, slots => { draft = slots; });
  await pause();
  const reviewDraft = () => [...coveragePanel.querySelectorAll("button")].find(button => button.textContent.includes("Review email"));
  if (!reviewDraft().disabled) throw Error("Draft without selection");
  coveragePanel.querySelector("tbody input").click();
  await pause();
  reviewDraft().click();
  if (draft.length !== 1 || draft[0].event.id !== "a" || draft[0].index !== 0) throw Error("Draft scope");
  requestFilter.value = "missing";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  if (!reviewDraft().disabled) throw Error("Selection retained after filter change");
  requestFilter.value = "Requested";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  const bulkButton = label => [...coveragePanel.querySelectorAll("button")].find(button => button.textContent.startsWith(label));
  bulkButton("Select all linked").click();
  await pause();
  if (!coveragePanel.innerText.includes("People · 1 · Events · 3") || !coveragePanel.innerText.includes("Lee Example"))
    throw Error("Wrong contact totals");
  reviewDraft().click();
  if (draft.map(item => item.event.id).join() !== "a,b,imported") throw Error("Unexpected bulk selection");
  bulkButton("Clear selection").click();
  await pause();
  if (!reviewDraft().disabled || coveragePanel.querySelector("tbody input:checked")) throw Error("Not cleared");
  const many = Array.from({ length: 11 }, (_, i) => ({ ...early, id: "many-" + i }));
  render(buildStaffingMatrix(many, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), many, slots => { draft = slots; });
  await pause();
  bulkButton("Select all linked").click();
  await pause();
  if (!reviewDraft().disabled || !coveragePanel.innerText.includes("at most 10 events")) throw Error("Event limit");
  coveragePanel.querySelector("tbody input").click();
  await pause();
  if (reviewDraft().disabled) throw Error("Ten events should be allowed");
  const chooseBatch = async index => {
    const select = [...coveragePanel.querySelectorAll("select")].find(el => el.parentElement.textContent.includes("Select batch"));
    select.value = String(index);
    select.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
    if (reviewDraft().disabled) throw Error("Cannot review batch " + index);
    reviewDraft().click();
    return draft;
  };
  const dates = [...await chooseBatch(0), ...await chooseBatch(1)];
  if (dates.length !== 11 || new Set(dates.map(row => row.event.id)).size !== 11) throw Error("Missing or duplicated event");
  const dozen = [...many, { ...early, id: "excluded" }];
  const renderDozen = events => render(buildStaffingMatrix(events, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), events, slots => { draft = slots; });
  renderDozen(dozen);
  await pause();
  bulkButton("Select all linked").click();
  await pause();
  [...coveragePanel.querySelectorAll("tbody input:checked")].at(-1).click();
  await pause();
  bulkButton("Split selected duties").click();
  await pause();
  if (reviewDraft().disabled || coveragePanel.querySelectorAll("tbody input:checked").length !== 10) throw Error("First selected batch");
  reviewDraft().click();
  const selectedBatches = [...draft, ...await chooseBatch(1)];
  if (selectedBatches.length !== 11 || selectedBatches.some(row => row.event.id === "excluded") ||
      new Set(selectedBatches.map(row => row.event.id)).size !== 11) throw Error("Excluded duty returned in split selection");
  bulkButton("Restore selected duties").click();
  await pause();
  if (!reviewDraft().disabled || coveragePanel.querySelectorAll("tbody input:checked").length !== 11) throw Error("Lost original selection");
  bulkButton("Split selected duties").click();
  await pause();
  renderDozen([...dozen].reverse());
  await pause();
  const finalBatch = await chooseBatch(1);
  if (finalBatch.length !== 1 || finalBatch[0].event.id !== selectedBatches.at(-1).event.id) throw Error("Sorting shuffled batches");
  renderDozen(dozen.map((event, index) => index ? event : { ...event, startTime: "09:30" }));
  await pause();
  if (!reviewDraft().disabled || !coveragePanel.innerText.includes("Duties changed")) throw Error("Stale batch allowed");
  bulkButton("Restore selected duties").click();
  await pause();
  if (reviewDraft().disabled || coveragePanel.querySelectorAll("tbody input:checked").length !== 10) throw Error("Stale duty restored");
  const people = Array.from({ length: 101 }, (_, i) => ({ id: "id-" + i, firstName: "Person", lastName: String(i) }));
  const groups = [0, 1, 2].map(i => ({ ...early, id: "group-" + i,
    positions: people.slice(i * 40, (i + 1) * 40).map(person => ({ ...role, contactId: person.id })) }));
  groups[2].positions.push({ ...role, contactId: people[0].id, sourceAssigneeName: "Name hidden in ChurchTools" });
  render(buildStaffingMatrix(groups, people, () => true, d => d, event => event.startTime), groups, slots => { draft = slots; });
  await pause();
  bulkButton("Select all linked").click();
  await pause();
  if (!reviewDraft().disabled || coveragePanel.querySelectorAll("tbody input:checked").length !== 101)
    throw Error("Person limit or hidden assignment");
  coveragePanel.querySelector("tbody input").click();
  await pause();
  if (reviewDraft().disabled) throw Error("100 recipients should be allowed");
  reviewDraft().click();
  if (draft.length !== 100 || draft.some(item => item.event.id === "group-2" && item.index === 21)) throw Error("Hidden request included");
  const first = await chooseBatch(0);
  const second = await chooseBatch(1);
  if (first.length !== 100 || second.length !== 1 || second[0].contactId !== "id-100"
    || new Set([...first, ...second].map(row => row.contactId)).size !== 101) throw Error("Incorrect people batches");
  const dense = Array.from({ length: 10 }, (_, i) => ({ ...early, id: "dense-" + i,
    positions: Array.from({ length: i === 9 ? 41 : 40 }, (_, n) => ({ ...role, contactId: people[n >= 39 ? 39 : n].id })) }));
  render(buildStaffingMatrix(dense, people, () => true, d => d, event => event.startTime), dense, slots => { draft = slots; });
  await pause();
  const large = await chooseBatch(0);
  const remainder = await chooseBatch(1);
  if (large.length !== 399 || remainder.length !== 2 || remainder.some(row => row.contactId !== "id-39" || row.event.id !== "dense-9"))
    throw Error("Split duties for one person on the same date");
  const lineup = [{ ...imported, positions: [
    { name: "Predigt", sourcePastorName: "Alex <Guest>", sourceResponseStatus: "accepted" },
    { name: "Band", sourceAssigneeName: "=Music" }, { name: "Hidden", sourceAssigneeName: "Restricted" },
    { name: "Video" }, { ...role, responseStatus: "declined" }, role,
  ] }, { ...early, cancelledAt: "2026-01-01" }];
  render(buildStaffingMatrix(lineup, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    position => position.name !== "Hidden", d => d, event => event.startTime), lineup, () => { throw Error("Unexpected draft"); });
  await pause();
  for (const [value, count, expected] of [["Confirmed",1,"Alex <Guest>"],["Assigned",1,"=Music"],["all",5,"Lee Example"],["gaps",2,"Video"]]) {
    requestFilter.value = value;
    requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
    const rows = coveragePanel.querySelectorAll("tbody tr");
    if (rows.length !== count || !coveragePanel.textContent.includes(expected) || coveragePanel.querySelector("tbody input"))
      throw Error("Incorrect position view " + value + coveragePanel.innerText);
    if (value !== "all") continue;
    bulkButton("Export positions").click();
    const exported = await csv.text();
    if (!exported.includes("Person") || !exported.includes("'=Music") || !exported.includes("Alex <Guest>") ||
        exported.includes("Restricted") || exported.includes("Early") || exported.split("\r\n").length !== 6)
      throw Error("Unexpected lineup export " + exported);
    bulkButton("Print positions").click();
    const printed = new DOMParser().parseFromString(reportHtml, "text/html");
    if (printed.querySelectorAll("tbody tr").length !== 5 || !printed.body.textContent.includes("Alex <Guest>") ||
        printed.body.textContent.includes("Restricted")) throw Error("Incorrect printed lineup");
  }
  const acceptedDates = [early, late].map(event => ({ ...event, positions: [
    { ...role, sourceResponseStatus: "accepted", lastUnansweredReminderEmailSentAt: "2025-10-01T12:00:00Z",
      lastConfirmedReminderEmailSentAt: event.id === "a" ? "2026-11-26T10:00:00Z" : undefined }, role, { name: "Guest", sourceResponseStatus: "accepted", sourceAssigneeName: "Sam" }
  ] }));
  acceptedDates.push({ ...imported, positions: [{ name: "Music", sourceAssigneeName: "Sam", sourceResponseStatus: "accepted" }] });
  let approvedDraft;
  render(buildStaffingMatrix(acceptedDates, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), acceptedDates, (slots, response) => { approvedDraft = { slots, response }; });
  await pause();
  requestFilter.value = "Confirmed";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  bulkButton("Select all linked confirmations").click();
  await pause();
  bulkButton("Review email for confirmed staff").click();
  if (approvedDraft?.response !== "accepted" || approvedDraft.slots.length !== 2 ||
      approvedDraft.slots.some(s => s.index !== 0 || s.contactId !== "person")) throw Error("Incorrect confirmed draft");
  for (const [filter, count, title] of [["confirmedMissing", 3, "Late"], ["confirmedExternal", 1, "Imported"], ["confirmedSent", 1, "Early"]]) {
    requestFilter.value = filter;
    requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
    const results = coveragePanel.querySelectorAll("tbody tr");
    if (results.length !== count || ![...results].some(row => row.textContent.includes(title)) ||
        coveragePanel.querySelector("tbody input:checked")) throw Error("Confirmed reminder filter " + filter);
    if (filter === "confirmedExternal" && bulkButton("Review email")) throw Error("Unlinked guest selectable");
  }
  bulkButton("Select all linked confirmations").click();
  await pause();
  bulkButton("Review email for confirmed staff").click();
  if (approvedDraft.response !== "accepted" || approvedDraft.slots.length !== 1 || approvedDraft.slots[0].event.id !== "a")
    throw Error("Filtered draft included a hidden confirmation");
  bulkButton("Export selected positions").click();
  const confirmedCsv = await csv.text();
  if (!confirmedCsv.includes("Last confirmed duty reminder") || !confirmedCsv.split(",").at(-1).includes("2026") ||
      confirmedCsv.includes("2025") || confirmedCsv.includes("Late") || confirmedCsv.includes("Imported"))
    throw Error("Wrong confirmed reminder export " + confirmedCsv);
  bulkButton("Print selected positions").click();
  if (!reportHtml.includes("Last confirmed duty reminder") || reportHtml.includes("Late") || reportHtml.includes("Imported"))
    throw Error("Wrong confirmed reminder print");
  requestFilter.value = "mixedMissing";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  bulkButton("Select all linked duties").click();
  await pause();
  bulkButton("Review email for selected duties").click();
  if (approvedDraft.response !== "mixed" || approvedDraft.slots.length !== 3 ||
      approvedDraft.slots.some(s => s.event.importedFrom || (s.event.id === "a" && s.index === 0)))
    throw Error("Wrong mixed reminder selection");
  bulkButton("Export selected positions").click();
  const noReminderCsv = await csv.text();
  if (!noReminderCsv.includes("Last reminder for current status") || noReminderCsv.includes("2025") ||
      !noReminderCsv.includes("Confirmed · no visible reminder") || !noReminderCsv.includes("Pending · no local reminder recorded"))
    throw Error("Wrong mixed reminder export " + noReminderCsv);
  requestFilter.value = "mixed";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  bulkButton("Select all linked duties").click();
  await pause();
  bulkButton("Review email for selected duties").click();
  if (approvedDraft.response !== "mixed" || approvedDraft.slots.length !== 4 ||
      approvedDraft.slots.map(s => s.index).join() !== "0,1,0,1") throw Error("Wrong combined roster scope");
  bulkButton("Export duties without contacts").click();
  const missingContacts = await csv.text();
  if (filename !== "staffing-without-contacts.csv" || missingContacts.split("\r\n").length !== 4 ||
      !missingContacts.includes("Sam") || missingContacts.includes("Lee Example") ||
      coveragePanel.querySelectorAll("tbody input:checked").length !== 4) throw Error("Wrong follow-up CSV or lost draft selection");
  const teams = [early, late].map(event => ({ ...event, timePlan: [
    { title: "Welcome", durationMinutes: 5, position: "Video", responsiblePositions: ["video"] },
    { title: "Hidden cue", songRestricted: true, position: "Audio", durationMinutes: 2 },
    { title: "Camera <2>", agendaItemId: "camera-cue", responsiblePositions: ["Video"], durationMinutes: 3 }
  ], positions: [
    role, { ...role, category: "Stage" }, { ...role, name: "Video", responseStatus: "accepted" }
  ] }));
  render(buildStaffingMatrix(teams, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), teams, (slots, response) => { approvedDraft = { slots, response }; });
  await pause();
  const teamPanel = coveragePanel.querySelector(".coverage-role-filter");
  teamPanel.open = true;
  const techTeam = [...teamPanel.querySelectorAll("fieldset")].find(field => field.querySelector("legend").textContent === "Tech");
  techTeam.querySelector("button").click();
  await pause();
  if (coveragePanel.querySelectorAll("tbody tr").length !== 4 || coveragePanel.querySelector("tbody input:checked"))
    throw Error("Team filter included the other Audio role or preserved selections");
  bulkButton("Select all linked duties").click();
  await pause();
  bulkButton("Review email for selected duties").click();
  if (approvedDraft.slots.map(s => s.index).join() !== "0,2,0,2") throw Error("Incorrect team draft");
  techTeam.querySelector("input").click();
  await pause();
  bulkButton("Export positions").click();
  const techCsv = await csv.text();
  if (techCsv.includes("Audio") || !techCsv.includes("Video") || techCsv.split("\r\n").length !== 3 ||
      coveragePanel.querySelector("tbody input:checked")) throw Error("Incorrect filtered role CSV");
  bulkButton("Print positions").click();
  if (reportHtml.includes("Audio") || !reportHtml.includes("Video")) throw Error("Incorrect role print");
  techTeam.querySelector("input:checked").click();
  await pause();
  if (!bulkButton("Export positions").disabled || bulkButton("Review email")) throw Error("Clearing last role expanded scope");
  bulkButton("Show all roles").click();
  await pause();
  if (coveragePanel.querySelectorAll("tbody tr").length !== 6) throw Error("Did not reset team filter");
  const cues = coveragePanel.querySelector(".coverage-cues");
  async function filterCues(value) {
    cues.value = value;
    cues.dispatchEvent(new Event("change", { bubbles: true }));
    await pause();
  }
  await filterCues("with");
  const cueRows = coveragePanel.querySelectorAll("tbody tr");
  if (cueRows.length !== 2 || !cueRows[0].textContent.includes("Camera <2>") ||
      !cueRows[0].textContent.includes("09:00") || !cueRows[1].textContent.includes("10:00"))
    throw Error("Wrong cue list " + coveragePanel.querySelector("tbody").textContent);
  if (noteReads) throw Error("Eager team note access");
  const notePanel = cueRows[1].querySelector(".roster-team-notes");
  notePanel.querySelector("summary").click();
  await pause();
  if (!notePanel.textContent.includes("Local camera note") || !notePanel.textContent.includes("Imported camera note") ||
      /Wrong|Unrelated/.test(notePanel.textContent)) throw Error("Unexpected note scope " + notePanel.textContent);
  bulkButton("Select all linked duties").click();
  await pause();
  bulkButton("Review email for selected duties").click();
  if (approvedDraft.slots.map(s => s.index).join() !== "2,2") throw Error("Wrong cues in draft");
  bulkButton("Export selected positions").click();
  const cueCsv = await csv.text();
  cueRows[1].querySelectorAll("td:last-child button")[1].click();
  if (openedCue?.[0] !== "b" || openedCue[1].role !== "Video" || openedCue[1].agendaItemId !== "camera-cue" ||
      !openedCue[1].label.includes("Camera <2>")) throw Error("Incorrect roster cue link");
  if ((cueCsv.match(/Welcome/g) ?? []).length !== 2 || cueCsv.includes("Hidden cue") ||
      !cueCsv.includes("Run sheet cues by role")) throw Error("Cue CSV " + cueCsv);
  bulkButton("Print positions").click();
  if (!reportHtml.includes("Camera &lt;2&gt;") || reportHtml.includes("Hidden cue")) throw Error("Cue print");
  if (cueCsv.includes("camera note") || reportHtml.includes("camera note")) throw Error("Notes leaked into exports");
  for (const [index, focus] of ["local:tech", "import:TECH"].entries()) {
    notePanel.querySelectorAll("li button")[index].click();
    if (openedCue[2] !== focus || openedCue[1].agendaItemId !== "camera-cue" || openedCue[1].role !== "Video" ||
        openedCue[0] !== "b") throw Error("Incorrect team note target " + JSON.stringify(openedCue));
  }
  notePanel.querySelector("button.button-secondary").click();
  await pause();
  if (!notePanel.textContent.includes("Notes unavailable") || notePanel.textContent.includes("camera note"))
    throw Error("Revoked notes retained");
  await filterCues("without");
  if (coveragePanel.querySelectorAll("tbody tr").length !== 4 || coveragePanel.querySelector("tbody input:checked") ||
      coveragePanel.querySelector("tbody").textContent.includes("Hidden cue")) throw Error("Restricted cue or stale selection");
  await filterCues("off");
  const reviewEvents = [{ ...imported, positions: [
    { name: "Band", sourceAssigneeName: "Sam" }, { name: "Video", sourceAssigneeName: "Alias", sourceResponseStatus: "pending" },
    { ...role, sourceAssigneeName: "Name hidden in ChurchTools", sourceResponseStatus: "accepted" },
    { name: "Camera", sourceAssigneeName: "Assigned in ChurchTools (name unavailable)" },
    { name: "Vacant" }, { ...role, name: "Declined", responseStatus: "declined" }, role
  ] }];
  render(buildStaffingMatrix(reviewEvents, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), reviewEvents, () => { throw Error("Unexpected email"); });
  await pause();
  requestFilter.value = "unlinked";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  if (coveragePanel.querySelectorAll("tbody tr").length !== 4 || coveragePanel.querySelector("tbody input") ||
      bulkButton("Review email")) throw Error("Wrong unlinked roster");
  bulkButton("Export positions").click();
  const unlinkedCsv = await csv.text();
  if (!unlinkedCsv.includes("Name hidden in ChurchTools") || !unlinkedCsv.includes("Alias") || !unlinkedCsv.includes("Sam") ||
      /Lee Example|Declined|Vacant/.test(unlinkedCsv)) throw Error("Unlinked privacy " + unlinkedCsv);
  for (const [mode, expected, excluded] of [
    ["named", ["Sam","Alias"], /Name hidden|name unavailable/],
    ["concealed", ["Name hidden in ChurchTools"], /Sam|Alias|name unavailable/],
    ["unresolved", ["Assigned in ChurchTools (name unavailable)"], /Sam|Alias|Name hidden/],
  ]) {
    requestFilter.value = mode;
    requestFilter.dispatchEvent(new Event("change",{bubbles:true}));
    await pause();
    bulkButton("Export positions").click();
    const result = await csv.text();
    if (coveragePanel.querySelectorAll("tbody tr").length !== expected.length || coveragePanel.querySelector("tbody input") ||
        bulkButton("Review email") || !expected.every(name => result.includes(name)) ||
        /Lee Example|Vacant|Declined/.test(result) || excluded.test(result)) throw Error("Contact review " + mode + result);
    bulkButton("Print positions").click();
    const paper = new DOMParser().parseFromString(reportHtml, "text/html").querySelector("tbody");
    if (paper.rows.length !== expected.length || !expected.every(name => paper.textContent.includes(name)) ||
        /Lee Example|Vacant|Declined/.test(paper.textContent) || excluded.test(paper.textContent))
      throw Error("Contact print scope " + mode);
  }
  requestFilter.value = "Requested";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  bulkButton("Export duties without contacts").click();
  const pendingUnlinked = await csv.text();
  if (!pendingUnlinked.includes("Person") || !pendingUnlinked.includes("Alias") || pendingUnlinked.includes("Lee Example") ||
      pendingUnlinked.split("\r\n").length !== 2) throw Error("Pending follow-up export");
  const opening = { name: "Audio", staffingRoleId: "sound", canEditAssignment: true, category: "Tech" };
  const declinedSlot = { ...opening, contactId: "person", responseStatus: "declined" };
  const vacancies = [{ ...early, positions: [declinedSlot, opening] }, { ...both[1], positions: [declinedSlot, opening] },
    { ...imported, positions: [opening] }];
  let fixed;
  render(buildStaffingMatrix(vacancies, [], () => true, d => d, event => event.startTime), vacancies, undefined,
    (role, events, slots) => { fixed = slots; return null; });
  await pause();
  requestFilter.value = "gaps";
  requestFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  coveragePanel.querySelector("tbody input").click();
  await pause();
  coveragePanel.querySelector(".coverage-add-role").click();
  await pause();
  if (fixed?.a !== 0 || fixed?.b !== 1 || Object.keys(fixed).length !== 2) throw Error("Wrong fixed choices " + JSON.stringify(fixed));
  bulkButton("Export selected positions").click();
  const chosen = await csv.text();
  if (filename !== "selected-staffing-positions.csv" || chosen.split("\r\n").length !== 3 || chosen.includes("Imported") ||
      !chosen.includes("'=Late") || !chosen.includes("Declined") || !chosen.includes("Unfilled")) throw Error("Selection export " + chosen);
  bulkButton("Print selected positions").click();
  const subset = new DOMParser().parseFromString(reportHtml, "text/html");
  if (subset.querySelectorAll("tbody tr").length !== 2 || reportHtml.includes("Imported") || !subset.title.includes("2/5"))
    throw Error("Selection print " + subset.title);
  coveragePanel.querySelectorAll("tbody input")[2].click();
  await pause();
  const vacancyReview = coveragePanel.querySelector(".coverage-vacancy-review details");
  vacancyReview.querySelector("summary").click();
  const alternatives = vacancyReview.querySelectorAll("li button");
  if (alternatives.length !== 2 || !alternatives[1].textContent.includes("#1 → #2") ||
      !alternatives[1].textContent.includes("Audio") || fixed.b !== 0) throw Error("Incorrect vacancy review");
  alternatives[1].click();
  await pause();
  if (fixed.a !== 0 || fixed.b !== 1) throw Error("Individual switch changed other dates");
  const switchVacancies = coveragePanel.querySelector(".coverage-switch-vacancies");
  if (!switchVacancies?.textContent.includes("(1)")) throw Error("Wrong vacancy alternative count");
  switchVacancies.click();
  await pause();
  if (fixed?.a !== 1 || fixed?.b !== 1 || Object.keys(fixed).length !== 2 || coveragePanel.querySelector(".coverage-switch-vacancies"))
    throw Error("Failed to switch to the same role vacancy");
  bulkButton("Export selected positions").click();
  if ((await csv.text()).includes("Declined")) throw Error("Export retained a switched decline");
  bulkButton("Clear selection").click();
  await pause();
  const video = { ...opening, name: "Video", staffingRoleId: "video" };
  const solo = { ...opening, name: "Solo", staffingRoleId: "solo" };
  const archived = { ...opening, name: "Archived", staffingRoleId: "old" };
  const multiple = [{ ...early, positions: [declinedSlot, opening, video, video, solo, archived] },
    { ...both[1], positions: [opening, video, archived] }, { ...imported, positions: [opening, video, solo] }];
  const plans = new Map();
  render(buildStaffingMatrix(multiple, [], () => true, d => d, event => event.startTime), multiple, undefined,
    (role, events, slots) => { plans.set(role, slots); return null; }, new Set(["sound", "video", "solo"]));
  await pause();
  const addRoles = coveragePanel.querySelector(".coverage-add-vacancies");
  if (!addRoles?.textContent.includes("(4)")) throw Error("Expected two vacancies per role");
  coveragePanel.querySelector('input[aria-label*="Video"][aria-label*="#4"]').click();
  await pause();
  if (!addRoles.textContent.includes("(3)")) throw Error("Repeated role already selected");
  addRoles.click();
  await pause();
  if (!addRoles.disabled || plans.size !== 2 || plans.get("video")?.a !== 3 || plans.get("video")?.b !== 1 ||
      plans.get("sound")?.a !== 1 || plans.get("sound")?.b !== 0 ||
      coveragePanel.querySelectorAll("tbody input:checked").length !== 4) throw Error("Incorrect bulk vacancy previews");
  bulkButton("Clear selection").click();
  await pause();
  plans.clear();
  const mixedCover = [multiple[0], {...multiple[1], positions:[declinedSlot, video, archived]}, multiple[2]];
  render(buildStaffingMatrix(mixedCover, [], () => true, d => d, event => event.startTime), mixedCover, undefined,
    (role, events, slots) => { plans.set(role, slots); return null; }, new Set(["sound", "video", "solo"]));
  await pause();
  const vacancyOnly = coveragePanel.querySelector(".coverage-role-vacancies");
  if (!vacancyOnly?.textContent.includes("Audio") || !vacancyOnly.textContent.includes("(1)") ||
      !vacancyOnly.nextElementSibling.textContent.includes("(2 · Declined 1)")) throw Error("Mixed role choices");
  vacancyOnly.click();
  await pause();
  const picked = coveragePanel.querySelectorAll("tbody input:checked");
  if (picked.length !== 1 || !picked[0].getAttribute("aria-label").includes("#2") ||
      coveragePanel.querySelector(".coverage-role-vacancies")) throw Error("Unexpected mixed role selection");
  bulkButton("Clear selection").click();
  await pause();
  const addCover = coveragePanel.querySelector(".coverage-add-cover");
  if (!addCover?.textContent.includes("(4 · Declined 1)")) throw Error("Wrong mixed cover count " + addCover?.textContent);
  coveragePanel.querySelector('input[aria-label*="Video"][aria-label*="#4"]').click();
  await pause();
  const selectedRole = () => coveragePanel.querySelector(".coverage-selected-role");
  if (!selectedRole()?.textContent.includes("Select another event")) throw Error("Missing one-event guidance");
  selectedRole().querySelector(".staffing-person-link").click();
  if (opened?.join("/") !== "a/3") throw Error("Wrong repeated Video position " + opened);
  if (!addCover.textContent.includes("(3 · Declined 1)")) throw Error("Count included existing selection");
  addCover.click();
  await pause();
  if (!addCover.disabled || plans.size !== 2 || plans.get("sound")?.a !== 1 || plans.get("sound")?.b !== 0 ||
      plans.get("video")?.a !== 3 || plans.get("video")?.b !== 1 ||
      coveragePanel.querySelectorAll("tbody input:checked").length !== 4) throw Error("Wrong mixed cover selection");
  if (coveragePanel.querySelectorAll(".coverage-selected-role").length !== 2 ||
      !selectedRole().textContent.includes("Ready to preview")) throw Error("Missing preview summaries");
  coveragePanel.querySelector('.coverage-selected-role button[aria-label*="Audio"]').click();
  await pause();
  if (!selectedRole()?.textContent.includes("Video (2)") || coveragePanel.querySelectorAll("tbody input:checked").length !== 2)
    throw Error("Clearing Audio removed Video choices");
  coveragePanel.querySelector('input[aria-label*="Solo"]').click();
  await pause();
  if (!coveragePanel.textContent.includes("Only one eligible event")) throw Error("Offered unavailable batch");
  bulkButton("Clear selection").click();
  await pause();
  const scoped = [{ ...early, positions: [{ ...opening, category: "Other" }, declinedSlot, opening] },
    { ...both[1], positions: [{ ...opening, category: "Other" }, opening] }];
  let summarySlots;
  render(buildStaffingMatrix(scoped, [], position => position.category === "Tech", d => d, event => event.startTime),
    scoped, undefined, (role, dates, slots) => {
      summarySlots = slots;
      return <span>Scoped planner</span>;
    }, new Set(["sound"]));
  await pause();
  coveragePanel.querySelector('input[type="checkbox"]').click();
  await pause();
  coveragePanel.querySelector("tbody tr td:last-child summary").click();
  await pause();
  const chooser = coveragePanel.querySelector(".coverage-slot-choice");
  if (summarySlots?.a !== 2 || summarySlots?.b !== 1 || chooser?.options.length !== 2 ||
      !chooser.options[0].textContent.includes("Declined") || !chooser.options[1].textContent.includes("Unfilled"))
    throw Error("Summary planner included hidden roles or ignored vacancies " + JSON.stringify(summarySlots));
  const [vacanciesFirst, declinesFirst] = coveragePanel.querySelectorAll(".coverage-slot-priority button");
  if (!vacanciesFirst.disabled || !declinesFirst.textContent.includes("(1)")) throw Error("Wrong change count");
  declinesFirst.click();
  await pause();
  if (summarySlots.a !== 1 || summarySlots.b !== 1 || !declinesFirst.disabled || chooser.value !== "1")
    throw Error("Decline priority changed unrelated or hidden positions");
  vacanciesFirst.click();
  await pause();
  if (summarySlots.a !== 2 || summarySlots.b !== 1 || !vacanciesFirst.disabled) throw Error("Vacancy priority failed");
  chooser.value = "1";
  chooser.dispatchEvent(new Event("change", { bubbles: true }));
  await pause();
  if (summarySlots?.a !== 1 || summarySlots?.b !== 1) throw Error("Summary planner ignored explicit choice");
  const plan = [
    { title: "Opening", position: "Audio", durationMinutes: 4 },
    { title: "Sermon", position: "Pastor", responsiblePositions: ["pastor"], agendaItemId: "sermon", durationMinutes: 15 },
    { title: "Closing", responsiblePositions: ["PASTOR"], durationMinutes: 2 },
    { title: "Hidden", position: "Hidden role", songRestricted: true },
    { title: "Section", position: "Section role", isSectionHeading: true }
  ];
  let edited, draftPositions;
  const roleCatalog = { roles: [
    { id: "pastor", category: "Teaching", name: "Pastor", onlyAssignFromGroups: true },
    { id: "other", category: "Guest", name: "PASTOR" },
    { id: "old", category: "Archived", name: "Pastor", archivedAt: "2025-01-01" }
  ] };
  root.render(<RunSheetRoleReview catalog={roleCatalog} events={[{ ...early, positions: [{name:" audio "}], timePlan:plan },
    { ...imported, positions:[], timePlan:plan }, { ...late, cancelledAt:"2026-10-01", timePlan:plan }]}
    formatDate={date => date} onOpenCue={(event, cue) => { openedCue = [event.id, cue]; }} onEdit={(event, positions) => { edited = event.id; draftPositions = positions; }} />);
  await pause();
  const gaps = document.querySelector(".run-sheet-role-review");
  gaps.open = true;
  if (gaps.querySelectorAll("li").length !== 3 || /Hidden|Section|Late/.test(gaps.textContent)) throw Error("Wrong missing positions");
  const gapRole = gaps.querySelector("select");
  gapRole.value = [...gapRole.options].find(option => option.textContent === "Pastor").value;
  gapRole.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  if (gaps.querySelectorAll("li").length !== 2 || gaps.querySelectorAll(".staffing-person-link").length !== 4 ||
      gaps.querySelectorAll("li .button-secondary:not(.vacancy-draft)").length !== 1) throw Error("Wrong imported or repeated cue handling");
  gaps.querySelector(".staffing-person-link").click();
  gaps.querySelector("li .button-secondary").click();
  if (openedCue[0] !== "a" || openedCue[1].agendaItemId !== "sermon" || edited !== "a") throw Error("Wrong review action");
  const vacancyDrafts = gaps.querySelectorAll(".vacancy-draft");
  if (draftPositions || vacancyDrafts.length !== 2 || gaps.textContent.includes("Archived")) throw Error("Wrong catalog matches");
  vacancyDrafts[0].click();
  if (edited !== "a" || draftPositions.length !== 2 || draftPositions[0].name !== " audio " ||
      draftPositions[1].staffingRoleId !== "pastor" || draftPositions[1].category !== "Teaching" ||
      !draftPositions[1].onlyAssignFromGroups || draftPositions[1].contactId) throw Error("Wrong vacancy draft");
  vacancyDrafts[1].click();
  if (draftPositions.length !== 2 || draftPositions[1].staffingRoleId !== "other") throw Error("Accumulated drafts");
  const teamPicker = gaps.querySelector('select[aria-label="Catalog team"]');
  const pickTeam = async value => {
    teamPicker.value = value;
    teamPicker.dispatchEvent(new Event("change", {bubbles:true}));
    await pause();
  };
  if (!teamPicker.textContent.includes("Teaching (2)") || teamPicker.textContent.includes("Archived"))
    throw Error("Wrong matching teams");
  await pickTeam("team:teaching");
  const scopedDrafts = gaps.querySelectorAll(".vacancy-draft");
  if (scopedDrafts.length !== 1 || !gaps.querySelector('select[aria-label="Catalog matches"]').textContent.includes("One active match (2)"))
    throw Error("Wrong scoped catalog counts " + gaps.querySelector('select[aria-label="Catalog matches"]').textContent);
  scopedDrafts[0].click();
  if (draftPositions[1].staffingRoleId !== "pastor" || !draftPositions[1].onlyAssignFromGroups) throw Error("Wrong team restrictions");
  gaps.querySelector(".export-role-gaps").click();
  const teachingCsv = await csv.text();
  const printGaps = gaps.querySelector(".print-role-gaps");
  const originalOpen = window.open;
  window.open = () => null;
  printGaps.click();
  await pause();
  if (!gaps.querySelector('[role="alert"]')?.textContent.includes("Allow pop-ups")) throw Error("Blocked report window");
  window.open = originalOpen;
  printed = false;
  printGaps.click();
  await pause();
  const teachingReport = new DOMParser().parseFromString(reportHtml, "text/html");
  if (!printed || gaps.querySelector('[role="alert"]') || teachingReport.querySelectorAll("table").length !== 2 ||
      teachingReport.querySelectorAll("tbody tr").length !== 2 || !teachingReport.body.textContent.includes("Sermon") ||
      !teachingReport.body.textContent.includes("Closing") || !teachingReport.body.textContent.includes("Teaching · Pastor") ||
      /Guest|Archived|Hidden|Opening/.test(teachingReport.body.textContent)) throw Error("Wrong printed team scope");
  if (!teachingCsv.includes("Teaching · Pastor") || !teachingCsv.includes("ChurchTools") || /Guest|Archived/.test(teachingCsv))
    throw Error("Other team in export");
  gapRole.value = "";
  gapRole.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  if (gaps.querySelectorAll("li").length !== 2 || gaps.textContent.includes("Event-only position"))
    throw Error("Unmatched role included in team filter");
  await pickTeam("");
  gapRole.value = "pastor";
  gapRole.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  const sourceFilter = gaps.querySelector('select[aria-label="Source"]');
  sourceFilter.value = "ChurchTools";
  sourceFilter.dispatchEvent(new Event("change", { bubbles:true }));
  await pause();
  gaps.querySelector(".export-role-gaps").click();
  const followUp = await csv.text();
  if (filename !== "missing-run-sheet-roles.csv" || followUp.split("\r\n").length !== 3 ||
      !followUp.includes("ChurchTools") || !followUp.includes("Sermon") || !followUp.includes("Closing") ||
      !followUp.includes("Teaching · Pastor") || /Early|Hidden|Opening|Archived/.test(followUp) ||
      gaps.querySelector("li .button-secondary")) throw Error("Wrong source or role in export " + followUp);
  const catalogFilter = gaps.querySelector('select[aria-label="Catalog matches"]');
  if (!catalogFilter.textContent.includes("Multiple active matches (1)") || !catalogFilter.textContent.includes("No active match (0)"))
    throw Error("Catalog counts ignored source or role");
  gapRole.value = "";
  gapRole.dispatchEvent(new Event("change", { bubbles:true }));
  await pause();
  catalogFilter.value = "none";
  catalogFilter.dispatchEvent(new Event("change", { bubbles:true }));
  await pause();
  gaps.querySelector(".export-role-gaps").click();
  const noMatchCsv = await csv.text();
  if (!noMatchCsv.includes("Opening") || noMatchCsv.includes("Sermon") || noMatchCsv.includes("Early")) throw Error("Catalog filter export");
  catalogFilter.value = "single";
  catalogFilter.dispatchEvent(new Event("change", { bubbles:true }));
  await pause();
  if (!gaps.querySelector(".export-role-gaps").disabled || gaps.querySelector("li")) throw Error("Empty results broadened scope");
  const batchCatalog = { roles: [...roleCatalog.roles, { id:"sound", name:"Audio", category:"Tech" }] };
  const renderBatch = (revision, count) => root.render(<RunSheetRoleReview key="batch" catalog={batchCatalog}
    events={[{ ...early, rosterRevision:revision, positions:Array.from({length:count}, () => ({name:"Other"})), timePlan:plan },
      { ...imported, positions:[], timePlan:plan }]} formatDate={date=>date}
    onEdit={(event, positions) => { edited = event.id; draftPositions = positions; }} />);
  renderBatch("1",1);
  await pause();
  const batchPanel = () => document.querySelector(".roster-vacancy-batch");
  const selectBatch = async () => {
    const panel = batchPanel();
    panel.open = true;
    const [sound, pastor] = panel.querySelectorAll("select");
    pastor.value = "pastor";
    pastor.dispatchEvent(new Event("change", {bubbles:true}));
    await pause();
    panel.querySelector("button").click();
    await pause();
    if (sound.value !== "sound" || pastor.value !== "pastor") throw Error("Lost manual team choice");
    return panel.querySelector(".button-primary");
  };
  if (document.querySelectorAll(".roster-vacancy-batch").length !== 1) throw Error("Imported batch visible");
  (await selectBatch()).click();
  if (edited !== "a" || draftPositions.map(row => row.staffingRoleId).join() !== ",sound,pastor" ||
      !draftPositions[2].onlyAssignFromGroups) throw Error("Incorrect event vacancy batch");
  renderBatch("2",39);
  await pause();
  if (!batchPanel().querySelector(".button-primary").disabled || !(await selectBatch()).disabled)
    throw Error("Stale or oversized vacancy draft");
  const localPlan = [{title:"Intro", position:"Audio", responsiblePositions:["Stage"]}, {title:"Closing", position:"stage"}];
  const localReview = catalog => root.render(<RunSheetRoleReview key="local" catalog={catalog}
    events={[{ ...early, positions:[], timePlan:localPlan }, { ...imported, positions:[], timePlan:localPlan }]}
    formatDate={date=>date} onOpenCue={()=>{}} onEdit={(event, positions)=>{ edited = event.id; draftPositions = positions; }} />);
  localReview(batchCatalog);
  await pause();
  const localButtons = [...document.querySelectorAll(".vacancy-draft")].filter(b => b.textContent.includes("Event-only position"));
  if (localButtons.length !== 1 || !localButtons[0].textContent.includes("Stage")) throw Error("Incorrect local vacancy options");
  localButtons[0].click();
  if (edited !== early.id || JSON.stringify(draftPositions) !== '[{"name":"Stage"}]') throw Error("Unexpected local draft");
  const localPanel = batchPanel();
  localPanel.open = true;
  localPanel.querySelector("button").click();
  await pause();
  const localSelect = localPanel.querySelector('option[value="local"]').closest("select");
  if (localSelect.value || !localPanel.querySelector(".button-primary").textContent.includes("(1)")) throw Error("Auto-selected local role");
  localSelect.value = "local";
  localSelect.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  localPanel.querySelector(".button-primary").click();
  if (draftPositions.length !== 2 || draftPositions[0].staffingRoleId !== "sound" ||
      draftPositions[1].name !== "Stage" || draftPositions[1].staffingRoleId) throw Error("Wrong mixed vacancy batch");
  for (const state of [{loading:true}, {error:"Offline"}]) {
    localReview({...batchCatalog, ...state});
    await pause();
    if (batchPanel() || document.querySelector(".vacancy-draft")) throw Error("Catalog failure offered draft");
  }
  const sameDay = [early, late].map((event, index) => ({ ...event, title:"Service", location:"Central",
    room:index ? "Studio" : "Chapel", timePlan:localPlan, positions:[] }));
  const renderServices = events => root.render(<RunSheetRoleReview key="same-day" catalog={batchCatalog}
    events={events} formatDate={date=>date} formatTime={event=>event.startTime + "–" + event.endTime}
    onOpenCue={(event, cue)=>{openedCue=[event.id,cue];}} onEdit={event=>{edited=event.id;}} />);
  renderServices(sameDay);
  await pause();
  const servicePicker = document.querySelector('.run-sheet-role-review select[aria-label="Event"]');
  if (!servicePicker.options[2].textContent.includes("10:00–11:00 · Service · Central · Studio")) throw Error("Missing event context");
  servicePicker.value = late.id;
  servicePicker.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  if (document.querySelectorAll(".roster-vacancy-batch").length !== 1 || !batchPanel().textContent.includes("Studio"))
    throw Error("Wrong event vacancies");
  document.querySelector(".run-sheet-role-review li .staffing-person-link").click();
  document.querySelector(".run-sheet-role-review .vacancy-draft").click();
  if (openedCue[0] !== late.id || edited !== late.id) throw Error("Wrong event actions");
  document.querySelector(".export-role-gaps").click();
  const oneService = await csv.text();
  if (!oneService.includes("Studio") || !oneService.includes("10:00–11:00") || oneService.includes("Chapel"))
    throw Error("Incorrect service export " + oneService);
  document.querySelector(".print-role-gaps").click();
  if (!reportHtml.includes("Studio") || !reportHtml.includes("10:00–11:00") || reportHtml.includes("Chapel"))
    throw Error("Wrong printed event");
  renderServices([sameDay[0]]);
  await pause();
  if (!document.querySelector(".export-role-gaps").disabled || !document.querySelector(".print-role-gaps").disabled || batchPanel() || document.querySelector(".run-sheet-role-review li"))
    throw Error("Lost selection expanded to other services");
  const teamReview = catalog => root.render(<RunSheetRoleReview key="team-batches" catalog={catalog} events={sameDay}
    formatDate={date=>date} onOpenCue={()=>{}} onEdit={(event, draft)=>{ edited=event.id; draftPositions=draft; }} />);
  const teamsCatalog = { roles: [...batchCatalog.roles,
    {id:"stage", category:"TECH", name:"Stage"}, {id:"crew", category:"Crew", name:"Stage"}] };
  teamReview(teamsCatalog);
  await pause();
  const batchTeam = document.querySelector('select[aria-label="Catalog team"]');
  batchTeam.value = "team:tech";
  batchTeam.dispatchEvent(new Event("change", {bubbles:true}));
  await pause();
  const panels = document.querySelectorAll(".roster-vacancy-batch");
  if (panels.length !== 2 || panels[1].textContent.includes("Crew")) throw Error("Wrong matching batch teams");
  panels[1].open = true;
  panels[1].querySelector("button").click();
  await pause();
  panels[1].querySelector(".button-primary").click();
  if (edited !== late.id || draftPositions.map(row => row.staffingRoleId).join() !== "sound,stage") throw Error("Wrong team batch");
  teamReview({roles:[], loading:true});
  await pause();
  if (batchPanel() || document.querySelector(".vacancy-draft") || !document.querySelector(".export-role-gaps").disabled)
    throw Error("Unavailable team silently expanded scope");
  let visitedSlot;
  root.render(<RunSheetRoleReview onOpenSlot={(event, index, trigger) => { visitedSlot = [event.id, index, trigger]; }} key="alternatives" catalog={{roles:[...batchCatalog.roles, {id:"stage", name:"Stage"}]}}
    events={[{...early, positions:[{name:"Ton",category:"Hall"},{name:"Sound"},{name:"TON",category:"Stream",sourceAssigneeName:"Guest name"}], timePlan:localPlan}]}
    formatDate={date=>date} onOpenCue={()=>{}} onEdit={(_, draft)=>{ draftPositions=draft; }} />);
  await pause();
  const aliases = batchPanel();
  aliases.open = true;
  aliases.querySelector("button").click();
  await pause();
  aliases.querySelector(".button-primary").click();
  if (draftPositions.length !== 4 || draftPositions[3].name !== "Stage") throw Error("Duplicate Audio vacancy suggested");
  document.querySelector('.run-sheet-role-review > label input[type="checkbox"]').click();
  await pause();
  document.querySelector(".print-role-gaps").click();
  document.querySelector(".export-role-gaps").click();
  const possibleSlots = document.querySelectorAll(".existing-role-slot");
  if (possibleSlots.length !== 3 || possibleSlots[2].textContent !== "#3 · Stream · TON") throw Error("Lost repeated team positions");
  possibleSlots[2].click();
  if (visitedSlot[0] !== early.id || visitedSlot[1] !== 2 || visitedSlot[2] !== possibleSlots[2]) throw Error("Wrong alternative position");
  for (const output of [await csv.text(), reportHtml]) {
    if (output.includes("Guest name") || !output.includes("#3 · Stream · TON") || !output.includes("#1 · Hall · Ton") ||
        !output.includes("Possible existing positions") || !output.includes("Ton") || !output.includes("Sound") ||
        output.includes("Stage")) throw Error("Wrong alternatives report " + output.slice(-200));
  }
  const importedService = { ...late, title: "Imported evening", positions: [
    {name:"Host", churchToolsManaged:true, sourceAssigneeName:"Renée Guest"},
    {name:"Keys", guestAssigneeName:"Other volunteer"}
  ] };
  const services = [early, importedService];
  render(buildStaffingMatrix(services, [{ id:"person", firstName:"Lee", lastName:"Example" }],
    () => true, d=>d, event=>event.startTime), services);
  await pause();
  const search = document.querySelector('.staffing-roster-tools input[type="search"]');
  async function teamSearch(value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(search,value);
    search.dispatchEvent(new Event("input",{bubbles:true}));
    await pause();
    return document.querySelector(".staffing-roster-matrix table")?.textContent ?? "";
  }
  const guestTeam = await teamSearch("  RENÉE  ");
  if (!guestTeam.includes("Other volunteer") || guestTeam.includes("Lee Example")) throw Error("Imported team filter: "+guestTeam);
  const matchingExport = () => [...document.querySelectorAll(".staffing-roster-tools button")]
    .find(button=>button.textContent.includes("Export matching duties"));
  matchingExport().click();
  const guestCsv = await csv.text();
  if(filename!=="matching-duties.csv" || !guestCsv.includes("Renée Guest") || !guestCsv.includes("Host") ||
    /Other volunteer|Lee Example|Keys/.test(guestCsv)) throw Error("Wrong guest schedule "+guestCsv);
  const localTeam = await teamSearch("exam");
  matchingExport().click();
  const linkedCsv = await csv.text();
  if(linkedCsv.split("\r\n").length!==3 || !linkedCsv.includes("Declined") || linkedCsv.includes("Guest"))
    throw Error("Wrong linked duties "+linkedCsv);
  if (!localTeam.includes("Lee Example") || localTeam.includes("Other volunteer")) throw Error("Linked team filter");
  const duplicate = { ...late, title:"Second <service>", positions:[
    {name:"Bass", contactId:"second"}, {name:"Piano", sourceAssigneeName:"Lee Example", churchToolsManaged:true}
  ] };
  let volunteerDraft;
  const reviewVolunteer = () => [...document.querySelectorAll(".staffing-roster-tools button")]
    .find(b=>b.textContent.includes("Review email for requested and confirmed duties"));
  const sameNames = [early, importedService, duplicate];
  render(buildStaffingMatrix(sameNames, ["person","second"].map(id=>({id,firstName:"Lee",lastName:"Example"})),
    () => true, d=>d, event=>event.startTime), sameNames, (...args)=>{volunteerDraft=args;});
  await pause();
  const picker = [...document.querySelectorAll(".staffing-roster-tools select")].find(el=>el.options[0].text==="All matches");
  if(picker?.options.length!==4) throw Error("Identical volunteer names merged");
  window.open = () => ({document:{open(){},write(html){reportHtml=html;},close(){},getElementById(){return null;}}});
  function printSchedules() {
    [...document.querySelectorAll(".staffing-roster-tools button")].find(b=>b.textContent.includes("Print matching duties")).click();
    return new DOMParser().parseFromString(reportHtml,"text/html").querySelectorAll("section");
  }
  if(reviewVolunteer()) throw Error("Ambiguous volunteer mail");
  const schedules = printSchedules();
  if(schedules.length!==3 || schedules[0].querySelectorAll("tbody tr").length!==2 ||
    !schedules[2].textContent.includes("Unlinked name") || !reportHtml.includes("Second &lt;service&gt;") ||
    reportHtml.includes("contact:")) throw Error("Mixed or unescaped print pages");
  for (const [hint, included, excluded] of [["Bass","Bass",/Piano|Audio/],["Unlinked name","Piano",/Bass|Audio/]]) {
    picker.value = [...picker.options].find(option=>option.text.includes(hint)).value;
    picker.dispatchEvent(new Event("change",{bubbles:true}));
    await pause();
    if(hint==="Bass") {
      reviewVolunteer().click();
      const [slots,scope] = volunteerDraft;
      if(scope!=="mixed" || slots.length!==1 || slots[0].event!==duplicate || slots[0].index!==0)
        throw Error("Wrong selected contact draft");
    } else if(reviewVolunteer()) throw Error("Unlinked volunteer mail");
    matchingExport().click();
    const selectedCsv = await csv.text();
    if(printSchedules().length!==1 || excluded.test(reportHtml) || !reportHtml.includes(included))
      throw Error("Mixed printed volunteer duties");
    if(!selectedCsv.includes(included) || excluded.test(selectedCsv)) throw Error("Mixed names "+selectedCsv);
  }
  render(buildStaffingMatrix(services, [{ id:"person", firstName:"Lee", lastName:"Example" }],
    () => true, d=>d, event=>event.startTime), services);
  await pause();
  if(matchingExport() || !picker.selectedOptions[0].disabled) throw Error("Stale selection widened export");
  await teamSearch("nobody");
  if(matchingExport()) throw Error("Stale matching duties");
  if (!search.isConnected || !(await teamSearch("")).includes("Other volunteer")) throw Error("Cannot reset volunteer search");
  const reviewDates = Array.from({length:12},(_,i)=>({...early,id:"team-"+i,
    cancelledAt:i===11?"2026-10-01":undefined, positions:[early.positions[1],{...role,responseStatus:i%2?"accepted":"pending"},
      {...role,churchToolsManaged:true}]}));
  function showDates(dates) {
    render(buildStaffingMatrix(dates, [{id:"person",firstName:"Lee",lastName:"Example"}],
      ()=>true,d=>d,event=>event.startTime),dates,(...args)=>{volunteerDraft=args;});
  }
  showDates(reviewDates);
  await pause();
  await teamSearch("Lee");
  if(!reviewVolunteer().disabled) throw Error("Exceeded ten date limit");
  showDates(reviewDates.slice(1));
  await pause();
  reviewVolunteer().click();
  if(volunteerDraft[0].length!==10 || volunteerDraft[0].some(slot=>slot.event.cancelledAt || slot.index!==1))
    throw Error("Excluded volunteer duties reached email review");
  const filteredService = { ...early, positions:[
    { ...role, responseStatus:"accepted" }, { ...role, name:"Piano", churchToolsManaged:true },
    { ...role, name:"Guest", contactId:"someone", sourceAssigneeName:"Other", responseStatus:"pending" }
  ] };
  showDates([filteredService]);
  await pause();
  [...document.querySelectorAll(".staffing-roster-tools label")].find(l=>l.textContent.trim()==="One column per role").querySelector("input").click();
  await pause();
  const responseFilter = document.querySelector(".roster-role-status");
  async function selectResponse(status) {
    responseFilter.value = status;
    responseFilter.dispatchEvent(new Event("change",{bubbles:true}));
    await pause();
  }
  await selectResponse("Requested");
  if(matchingExport() || reviewVolunteer() || !matrixButton("Export matrix").disabled) throw Error("Teammate response matched volunteer");
  await selectResponse("Confirmed");
  matchingExport().click();
  const confirmedSchedule = await csv.text();
  if(!confirmedSchedule.includes("Audio") || confirmedSchedule.includes("Piano")) throw Error("Mixed confirmed duties");
  reviewVolunteer().click();
  if(volunteerDraft[0].length!==1 || volunteerDraft[0][0].index!==0) throw Error("Wrong confirmed duty");
  await selectResponse("Assigned");
  matchingExport().click();
  const assignedSchedule = await csv.text();
  if(!assignedSchedule.includes("Piano") || assignedSchedule.includes("Audio") || reviewVolunteer()) throw Error("Mixed assigned duties");
  document.body.textContent = "PASS roster overlaps";
}
check().catch(error => { document.body.textContent = String(error); });
