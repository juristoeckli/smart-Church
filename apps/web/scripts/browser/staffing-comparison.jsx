import "./text-download.mjs";
import { StaffingReviewEvents } from "../../src/modules/churchtools-sync/StaffingReviewEvents";
import { SyncModule } from "../../src/modules/churchtools-sync/ChurchToolsSyncSettings";
import React from "react";
import { createRoot } from "react-dom/client";
import { EventStaffingRefresh, refreshEventStaffing, staffingGapCount } from "../../src/modules/churchtools-sync/EventStaffingRefresh";

import { MarkedStaffingRefresh } from "../../src/modules/churchtools-sync/MarkedStaffingRefresh";

const root = createRoot(document.getElementById("root"));
const calls = [];
window.fetch = async (url, options = {}) => {
  calls.push([url, options.method || "GET"]);
  if (url.includes("/b/staffing/")) return Response.json({}, { status: 403 });
  if (options.method === "POST") {
    const checked = url.endsWith("/a/staffing/reviewed") && options.headers["x-staffing-revision"] === "a".repeat(64);
    return Response.json({ code: checked ? "staffing_changed" : "wrong_endpoint" }, { status: 409 });
  }
  return Response.json({
    revision: "a".repeat(64), positionsChanged: !url.includes("/c/staffing/"), reopened: url.includes("/a/staffing/") ? 1 : 0,
    roles: [
      { role: "Predigt", category: "Programm", source: 2, saved: 1, proposed: 2, responseChanges: 1, sourceAssigneeName: "Private Volunteer", coverage: url.includes("/c/staffing/") ? undefined : {
          source: { assigned:2, pending:0, accepted:1 }, saved: { vacant:1, pending:1, accepted:0 }, proposed: { vacant:0, pending:0, accepted:1 }
        }, reviewReasons: { assigneeChanged: 1 } },
      { role: "Audio", category: url.includes("/c/staffing/") ? "Band" : "Tech", source: 1, saved: 1, proposed: 1,
        reviewReasons: url.includes("/c/staffing/") ? { assigneeChanged: 1 } : undefined,
        coverage: { source: { assigned: 1, pending: 1, accepted: 0 }, saved: url.includes("/c/staffing/") ? { assigned: 1, unverified:0 } : { vacant: 1, assigned: 0 }, proposed: url.includes("/c/staffing/") ? { unverified: 1, assigned:0 } : { vacant: 1 } } },
    ],
    uncategorized: { missingRole: 2 }, sourcePositions: 5, savedPositions: 2, proposedPositions: 3,
    imported: 1, filled: 0, contactsLinked: 0, responsesUpdated: 0, redacted: 0, reviewRequired: 1,
  });
};

const singleJumps = [];
const render = id => root.render(
  <EventStaffingRefresh eventId={id} positions={[{ name: "Audio", category: "Band" }, { name: "Audio", category: "Tech" }]}
    onPosition={(index, trigger) => singleJumps.push([index, trigger.textContent.includes("#2")])} departmentId="site" csrfToken="demo" t={s => s} />
);
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
function exportRows(label) {
  let csv;
  const create = URL.createObjectURL;
  const click = HTMLAnchorElement.prototype.click;
  try {
    URL.createObjectURL = blob => { csv = blob.content; return "blob:preview"; };
    HTMLAnchorElement.prototype.click = () => {};
    [...document.querySelectorAll("button")].find(b => b.textContent.includes(label)).click();
    if (csv.includes("Private Volunteer") || csv.includes("sourceAssigneeName")) throw Error("Private assignment in export");
    return csv.split("\r\n").slice(1);
  } finally {
    URL.createObjectURL = create;
    HTMLAnchorElement.prototype.click = click;
  }
}
async function check() {
  for (const field of ["assigned", "vacant", "unverified"]) {
    const label = field[0].toUpperCase() + field.slice(1);
    for (const [before, after, gain, loss] of [[0,2,2,0],[3,1,0,2],[1,1,0,0],[undefined,2,0,0],[2,undefined,0,0]]) {
      const row = { coverage: { saved: { [field]: before }, proposed: { [field]: after } } };
      if (staffingGapCount(row,"more"+label)!==gain || staffingGapCount(row,"fewer"+label)!==loss)
        throw Error("Wrong change count for " + field);
    }
  }
  render("a");
  await tick();
  [...document.querySelectorAll("button")].find(b => b.textContent.includes("Compare ChurchTools")).click();
  await tick();
  const allRows = exportRows("Export visible roles");
  if (allRows.length !== 3 || !allRows[2].includes(',"","","2",') ||
      !allRows[2].includes("Missing role details (2)") || allRows[2].split(",").length !== allRows[0].split(",").length)
    throw Error("Missing role details in event CSV " + allRows[2]);
  const rows = () => document.querySelectorAll("tbody tr");
  if (rows().length !== 2 || !document.querySelector("tfoot")) throw Error("Missing comparison totals or roles");
  if (calls.length !== 1 || calls[0][1] !== "GET" || !calls[0][0].endsWith("/a/staffing/comparison"))
    throw Error("Expected a single read-only comparison");
  document.querySelector("input[type=checkbox]").click();
  await tick();
  if (rows().length !== 1 || document.querySelector("tfoot") ||
      rows()[0].textContent !== "Programm · PredigtResponse changes (1)Different assignees (1)22 assigned · 1 Accepted · 1 Response unavailable11 Pending · 1 vacant21 Accepted")
    throw Error("Review filter must show the affected role, reason and counts only");
  const roleGap = document.querySelector(".staffing-role-gap");
  async function chooseGap(value) {
    roleGap.value = value;
    roleGap.dispatchEvent(new Event("change", {bubbles:true}));
    await tick();
  }
  for (const key of ["missingResponses","responseChanges","moreAccepted","fewerPending","fewerVacant"]) {
    await chooseGap(key);
    if (roleGap.value !== key || rows().length !== 1 || !rows()[0].textContent.includes("Predigt") ||
        exportRows("Export visible roles").some(row => row.includes("Audio"))) throw Error("Response change filter " + key);
  }
  await chooseGap("assigneeChanged");
  if (roleGap.value !== "assigneeChanged" || rows().length !== 1 || !rows()[0].textContent.includes("Predigt"))
    throw Error("Missing assignee review filter");
  await chooseGap("positions");
  if (rows().length !== 1 || !rows()[0].textContent.includes("Predigt")) throw Error("Missing pastor position");
  await chooseGap("assignments");
  if (rows().length || !document.body.innerText.includes("No matching roles.")) throw Error("Review intersection");
  document.querySelector("input[type=checkbox]").click();
  await tick();
  for (const gap of ["assignments","vacant"]) {
    await chooseGap(gap);
    if (roleGap.value !== gap || rows().length !== 1 || !rows()[0].textContent.includes("Audio") ||
        !document.body.innerText.includes("whole event") || document.querySelector("tfoot") || calls.length !== 1)
      throw Error("Wrong role gap or unexpected request " + gap);
  }
  const jumpButtons = rows()[0].querySelectorAll("button");
  if (jumpButtons.length !== 1) throw Error("Expected one saved audio slot in Tech");
  jumpButtons[0].click();
  if (JSON.stringify(singleJumps) !== "[[1,true]]" || calls.length !== 1) throw Error("Single service linked wrong slot");
  const audioCsv = exportRows("Export visible roles");
  if (!rows()[0].textContent.includes("1 Pending") || !audioCsv[0].endsWith('"1","0","","","","","0","",""'))
    throw Error("Missing source response totals " + audioCsv);
  if (audioCsv.length !== 1 || !audioCsv[0].includes('"Tech","Audio","1","1","","","1","0","1",""'))
    throw Error("Expected only audio with zero and missing coverage distinguished " + audioCsv);
  const refresh = () => [...document.querySelectorAll("button")].find(b => b.textContent.includes("Refresh ChurchTools"));
  refresh().click();
  await tick();
  if (!refresh().disabled || !document.body.innerText.includes("roster changed") || calls.length !== 2)
    throw Error("Reviewed refresh must stop after a stale comparison");
  [...document.querySelectorAll("button")].find(b => b.textContent.includes("Compare ChurchTools")).click();
  await tick();
  if (refresh().disabled || rows().length !== 2) throw Error("New comparison must reset stale state and filters");
  render("b");
  await tick();
  if (document.querySelector("table") || calls.length !== 3) throw Error("Stale event comparison");
  calls.length = 0;
  let reloads = 0;
  const events = ["a", "b", "local", "cancelled"].map(id => ({
    id, title: id, eventDate: "2027-01-10", startTime: "10:00",
    importedFrom: id === "local" ? undefined : "churchtools", cancelledAt: id === "cancelled" ? "2027-01-01" : null,
  }));
  root.render(<MarkedStaffingRefresh events={events} departmentId="site" csrfToken="demo"
    t={s => s} onRefreshed={async () => { reloads++; }} />);
  await tick();
  document.querySelector("summary").click();
  const button = label => [...document.querySelectorAll("button")].find(b => b.textContent.includes(label));
  button("Compare ChurchTools staffing (2)").click();
  await tick();
  if (calls.length !== 2 || calls.some(([, method]) => method !== "GET") || reloads || rows().length !== 2)
    throw Error("Batch comparison must read only eligible events");
  const overview = exportRows("Export event results");
  if (overview.length !== 2 || !overview.some(row => row.includes("Compared")) ||
      !overview.some(row => /failed/i.test(row)) || calls.length !== 2)
    throw Error("Missing event comparison or failure " + overview);
  button("Apply compared rosters (1)").click();
  await tick();
  if (reloads !== 1 || calls.length !== 3 || !calls[2][0].endsWith("/a/staffing/reviewed") ||
      !document.body.innerText.includes("roster changed") || button("Apply compared") || button("Refresh staffing"))
    throw Error("Only the compared event may apply and stale results require another comparison");
  button("Retry failed events").click();
  await tick();
  if (calls.length !== 5 || calls.slice(3).some(([, method]) => method !== "GET") || reloads !== 1)
    throw Error("Retry must compare again without writing");
  const opened = [];
  root.render(<MarkedStaffingRefresh events={[...events, { ...events[0], id: "c", title: "Unchanged event",
    positions: [{ name: "Audio", category: "Tech" }, { name: " Audio ", category: "Band " }] }]}
    onOpenPositions={(event, trigger, update, index) => opened.push([event.id, index])}
    departmentId="site" csrfToken="demo" t={s => s} />);
  await tick();
  button("Compare ChurchTools staffing (3)").click();
  await tick();
  const filter = document.querySelector("select");
  if (exportRows("Export matching roles").filter(row => row.includes("Missing role details (2)")).length !== 2)
    throw Error("Missing unclassified duties in marked export");
  const batchSearch = document.querySelector(".marked-role-search");
  async function findServices(value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(batchSearch, value);
    batchSearch.dispatchEvent(new Event("input", { bubbles: true }));
    await tick();
  }
  await findServices("  AUDIO   tech ");
  const matchingAudio = exportRows("Export matching roles");
  if (matchingAudio.length !== 1 || !matchingAudio[0].includes('"Tech","Audio"') ||
      !button("Apply compared rosters (1)") || button("Retry failed events") || rows().length !== 2 ||
      !document.body.innerText.includes("Applying updates the entire event roster.")) throw Error("Wrong marked search " + matchingAudio);
  await findServices("missing");
  if (rows().length || button("Apply compared rosters") || button("Export matching roles")) throw Error("Empty search leaked results");
  await findServices("predigt programm");
  if (exportRows("Export matching roles").length !== 2 || !button("Apply compared rosters (2)") || calls.length !== 8)
    throw Error("Pastor search missed a service");
  await findServices("");
  const gaps = document.querySelectorAll("select")[1];
  const pastor = [...gaps.options].find(option => option.textContent === "Fewer saved positions · Programm · Predigt (2)");
  if (!pastor) throw Error("Missing combined pastor shortage");
  if (![...gaps.options].some(option => option.textContent === "Response changes · Programm · Predigt (2)"))
    throw Error("Missing per-assignment changes in marked services");
  const increase = [...gaps.options].find(option => option.textContent === "More acceptances after refresh · Programm · Predigt (1)");
  if (!increase) throw Error("Missing projected response change");
  gaps.value = increase.value;
  gaps.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  const responseCsv = exportRows("Export matching roles");
  if (responseCsv.length !== 1 || !responseCsv[0].includes("Predigt")) throw Error("Counted unknown responses as changes");
  if (!responseCsv[0].endsWith('"1","0","1","1","0","0","1","1","",""')) throw Error("Wrong response count or stage order " + responseCsv);
  gaps.value = pastor.value;
  gaps.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  function printComparison() {
    const original = window.open;
    const doc = document.implementation.createHTMLDocument();
    let printed = false;
    try {
      window.open = () => ({ document: doc, focus() {}, print() { printed = true; } });
      button("Print visible roles").click();
      if (!printed) throw Error("Missing comparison print");
      return doc.querySelector("tbody");
    } finally { window.open = original; }
  }
  const printedPastors = printComparison();
  if (printedPastors.rows.length !== 2 || [...printedPastors.rows].some(row =>
      !row.textContent.includes("Predigt") || row.textContent.includes("Audio") || row.cells.length !== 6))
    throw Error("Incorrect printed pastor comparison");
  const pastorCsv = exportRows("Export matching roles");
  if (pastorCsv.length !== 2 || new Set(pastorCsv).size !== 2 ||
      !pastorCsv.every(line => line.includes('"Programm","Predigt","2"') && !line.includes("Audio")))
    throw Error("Wrong marked pastor export " + pastorCsv);
  if (!button("Apply compared rosters (2)") || rows().length !== 4 || calls.length !== 8)
    throw Error("Expected both compared services without the failed event");
  for (const [label, expected] of [
    ["Fewer saved assignments · Tech · Audio (1)", false],
    ["Fewer assignments after refresh · Band · Audio (1)", true],
    ["More unverified after refresh · Band · Audio (1)", true],
    ["Different assignees · Band · Audio (1)", true],
    ["Unverified after refresh · Band · Audio (1)", true],
    ["Vacant after refresh · Tech · Audio (1)", false],
  ]) {
    gaps.value = [...gaps.options].find(option => option.textContent === label).value;
    gaps.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    if (label.startsWith("Different assignees")) {
      const position = button("Open position #2");
      if (!position || button("Open position #1")) throw Error("Position jump must match category and role");
      position.click();
      button("Open positions").click();
      await tick();
      if (JSON.stringify(opened) !== '[["c",1],["c",null]]' || calls.length !== 8 || !button("Apply compared rosters (1)"))
        throw Error("Inspecting a saved position changed the comparison");
      const changedRows = exportRows("Export matching roles");
      if (changedRows.length !== 1 || !changedRows[0].includes('"Band","Audio","1","1","","","1","1"') ||
          !changedRows[0].includes("Different assignees (1)")) throw Error("Equal coverage hid a replacement");
    }
    if (document.body.innerText.includes("Unchanged event") !== expected || rows().length !== 2 ||
        !button("Apply compared rosters (1)") || button("Retry failed events") || calls.length !== 8)
      throw Error("Coverage must distinguish vacant and unverified duties without including hidden events");
  }
  const chosenGap = gaps.value;
  button("Recheck matching services (1)").click();
  await tick();
  if (calls.length !== 9 || calls[8][1] !== "GET" || !calls[8][0].endsWith("/a/staffing/comparison")
      || document.querySelectorAll("select")[1].value !== chosenGap || !button("Apply compared rosters (1)"))
    throw Error("Recheck must preserve the selected gap and read only matching services");
  filter.value = "changed";
  filter.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  if (document.body.innerText.includes("Unchanged event") || !document.body.innerText.includes("Reopened positions 1"))
    throw Error("Changed filter must isolate the reopened position");
  button("Apply compared rosters (1)").click();
  await tick();
  if (calls.length !== 10 || !calls[9][0].endsWith("/a/staffing/reviewed") || !button("Apply compared rosters (1)"))
    throw Error("Filtered apply must preserve the unchanged event preview");
  const statusFilter = document.querySelector("select");
  statusFilter.value = "unchanged";
  statusFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  const currentSearch = document.querySelector(".marked-role-search");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(currentSearch, "Audio");
  currentSearch.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  const previousFetch = window.fetch;
  window.fetch = async (...args) => Response.json({ ...await (await previousFetch(...args)).json(), positionsChanged: true });
  button("Recheck matching services (1)").click();
  await tick();
  if (document.querySelector("select").value !== "unchanged" || button("Apply compared rosters") || rows().length)
    throw Error("An empty status filter must not expand the selection after rechecking");
  const requests = [];
  window.fetch = async (url, options) => {
    const method = options?.method ?? "GET";
    requests.push(method);
    const empty = url.includes("/a/staffing");
    return Response.json(method === "POST" ? {
      sourcePositions: empty ? 0 : 1, savedPositions: 1, status: empty ? "no_visible_staffing" : "current"
    } : { revision: "e".repeat(64), roles: [], sourcePositions: 0, savedPositions: 0, proposedPositions: 0, reviewRequired: 0 });
  };
  root.render(<MarkedStaffingRefresh key="empty" events={events.slice(0,2)} departmentId="site" csrfToken="demo" t={s => s} />);
  await tick();
  document.querySelector("summary").click();
  const requireButton = label => {
    const found = button(label);
    if (!found) throw Error(label + " absent " + document.body.innerText.slice(-300));
    found.click();
  };
  requireButton("Refresh staffing");
  await tick();
  if (!document.body.innerText.includes("integration account")) throw Error("No guidance after empty refresh");
  const zeroReport = exportRows("Export event results");
  if (!zeroReport.some(row => row.includes("no_visible_staffing") && row.includes('"0","1"') &&
      row.includes("No visible ChurchTools positions"))) throw Error("Missing zero staffing result " + zeroReport);
  const batchFetch = window.fetch;
  window.fetch = async () => Response.json({ imported: 0 });
  const unknown = await refreshEventStaffing("a","site","demo",s=>s);
  if (!unknown.needsReview || unknown.noVisibleStaffing || !unknown.messages.join().includes("did not confirm"))
    throw Error("Unconfirmed roster counted as checked or empty");
  window.fetch = batchFetch;
  requireButton("Recheck events needing review (1)");
  await tick();
  const status = document.querySelector("select");
  if (requests.join() !== "POST,POST,GET" || !status.textContent.includes("Needs review (1)") ||
      !status.textContent.includes("Checked (1)") || !document.body.innerText.includes("integration account"))
    throw Error("Empty roster must stay in review after read-only recheck " + requests);
  status.value = "empty";
  status.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  if (document.querySelectorAll("ol > li").length !== 1) throw Error("Empty filter included a populated service");
  requireButton("Compare ChurchTools staffing (1)");
  await tick();
  if (requests.join() !== "POST,POST,GET,GET") throw Error("Empty roster comparison wrote changes");
  window.fetch = async () => Response.json({
    dateMismatch: {sourceDate:"2026-11-30",savedDate:"2026-11-29"}, sourceEventId: "123", revision: "f".repeat(64), roles: [], sourcePositions: 2, savedPositions: 0, proposedPositions: 0,
    reviewRequired: 2, uncategorized: { missingRole: 2 }, catalog: "limited"
  });
  const missingRoles = window.fetch;
  const appliedIds = [];
  window.fetch = async (url, options) => {
    const id = url.includes("/a/staffing") ? "a" : "b";
    if (options.method === "POST") {
      appliedIds.push(id);
      return Response.json({sourcePositions:1,savedPositions:1,status:"current"});
    }
    return Response.json({ revision:"a".repeat(64), sourcePositions:1, savedPositions:1, proposedPositions:1,
      positionsChanged:true, reviewRequired:0, roles:[{role:"Audio",category:"Tech",source:1,saved:1,proposed:1}],
      dateMismatch:id==="a" ? {savedDate:"2026-11-29",sourceDate:"2026-11-30"} : undefined });
  };
  const withDateConflict = window.fetch;
  window.fetch = async (url, options) => {
    const result = await withDateConflict(url, options);
    return Response.json({...await result.json(),dateMismatch:undefined, catalog:url.includes("/a/staffing") ? "limited" : "complete"});
  };
  root.render(<MarkedStaffingRefresh key="selective" events={events.slice(0,2)} departmentId="site" csrfToken="demo" t={s=>s} />);
  await tick();
  document.querySelector("summary").click();
  requireButton("Compare ChurchTools staffing (2)");
  await tick();
  const includeBoxes = () => document.querySelectorAll(".staffing-refresh-include");
  requireButton("Leave out rosters needing review (1)");
  await tick();
  if (includeBoxes()[0].checked || !includeBoxes()[1].checked || appliedIds.length)
    throw Error("Did not defer limited catalog without writing");
  requireButton("Include all visible eligible rosters (2)");
  await tick();
  if (!button("Apply compared rosters (2)") || appliedIds.length) throw Error("Restoring eligible rosters wrote changes");
  includeBoxes()[0].click();
  await tick();
  if (!button("Apply compared rosters (1)") || exportRows("Export matching roles").length !== 2)
    throw Error("Deferral changed comparison scope");
  const deferredReport = exportRows("Export event results");
  if (deferredReport.filter(row => row.includes("Left out of this refresh")).length !== 1 ||
      deferredReport.filter(row => row.includes("Include in refresh")).length !== 1)
    throw Error("Export did not distinguish deferred events");
  requireButton("Apply compared rosters (1)");
  await tick();
  if (appliedIds.join() !== "b" || button("Apply compared rosters") || includeBoxes().length !== 1 || includeBoxes()[0].checked)
    throw Error("Did not retain excluded roster");
  const afterApply = exportRows("Export event results");
  if (!afterApply.some(row => row.includes("Refreshed") && row.includes('"1","1"') && row.includes("current")) || !afterApply.some(row => row.includes("Compared")))
    throw Error("Lost refreshed or deferred event " + afterApply);
  includeBoxes()[0].click();
  await tick();
  requireButton("Apply compared rosters (1)");
  await tick();
  if (appliedIds.join() !== "b,a") throw Error("Could not apply deferred roster independently");
  appliedIds.length = 0;
  window.fetch = withDateConflict;
  root.render(<MarkedStaffingRefresh key="moved" events={events.slice(0,2)} departmentId="site" csrfToken="demo" t={s=>s} />);
  await tick();
  document.querySelector("summary").click();
  requireButton("Compare ChurchTools staffing (2)");
  await tick();
  if (!document.body.innerText.includes("Excluded from bulk updates") || exportRows("Export matching roles").length !== 2)
    throw Error("Date conflict was hidden from review");
  const dateSummary = exportRows("Export event results");
  if (!dateSummary[0].includes("2026-11-30") || !dateSummary[0].includes("Left out of this refresh") ||
      !dateSummary[1].includes("Include in refresh")) throw Error("Incorrect date conflict inclusion in event summary");
  const printedDates = printComparison();
  if (!printedDates.rows[0].cells[0].textContent.includes("2026-11-30") ||
      printedDates.rows[1].cells[0].textContent.includes("Conflicting")) throw Error("Printed date mismatch");
  const datesCsv = exportRows("Export matching roles");
  if (!datesCsv[0].endsWith('"2026-11-29","2026-11-30"') || !datesCsv[1].endsWith('"",""') ||
      datesCsv[0].split(",").length !== datesCsv[1].split(",").length) throw Error("Wrong date columns");
  requireButton("Apply compared rosters (1)");
  await tick();
  if (appliedIds.join() !== "b" || button("Apply compared rosters")) throw Error("Bulk applied date conflict");
  const movedFilter = document.querySelector("select");
  movedFilter.value = "moved";
  movedFilter.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  if (!document.body.innerText.includes("2026-11-30") || document.querySelectorAll("ol > li").length !== 1)
    throw Error("Wrong date conflict scope");
  requireButton("Apply compared rosters (1)");
  await tick();
  if (appliedIds.join() !== "b,a") throw Error("Separate date review failed");
  window.fetch = async () => Response.json({code:"roster_omitted", sourceEventId:"123", error:"Private details"}, {status:502});
  for (const revision of [undefined, "reviewed"]) {
    const message = await refreshEventStaffing("a", "site", "demo", s => s, revision).then(() => "", error => error.message);
    if (!message.includes("ChurchTools event #123") || !message.includes("Saved assignments are unchanged")
        || !message.includes("integration account") || message.includes("Private details")) throw Error("Unsafe refresh guidance");
  }
  render("omitted");
  await tick();
  requireButton("Compare ChurchTools staffing");
  await tick();
  if (!document.body.innerText.includes("ChurchTools event #123") || !document.body.innerText.includes("integration account")
      || document.body.innerText.includes("Private details")) throw Error("Missing safe roster guidance");
  window.fetch = missingRoles;
  render("missing");
  await tick();
  requireButton("Compare ChurchTools staffing");
  await tick();
  if (!document.body.innerText.includes("ChurchTools event #123")) throw Error("Missing source event");
  if (!document.body.innerText.includes("2026-11-30") || !document.body.innerText.includes("2026-11-29"))
    throw Error("Missing service date warning");
  const unclassified = printComparison();
  if (unclassified.rows.length !== 1 || !unclassified.rows[0].cells[2].textContent.includes("Positions · 2") ||
      !unclassified.textContent.includes("Missing role details (2)")) throw Error("Missing unclassified print counts");
  const missing = exportRows("Export visible roles");
  if (missing.length !== 1 || !missing[0].endsWith('"2026-11-29","2026-11-30"') || !missing[0].includes("Missing role details (2)") ||
      document.body.innerText.includes("returned no visible staffing positions"))
    throw Error("Unclassified roster treated as empty");
  window.fetch = async () => Response.json({ revision: "e".repeat(64), roles: [], sourcePositions: 2,
    savedPositions: 5, managedBefore: 4, proposedPositions: 5, reviewRequired: 0, catalog: "complete" });
  render("short");
  await tick();
  requireButton("Compare ChurchTools staffing");
  await tick();
  if (!document.body.innerText.includes("Previously imported positions: 4")) throw Error("Missing managed roster warning");
  window.fetch = async () => Response.json({ revision: "d".repeat(64), roles: [
    {role:"Pastor",category:"Team",source:0,saved:1,proposed:1,reviewReasons:{fewerSource:1}},
    {role:"Audio",category:"Team",source:2,saved:1,proposed:2}
  ], sourcePositions:2, savedPositions:2, proposedPositions:3, reviewRequired:0, catalog:"complete" });
  render("balanced");
  await tick();
  requireButton("Compare ChurchTools staffing");
  await tick();
  const shortage = document.querySelector('option[value="fewerSource"]')?.parentElement;
  if (!shortage) throw Error("Missing source shortage filter");
  shortage.value = "fewerSource";
  shortage.dispatchEvent(new Event("change", {bubbles:true}));
  await tick();
  const fewerRows = exportRows("Export visible roles");
  if (fewerRows.length !== 1 || !fewerRows[0].includes("Pastor") || !fewerRows[0].includes("Fewer positions in ChurchTools (1)"))
    throw Error("Role shortage export incorrect");
  window.fetch = async () => Response.json({sourcePositions:2, savedPositions:3, imported:1, status:"updated",
    roleShortages:[{category:"Team",role:"Pastor",count:1}]});
  requireButton("Refresh ChurchTools staffing");
  await tick();
  if (!document.body.innerText.includes("Fewer positions in ChurchTools — Team · Pastor (1)"))
    throw Error("Role shortage lost after reviewed refresh");
  window.fetch = async url => !url.endsWith("/sync/churchtools") && !url.endsWith("/staffing/comparison")
    ? Response.json({}, {status:404}) : Response.json(url.endsWith("/staffing/comparison") ? {
    revision:"a".repeat(64),roles:[],sourcePositions:1,savedPositions:1,proposedPositions:1,
    dateMismatch:{sourceDate:"2026-11-30",savedDate:"2026-11-29"}
  } : {configured:true,enabled:true,staffing:{positions:1,eventsWithPositions:1,eventsChecked:1,
    appendedEvents:[
      {id:"morning",title:"Morning service",date:"2026-11-29",time:"10:00",roles:["Video","VIDEO ","Band"],
        roleDetails:[{name:"Video",category:"Production"},{name:"VIDEO ",category:"production"},{name:"Band",category:"Music"}]},
      {id:"evening",title:"Evening service",date:"2026-11-29",time:"18:00",roles:["Band","Video"],roleDetails:[{name:"Band",category:"Music"},{name:"Video",category:"Kids"}]},
      {id:"legacy",title:"Legacy",date:"2026-11-30",time:"10:00",roles:["Sound"]}],
    movedEvents:[{id:"moved",title:"Moved worship",date:"2026-11-29",time:"10:00"}]}});
  let openedService;
  root.render(<SyncModule departmentId="site" csrfToken="demo" settingsPanel onOpenEvent={id => { openedService = id; }} />);
  await tick();
  await tick();
  if (!document.body.innerText.includes("Staffing updates held") || !document.body.innerText.includes("Moved worship"))
    throw Error("Missing held roster " + document.body.innerText.slice(0,180));
  const additions = document.querySelector(".churchtools-added-roles");
  additions.open = true;
  const roleSelect = additions.querySelector("select");
  if (!additions.querySelector("summary").textContent.includes("(6)") || !roleSelect.textContent.includes("Production · Video (2)") ||
      !roleSelect.textContent.includes("Kids · Video (1)") || !roleSelect.textContent.includes("Sound (1)") ||
      additions.querySelectorAll("li").length !== 3) throw Error("Wrong additions summary");
  roleSelect.value = [...roleSelect.options].find(option => option.textContent.includes("Production · Video")).value;
  roleSelect.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  const addedRows = additions.querySelectorAll("li");
  if (addedRows.length !== 1 || !addedRows[0].textContent.includes("Video × 2") || addedRows[0].textContent.includes("Band"))
    throw Error("Wrong additions filter");
  addedRows[0].querySelector("button").click();
  if (openedService !== "morning") throw Error("Wrong service opened");
  requireButton("Compare ChurchTools staffing");
  await tick();
  if (!document.body.innerText.includes("2026-11-30")) throw Error("Missing source date in sync settings");
  let requested;
  window.fetch = async url => {
    requested = new URL(url, location.href).searchParams;
    const roles = [{name:"Audio",category:"Kids",count:2},{name:"Audio",count:1}];
    return Response.json({lastSyncAt:"original",staffing:{reviewSlots:3,reviewRoles:roles,reviewTotal:1,
      reviewEvents:[{id:"m",date:"2026-11-29",time:"10:00",title:"Review",unmatched:3,roles}]}});
  };
  root.render(<StaffingReviewEvents departmentId="site" initial={{}} unresolved reload={async () => {}} />);
  await tick();
  document.querySelector("summary").click();
  await tick();
  if (!document.querySelector("li").textContent.includes("Kids · Audio × 2")) throw Error("Missing review team");
  const unresolvedDates = document.querySelectorAll("form input[type=date]");
  const enterReviewDate = async (input,value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
    input.dispatchEvent(new Event("change",{bubbles:true}));
    await tick();
  };
  await enterReviewDate(unresolvedDates[0],"2026-11-01");
  await enterReviewDate(unresolvedDates[1],"2026-11-30");
  document.querySelector("form button[type=submit]").click();
  await tick();
  requireButton("Kids · Audio × 2");
  await tick();
  if (requested.get("reviewThrough") !== "2026-11-30" || requested.get("reviewTeam") !== "Kids" || requested.get("reviewRole") !== "Audio" ||
      requested.get("reviewExactRole") !== "true") throw Error("Incorrect team shortcut");
  requireButton("Audio × 1");
  await tick();
  if (requested.get("reviewTeam") !== "" || !document.querySelector("input[maxlength='80']").disabled)
    throw Error("Uncategorized shortcut included other teams");
  await enterReviewDate(unresolvedDates[0],"");
  if (unresolvedDates[1].value || !unresolvedDates[1].disabled) throw Error("End date remained active after clearing");
  let unresolvedCsv;
  URL.createObjectURL = blob => { unresolvedCsv = blob.content; return "blob:unresolved"; };
  HTMLAnchorElement.prototype.click = () => {};
  requireButton("Export matching events (CSV)");
  await tick();
  if (requested.get("unresolved") !== "true" || requested.get("reviewTeam") !== "" ||
      unresolvedCsv?.split("\r\n").length !== 3) throw Error("Unresolved assignment CSV");
  root.render(<StaffingReviewEvents key="mixed" departmentId="site" lastSyncAt="original" initial={{reviewEvents:[
    {id:"m",date:"2026-11-29",time:"10:00",title:"Mixed",unmatched:1,roles:[{name:"Audio",category:"Kids",count:1}]}
  ]}} reload={async () => {}} />);
  await tick();
  document.querySelector("summary").click();
  const setSearch = (limit, value) => {
    const input = document.querySelector('input[maxlength="' + limit + '"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
    input.dispatchEvent(new Event("input",{bubbles:true}));
  };
  const [from, through] = document.querySelectorAll("form input[type=date]");
  if (!through.disabled) throw Error("End date active without start");
  await enterReviewDate(from,"2026-11-01");
  if (through.disabled || through.min !== "2026-11-01") throw Error("Invalid date limits");
  await enterReviewDate(through,"2026-11-30");
  setSearch(80," Kids ");
  setSearch(160,"Audio");
  await tick();
  document.querySelector("form button[type=submit]").click();
  await tick();
  if (requested.has("unresolved") || requested.get("reviewTeam") !== "Kids" || requested.get("reviewRole") !== "Audio")
    throw Error("Mixed roster team search");
  let exported, revision = "original";
  URL.createObjectURL = blob => { exported = blob.content; return "blob:test"; };
  HTMLAnchorElement.prototype.click = () => {};
  const batch = Array.from({length:51},(_,i) => ({id:String(i),title:"=Event "+i,date:"2026-11-30",time:"11:00",
    unmatched:2,roles:[{name:"Audio",category:"Kids",count:1}],sourceAssigneeName:"Private Volunteer"}));
  window.fetch = async url => {
    requested = new URL(url,location.href).searchParams;
    const start = (Number(requested.get("reviewPage"))-1)*50;
    return Response.json({lastSyncAt:start ? revision : "original",
      staffing:{reviewEvents:batch.slice(start,start+50),reviewTotal:51}});
  };
  document.querySelector("form button[type=submit]").click();
  await tick();
  requireButton("Export matching events (CSV)");
  await tick();
  if (requested.get("reviewDate") !== "2026-11-01" || requested.get("reviewThrough") !== "2026-11-30" ||
      requested.get("reviewPage") !== "2" || requested.get("reviewTeam") !== "Kids" || requested.get("reviewRole") !== "Audio" ||
      exported?.split("\r\n").length !== 103 || !exported.includes("'=Event 50") || exported.includes("Private Volunteer") ||
      !exported.includes('"Kids","Audio","1"')) throw Error("Multi-page staffing export");
  exported = undefined;
  revision = "changed";
  requireButton("Export matching events (CSV)");
  await tick();
  if (exported || !document.querySelector('[role="alert"]')?.textContent.includes("Refresh the results")) throw Error("Mixed sync revisions exported");
  document.body.textContent = "PASS staffing comparison";
}
check().catch(error => { document.body.textContent = String(error); });
