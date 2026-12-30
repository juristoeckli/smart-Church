import React from "react";
import { ServiceTeamReview } from "../../src/modules/churchtools-sync/ServiceTeamReview";
import "./text-download.mjs";
import { createRoot } from "react-dom/client";
import { StaffingFilterPresets } from "../../src/StaffingFilterPresets";
import { ServicesEvents } from "../../src/ServicesEvents";

const event = {
  id: "service", title: "Gottesdienst", eventDate: "2026-11-29", kind: "service",
  startTime: "10:00", endTime: "11:15", location: "ChurchTools", importedFrom: "churchtools",
  isAllDay: false, assetIds: [], timePlan: [], positions: [
    { name: "Predigt", category: "Programm", sourcePastorName: "Alex Example" },
    { name: "Audio", category: "Technik", sourceAssigneeName: "Sam Example" },
    { name: "Video", category: "Technik", sourceAssigneeName: "Jo Example" },
    { name: "E-Gitarre #2", category: "Musik", sourceAssigneeName: "Kim Example" },
    { name: "Moderation", category: "Programm", sourceAssigneeName: "Lou Example" },
  ]
};
let writes = 0;
let noteReads = 0;
let savedNote;
let memberResponse;
const local = { ...event, id: "local", eventDate: "2099-11-27", importedFrom: undefined, rosterRevision: "123.456",
  positions: [{ name: "Audio", category: "Tech" }, { name: "Audio", category: "Band" },
    { name: "Video", category: " tech ", staffingRoleId:"video", onlyAssignFromGroups:true, canClaim:true }, { name: "Mix", category: "Tech", qualificationIds: ["sound", "console", "venue", "retired"] },
    { name: "Lighting", category: "Tech", staffingRoleId:"lighting", onlyAssignFromGroups:true },
    { name: "Imported", category: "Tech", churchToolsManaged: true }] };
let membershipChecks = 0;
let availabilityChecks = 0;
let finishAvailability;
let attemptedAssignment;
let saved = { ...event, positions: [] };
window.fetch = async (url, options) => {
  if ((options?.method ?? "GET") !== "GET") {
    if (url === "/api/events/local/positions/bulk-assign") {
      attemptedAssignment = JSON.parse(options.body);
      return Response.json({ error: "The event changed. Refresh the event and review the assignment again." }, { status: 409 });
    }
    if (url === "/api/events/local/positions/1/note" && options.method === "PUT" &&
        options.headers["x-csrf-token"] === "test" && options.headers["x-department-id"] === "site") {
      const body = JSON.parse(options.body);
      if (body.rosterRevision !== local.rosterRevision) throw Error("Missing revision");
      if (body.expectedNote === "Check microphones") return Response.json({ currentNote: "Updated instructions" }, { status: 409 });
      if (body.expectedNote !== "Updated instructions") throw Error("Wrong baseline");
      savedNote = body.note.trim();
      return Response.json({ note: savedNote, saved: true });
    }
    writes++;
    if (url.endsWith("/service/staffing/reviewed") && options.method === "POST" &&
        options.headers["x-staffing-revision"] === "a".repeat(64) && options.headers["x-department-id"] === "site") {
      saved = { ...event, pastorNames: ["Summary Only"], positions: [
        // The event endpoint resolves source names and omits private sync fields.
        ...event.positions.map(({ sourcePastorName, sourceAssigneeName, ...slot }) => ({
          ...slot, assigneeName: sourcePastorName ?? sourceAssigneeName, churchToolsManaged: true,
          ...(slot.name === "Predigt" ? { sourceResponseStatus: "accepted" } : {}),
        })),
        { name: "Audio", responseStatus: "declined", sourceAssigneeName: "Declined Example" },
        { name: "Band", sourceAssigneeName: "Name hidden in ChurchTools", contactId: "private" },
        { name: "Video", sourceAssigneeName: "Assigned in ChurchTools (name unavailable)" },
        { name: "Pastor#2", assigneeName: "Dana Pastor", responseStatus: "pending" },
        { name: "Pfarrer/in(3)", sourcePastorName: "Dana Pastor", category: "Music", contactId: "dana", churchToolsManaged: true },
        ...["Welcome", "Translation", "Children", "Coffee", "Setup"].map(name => ({name, category:"Community", sourceAssigneeName:"Team " + name})),
        { name:"Welcome", sourceAssigneeName:"Name hidden in ChurchTools" },
        { name:"Coffee", sourceAssigneeName:"Declined Example", responseStatus:"declined" },
        { name:"Translation", category:"Community" }
      ] };
      return Response.json({ imported: 5, sourcePositions: 5, savedPositions: 5 });
    }
    return Response.json({}, { status: 400 });
  }
  if (url === "/api/events/local/position-notes" && memberResponse) return memberResponse();
  if (url === "/api/events/local/position-notes") return ++noteReads === 1
    ? Response.json({}, { status: 503 }) : Response.json([{ positionIndex: 1, note: savedNote ?? "Check microphones" }],
        { headers: { "x-roster-revision": local.rosterRevision } });
  if (url === "/api/events/service/position-notes") return Response.json([{ positionIndex: 0, note: "Reading" }]);
  if (url === "/api/events/local") return Response.json(local);
  if (url === "/api/events") return Response.json([local, saved,
    { ...event, title: "Empty roster", id: "empty", eventDate: "2099-11-29", startTime: "23:00", endTime: "00:15", positions: [] },
    { ...event, id: "partial", title: "Missing preacher", eventDate: "2099-11-28", positions: [...event.positions.slice(1).map((p,i)=>i===0 ? {...p, contactId:"sam", canRespond:true, churchToolsManaged:true} : p),
      { name: "Predigt", sourceAssigneeName: "Name hidden in ChurchTools", contactId: "private" },
      { name: "Predigt", sourceAssigneeName: "Declined Example", sourceResponseStatus: "declined", contactId:"sam", canRespond:true },
      { name: "Predigt" }, { name: "Predigt", sourceAssigneeName: "Assigned in ChurchTools (name unavailable)" }, { category:"Technik", name:"Audio" }] },
    { ...event, title: "Covered roster", positions: event.positions.map((p,i) => i < 2 ? {...p, sourceResponseStatus:"pending"} : i === 2 ? {...p, contactId:"alex", sourceResponseStatus:"accepted"} : p).concat({ name:"Video", category:"Technik", contactId:"second", sourceAssigneeName:"Second Example", sourceResponseStatus:"pending" }), id: "covered", eventDate: "2099-11-30" }]);
  if (url === "/api/events/service") return Response.json(saved);
  if (url.endsWith("/empty/staffing/comparison")) return Response.json({ roles: [], sourcePositions: 0, reviewRequired: 0, revision: "b".repeat(64) });
  if (url.endsWith("/service/staffing/comparison")) return Response.json({
    roles: event.positions.map(slot => ({ category: slot.category, role: slot.name, saved: saved.positions.length ? 1 : 0, source: 1, proposed: 1 })),
    sourcePositions: 5, savedPositions: saved.positions.length, proposedPositions: 5, revision: "a".repeat(64),
    imported: 0, filled: 0, contactsLinked: 0, responsesUpdated: 0, redacted: 0, reviewRequired: 0
  });
  if (url.endsWith("/volunteer-qualifications")) return Response.json([
    {id:"sound", name:"Audio basics", active:true, contactIds:[]},
    {id:"console", name:"Console", active:true, contactIds:["alex"], expirations:{alex:"2099-11-26"}},
    {id:"venue", name:"Venue", active:true, contactIds:["alex"], requiresVerification:true}
  ]);
  if (url.includes("/staffing-role-candidates?")) {
    const query = new URL(url, location.href).searchParams;
    if (query.get("eventId") !== "local" || query.get("roleIds") !== "lighting,video") return Response.json({}, {status:403});
    if (++membershipChecks === 1) return Response.json({}, {status:503});
    return Response.json({roles:[{roleId:"video", eligibleContactIds:["alex"]}, {roleId:"lighting", eligibleContactIds:[]}]});
  }
  if (url.endsWith("/staffing-availability/alex")) {
    if (++availabilityChecks === 1) return Response.json({}, {status:503});
    if (availabilityChecks === 2) return new Promise(resolve => {
      finishAvailability = () => resolve(Response.json({absent:true,overlap:true}));
    });
    return Response.json({absent:false,overlap:false});
  }
  if (url.endsWith("/staffing-roles")) return Response.json({ roles: [] });
  if (url.includes("song-categories")) return Response.json({ categories: [] });
  if (url.includes("song-sources")) return Response.json({ sources: [] });
  if (url.includes("song-marks")) return Response.json({ songIds: [] });
  return Response.json([]);
};
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
async function waitFor(find) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const result = find();
    if (result) return result;
    await tick();
  }
  throw Error("Missing " + find + " " + document.body.innerText.slice(-200));
}
async function check() {
  const root = createRoot(document.getElementById("root"));
  root.render(<ServicesEvents accountId="manager" departmentId="site"
    departmentLocation="Hall" departmentTimeZone="Europe/Zurich" contacts={[{id:"alex", firstName:"Alex", lastName:"Test"},{id:"second", firstName:"Second",lastName:"Operator"}]} canManage canEmailStaff canViewChurchToolsAttachments
    csrfToken="test" onNotice={() => {}} linkedEventNavigation={{ id: event.id, requestId: 1 }} onLinkedEventHandled={() => {}} />);
  const button = label => [...document.querySelectorAll("button")].find(el => el.textContent.includes(label));
  const initial = await waitFor(() => button("Compare ChurchTools staffing"));
  if (document.getElementById("event-role-row-0")) throw Error("Expected empty imported roster");
  const emptyRoles = document.getElementById("event-detail-roles").closest("section");
  const facts = document.getElementById("event-detail-facts");
  if (!emptyRoles.innerText.includes("No ChurchTools positions are visible") || !emptyRoles.contains(initial) ||
      !facts || !(emptyRoles.compareDocumentPosition(facts) & Node.DOCUMENT_POSITION_FOLLOWING))
    throw Error("Empty roster and comparison must precede event reporting");
  initial.click();
  await waitFor(() => document.querySelector(".staffing-role-gap"));
  const roleSearch = emptyRoles.querySelector(".staffing-role-search");
  function searchRoles(value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(roleSearch, value);
    roleSearch.dispatchEvent(new Event("input", {bubbles:true}));
  }
  searchRoles("  AUDIO   technik ");
  await waitFor(() => emptyRoles.querySelectorAll("tbody tr").length === 1);
  if (!emptyRoles.querySelector("tbody").innerText.includes("Audio") || emptyRoles.querySelector("tfoot") ||
      !emptyRoles.innerText.includes("Refresh applies to the whole event")) throw Error("Filtered comparison scope");
  const originalCreate = URL.createObjectURL, originalClick = HTMLAnchorElement.prototype.click;
  let comparisonCsv;
  try {
    URL.createObjectURL = blob => { comparisonCsv = blob.content; return "blob:test"; };
    HTMLAnchorElement.prototype.click = () => {};
    const originalOpen = window.open;
    const report = document.implementation.createHTMLDocument();
    try {
      window.open = () => ({ document: report, focus() {}, print() {} });
      button("Print visible roles").click();
      if (!report.body.textContent.includes("Audio") || report.body.textContent.includes("Video"))
        throw Error("Unfiltered comparison print");
    } finally { window.open = originalOpen; }
    button("Export visible roles").click();
    if (!comparisonCsv.includes("Audio") || comparisonCsv.includes("Video")) throw Error("Unfiltered comparison CSV");
  } finally {
    URL.createObjectURL = originalCreate;
    HTMLAnchorElement.prototype.click = originalClick;
  }
  searchRoles("missing");
  await waitFor(() => emptyRoles.innerText.includes("No matching roles."));
  searchRoles("");
  await waitFor(() => emptyRoles.querySelectorAll("tbody tr").length === 5 && emptyRoles.querySelector("tfoot"));
  if (writes || button("Open position #1")) throw Error("Comparison claimed an unsaved position");
  button("Refresh ChurchTools staffing").click();
  await waitFor(() => document.getElementById("event-role-row-4"));
  const compare = await waitFor(() => button("Compare ChurchTools staffing"));
  const note = await waitFor(() => document.querySelector(".event-staff-note"));
  const factsPanel = document.getElementById("event-detail-facts");
  factsPanel.open = true;
  await waitFor(() => factsPanel.textContent.includes("Event fact definitions are unavailable.") &&
    factsPanel.textContent.includes("Event facts are unavailable."));
  if (!document.getElementById("event-role-row-4")) throw Error("Malformed facts removed staffing");
  factsPanel.open = false;
  await tick();
  const originalFactsFetch = window.fetch;
  const originalConfirm = window.confirm;
  window.fetch = async (url, ...args) => String(url).includes("recorded-fact")
    ? Response.json({ facts:{ visitors:4 }, editable:true, definitions:[], periods:[] })
    : originalFactsFetch(url, ...args);
  factsPanel.open = true;
  const visitorsField = await waitFor(() => factsPanel.querySelector('input[type="number"]'));
  const editVisitors = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(visitorsField, value);
    visitorsField.dispatchEvent(new Event("input", { bubbles:true }));
  };
  editVisitors("19");
  await waitFor(() => factsPanel.querySelector(".facts-draft-status"));
  const canUnload = () => window.dispatchEvent(new Event("beforeunload", { cancelable:true }));
  if (canUnload()) throw Error("Unsaved facts allowed unload");
  let attempts = 0;
  window.confirm = () => { attempts++; return false; };
  const modal = factsPanel.closest(".event-details-modal");
  window.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape" }));
  modal.parentElement.dispatchEvent(new MouseEvent("mousedown", { bubbles:true }));
  modal.querySelector("button[aria-label]").click();
  await tick();
  if (attempts !== 3 || !visitorsField.isConnected || visitorsField.value !== "19")
    throw Error("Dismissal lost draft or skipped confirmation " + attempts);
  editVisitors("4");
  await tick();
  if (!canUnload()) throw Error("Reverted facts blocked unload");
  window.confirm = originalConfirm;
  window.fetch = originalFactsFetch;
  factsPanel.open = false;
  if (!note.innerText.includes("Reading") || document.querySelector(".event-staff-notes textarea"))
    throw Error("Imported staff note missing or editable");
  const roster = event.positions.map((slot, index) => {
    const row = document.getElementById("event-role-row-" + index);
    if (!row?.innerText.includes(slot.name) || !row.innerText.includes(slot.sourcePastorName ?? slot.sourceAssigneeName))
      throw Error("Missing imported assignment " + slot.name + " " + row?.innerText);
    return row;
  });
  const header = document.querySelector(".event-details-grid");
  if (header.querySelectorAll(".event-team-highlight button").length !== 4 || /Declined Example|Name hidden|unavailable|private/.test(header.innerText))
    throw Error("Unavailable or declined duty in header");
  if (!header.innerText.includes("Alex Example") || header.querySelectorAll(".event-team-highlight").length !== 4)
    throw Error("Missing service header assignments " + header.innerText);
  const other = header.querySelector(".event-other-assignments");
  if (!other || other.querySelectorAll("button").length !== 5 || !other.innerText.includes("Community · Welcome #11") ||
      other.innerText.includes("Team Setup") || !other.innerText.includes("More assignments (1)"))
    throw Error("Missing or private custom role " + other?.innerText);
  other.querySelector("summary").click();
  const setup = other.querySelector("details button");
  if (!setup.innerText.includes("Team Setup")) throw Error("Wrong overflow role");
  setup.click();
  if (document.activeElement.id !== "event-role-row-14") throw Error("Custom position jump lost roster order");
  const contactReview = document.querySelector(".imported-contact-review");
  contactReview.open = true;
  const audioLink = [...contactReview.querySelectorAll("button")].find(button => button.textContent.includes("Technik · Audio · #2"));
  if (!audioLink || /Example|Dana|private|#7\b|#8\b/.test(contactReview.textContent)) throw Error("Incorrect contact review");
  audioLink.click();
  if (document.activeElement.id !== "event-role-row-1") throw Error("Wrong imported contact duty");
  const followUp = document.querySelector(".event-staffing-follow-up");
  followUp.open = true;
  if (followUp.querySelector(".follow-up-assign")) throw Error("Imported roster offered assignment");
  if (followUp.querySelectorAll("[data-status] button").length !== 7 || /Example|Dana|private/.test(followUp.innerText))
    throw Error("Incorrect follow-up or leaked names " + followUp.innerText);
  for (const [status, index] of [["unfilled",17],["declined",5],["awaiting",8],["concealed",6],["unresolved",7]]) {
    const target = followUp.querySelector('[data-status="' + status + '"] button');
    target.click();
    if (document.activeElement.id !== "event-role-row-" + index) throw Error("Wrong follow-up for " + status);
  }
  const exportDuties = panel => {
    let content;
    const create = URL.createObjectURL;
    const click = HTMLAnchorElement.prototype.click;
    try {
      URL.createObjectURL = blob => { content = blob.content; return "blob:test"; };
      HTMLAnchorElement.prototype.click = function () {
        if (!this.download.startsWith("staffing-follow-up-")) throw Error("Wrong follow-up filename");
      };
      panel.querySelector(".export-follow-up").click();
      return content.split("\r\n");
    } finally {
      URL.createObjectURL = create;
      HTMLAnchorElement.prototype.click = click;
    }
  };
  const unavailable = followUp.querySelector(".follow-up-scope");
  unavailable.value = "unknown";
  unavailable.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  if (followUp.querySelectorAll("[data-status]").length !== 2 ||
      !followUp.querySelector('[data-status="concealed"]') || !followUp.querySelector('[data-status="unresolved"]') ||
      /Example|Dana|private/.test(followUp.innerText)) throw Error("Incorrect unavailable-name filter");
  const hiddenRows = exportDuties(followUp);
  if (hiddenRows.length !== 4 || !hiddenRows.some(line => line.includes(',"16",')) || /Dana|Example|private/.test(hiddenRows.join("")) ||
      !hiddenRows.some(line => line.includes(',"7",')) || !hiddenRows.some(line => line.includes(',"8",')))
    throw Error("Wrong hidden roster export");
  for (const [status, slots] of [["unresolved", [8]], ["concealed", [7, 16]]]) {
    unavailable.value = status;
    unavailable.dispatchEvent(new Event("change", { bubbles:true }));
    await tick();
    const rows = exportDuties(followUp);
    if (followUp.querySelectorAll("[data-status]").length !== 1 ||
        followUp.querySelector("[data-status]")?.dataset.status !== status ||
        rows.length !== slots.length + 1 || slots.some(slot => !rows.some(row => row.includes(',"' + slot + '",'))) ||
        /Dana|Example|private/.test(rows.join(""))) throw Error("Incorrect follow-up export for " + status);
  }
  const speakers = [...header.querySelectorAll(".event-speakers button")];
  if (!header.innerText.includes("Summary Only") || speakers.length !== 3 ||
      speakers.some(el => el.textContent.includes("Summary Only"))) throw Error("Wrong speaker summary");
  if (!speakers.some(el => el.innerText.includes("Alex Example") && el.innerText.includes("Accepted"))) throw Error("Missing source acceptance in speaker summary");
  const secondPastor = speakers.find(el => el.innerText.includes("Music · Pfarrer/in(3) #10"));
  if (!secondPastor || !secondPastor.innerText.includes("Dana Pastor")) throw Error("Missing second pastor assignment");
  if (secondPastor.textContent.includes("Awaiting response") ||
      document.getElementById("event-role-row-9").textContent.includes("Awaiting response") ||
      !document.getElementById("event-role-row-8").textContent.includes("Awaiting response"))
    throw Error("Missing ChurchTools response confused with a pending request");
  secondPastor.click();
  if (document.activeElement.id !== "event-role-row-9") throw Error("Wrong second pastor target");
  for (const [name, index] of [["Alex Example", 0], ["Dana Pastor", 8]]) {
    const shortcut = speakers.find(el => el.innerText.includes(name));
    if (!shortcut) throw Error("Missing speaker link " + name);
    shortcut.click();
    if (document.activeElement.id !== "event-role-row-" + index) throw Error("Wrong speaker role " + name);
  }
  for (const [index, slot] of event.positions.entries()) {
    if (!index) continue;
    const shortcut = [...header.querySelectorAll(".event-team-highlight button")].find(el => el.innerText.includes(slot.sourceAssigneeName));
    if (!shortcut) throw Error("Missing header assignment " + slot.name);
    shortcut.click();
    if (document.activeElement !== roster[index]) throw Error("Wrong role target " + slot.name);
  }
  compare.click();
  const jump = await waitFor(() => button("Open position #1"));
  jump.focus();
  jump.click();
  await tick();
  if (document.activeElement !== roster[0]) throw Error("Pastor position did not receive focus");
  const escape = () => document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
  escape();
  await tick();
  if (document.activeElement !== jump || !jump.isConnected) throw Error("Escape did not return to comparison");
  escape();
  await tick();
  if (jump.isConnected || writes !== 1) throw Error("Dialog remained open or inspection wrote data");
  (await waitFor(() => [...document.querySelectorAll("button")].find(el => el.textContent === "List"))).click();
  const filter = await waitFor(() => document.querySelector('option[value="missingAudio"]')?.parentElement);
  // The fixture returns an invalid history envelope. Assignment must stay usable.
  const bulk = await waitFor(() => document.querySelector(".event-position-list") &&
    document.querySelector(".event-row-disclosure .event-bulk-role-assignment"));
  bulk.closest("details").open = true;
  const bulkRoles = bulk.querySelectorAll("fieldset input[type=checkbox]");
  if (bulkRoles.length !== 5 || !bulkRoles[0].closest("label").textContent.includes("Tech · Audio · #1") ||
      !bulkRoles[1].closest("label").textContent.includes("Band · Audio · #2")) throw Error("Ambiguous bulk role labels");
  bulkRoles[1].click();
  await tick();
  const volunteer = bulk.querySelector('option[value="alex"]').parentElement.closest("select");
  volunteer.value = "alex";
  volunteer.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(() => bulk.innerText.includes("Try again"));
  await waitFor(() => bulk.innerText.includes("Could not check volunteer availability"));
  const recheck = bulk.querySelector(".recheck-availability");
  recheck.click();
  await waitFor(() => finishAvailability && recheck.disabled);
  if (!bulk.querySelector("button[type=submit]").disabled) throw Error("Assignment enabled while checking");
  finishAvailability();
  await waitFor(() => bulk.innerText.includes("Unavailable at this event") && bulk.innerText.includes("Another duty overlaps"));
  recheck.click();
  await waitFor(() => bulk.innerText.includes("No absence or overlap found"));
  if (!bulkRoles[1].checked || volunteer.value !== "alex" || bulk.innerText.includes("Another duty overlaps"))
    throw Error("Recheck lost selected duties or retained previous warnings");
  const teamToggle = bulk.querySelector(".bulk-team-toggle");
  const retryGroups = await waitFor(() => [...bulk.querySelectorAll("button")].find(el => el.textContent === "Retry"));
  if (!bulkRoles[2].disabled || !bulkRoles[4].disabled || bulkRoles[0].disabled || !bulkRoles[1].checked)
    throw Error("Failed group check affected unrelated duties or allowed unchecked membership");
  if (!bulkRoles[4].closest("label").innerText.includes("Could not check linked group membership"))
    throw Error("Unavailable group check presented as non-membership");
  retryGroups.click();
  await waitFor(() => !teamToggle.disabled && !bulkRoles[2].disabled);
  const blocked = bulkRoles[3].closest("label").innerText;
  if (!["Audio basics · Missing qualification", "Console · Expired before event", "Venue · Verification required", "Qualification unavailable"]
      .every(text => blocked.includes(text)) || !bulkRoles[4].closest("label").innerText.includes("Linked group membership required") ||
      bulkRoles[2].closest("label").innerText.includes("membership")) throw Error("Incorrect role eligibility reasons " + blocked);
  if (!teamToggle.innerText.includes("Tech (0/4)") || !bulkRoles[3].disabled || !bulkRoles[4].disabled) throw Error("Missing bulk team qualification guard");
  teamToggle.click();
  await tick();
  if (!bulkRoles[0].checked || !bulkRoles[1].checked || !bulkRoles[2].checked || bulkRoles[3].checked || bulkRoles[4].checked ||
      !teamToggle.innerText.includes("Clear team")) throw Error("Bulk team scope or qualification mismatch");
  teamToggle.click();
  await tick();
  if (bulkRoles[0].checked || !bulkRoles[1].checked || bulkRoles[2].checked) throw Error("Cleared another team");
  const request = await waitFor(() => bulk.querySelector("button[type=submit]:not(:disabled)"));
  request.click();
  await waitFor(() => bulk.innerText.includes("The event changed."));
  if (attemptedAssignment.rosterRevision !== local.rosterRevision || attemptedAssignment.assignments.length !== 1 ||
      attemptedAssignment.assignments[0].positionIndex !== 1) throw Error("Lost the selected bulk role or version");
  attemptedAssignment = undefined;
  const listSpeaker = await waitFor(() => [...document.querySelectorAll(".event-list-speakers button")].find(el =>
    el.closest("tr")?.innerText.includes("Covered roster") && el.innerText.includes("Alex Example")));
  const coveredDuties = [...listSpeaker.closest("tr").querySelectorAll(".event-position-row")];
  const partialRoster = [...document.querySelectorAll(".event-clickable-row")].find(row => row.textContent.includes("Missing preacher"));
  if (!coveredDuties.some(row => row.textContent.includes("Audio") && row.textContent.includes("Awaiting response")) ||
      !coveredDuties.some(row => row.textContent.includes("Video") && row.textContent.includes("Accepted")) ||
      !partialRoster.querySelector(".event-row-disclosure summary").textContent.includes("6/9") ||
      ![...partialRoster.querySelectorAll(".event-position-row")].some(row => row.textContent.includes("Declined Example") &&
        row.textContent.includes("· Declined")))
    throw Error("Imported assignment response or coverage mismatch");
  listSpeaker.click();
  await waitFor(() => document.activeElement.id === "event-role-row-0");
  if (!document.activeElement.innerText.includes("Predigt") || writes !== 1) throw Error("Incorrect preacher shortcut");
  escape();
  await tick();
  if (document.getElementById("event-role-row-0")) throw Error("Speaker shortcut did not close");
  for (const [role, total] of [["missingPastor", 3], ["missingPreacher", 2], ["missingPreaching", 2]]) {
    filter.value = role;
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    if (!button("Mark visible events (" + total + ")")) throw Error("Incorrect " + role + " count");
  }
  for (const team of ["Audio","Video","Music","Moderation"]) {
    filter.value = "missing" + team;
    filter.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    if (!button("Mark visible events (1)")) throw Error("Expected one gap for " + team + document.body.innerText.slice(-160));
  }
  let csv = "";
  URL.createObjectURL = blob => { csv = blob.content; return "blob:mock"; };
  HTMLAnchorElement.prototype.click = () => {};
  filter.value = "claimable";
  filter.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  const openSlots = document.querySelectorAll(".event-clickable-row .event-position-row");
  if(openSlots.length!==1 || !openSlots[0].textContent.includes("Video") ||
    !openSlots[0].querySelector('button[aria-label*="Video"]') || !openSlots[0].closest("details")?.open)
    throw Error("Wrong claimable list "+[...openSlots].map(el=>el.textContent));
  filter.value = "myAssigned";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  button("Export my duties").click();
  if(!csv.includes("Missing preacher") || !csv.includes("Audio") || !csv.includes("Assigned") ||
    /Video|Covered roster|Empty roster|Moderation/.test(csv)) throw Error("Wrong personal assigned scope "+csv);
  csv="";
  filter.value = "myDeclined";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  button("Export my duties").click();
  if(!csv.includes("Missing preacher") || !csv.includes("Predigt") || !csv.includes("Declined") ||
    /Video|Covered roster|Audio|Moderation/.test(csv) || !button("Active duties (.ics)").disabled)
    throw Error("Wrong personal declined scope "+csv);
  csv="";
  filter.value = "coverTeam";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const cover = document.querySelector(".service-team-review");
  cover.open = true;
  cover.querySelector("button").click();
  if (!csv.includes("Technik · Audio · #9") || !csv.includes("Predigt · #6") || !csv.includes("Predigt · #7") ||
      /Example|Empty roster|Name hidden|unavailable|Covered roster/.test(csv)) throw Error("Cover scope " + csv);
  const coverReason = cover.querySelector("select");
  coverReason.value = "declined";
  coverReason.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  cover.querySelector("button").click();
  if (!csv.includes("Predigt · #6") || /Audio|#7/.test(csv)) throw Error("Declined cover scope " + csv);
  filter.value = "partialTeam";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const partialReview = document.querySelector(".service-team-review");
  partialReview.open = true;
  partialReview.querySelector("button").click();
  if (partialReview.querySelectorAll("li").length !== 1 || partialReview.querySelectorAll(".team-review-position").length !== 1 ||
      !csv.includes("Technik · Audio · #9") || !csv.includes("Missing preacher") || /Example|Covered roster|Empty roster/.test(csv))
    throw Error("Wrong partially staffed team " + csv.slice(-220));
  filter.value = "sourceNameOnly";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  button("Export staffing").click();
  if (!csv.includes("Alex Example") || !csv.includes("Sam Example") || !csv.includes("Jo Example") ||
      /Name hidden in ChurchTools|Assigned in ChurchTools|Empty roster/.test(csv))
    throw Error("Incorrect named ChurchTools filter " + csv.slice(-240));
  filter.value = "missingPreacher";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const preacherReview = document.querySelector(".service-team-review");
  preacherReview.open = true;
  const reasonFilter = preacherReview.querySelector("select");
  reasonFilter.value = "declined";
  reasonFilter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  preacherReview.querySelector("button").click();
  if (preacherReview.querySelectorAll("li").length !== 1 || preacherReview.querySelector("fieldset") ||
      !csv.includes('"Missing preacher","Preacher"') || csv.includes("Empty roster") || csv.includes("Example"))
    throw Error("Incorrect preacher-only reason export " + csv);
  if (!csv.includes("Preacher (Declined)") || !csv.includes("Predigt · #6") ||
      /Name hidden|Name unavailable|Vacant|#5|#7|#8/.test(csv))
    throw Error("Unrelated positions or reasons in filtered export " + csv);
  const declinedLinks = preacherReview.querySelectorAll(".team-review-position");
  if (declinedLinks.length !== 1 || !declinedLinks[0].innerText.includes("#6")) throw Error("Wrong declined role link");
  declinedLinks[0].click();
  await waitFor(() => document.activeElement.id === "event-role-row-5");
  escape();
  await tick();
  filter.value = "pendingTeam";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const pendingSummary = document.querySelector(".service-team-review");
  pendingSummary.open = true;
  if (pendingSummary.querySelectorAll(".team-review-position").length !== 2 ||
      pendingSummary.querySelector(".team-review-position").innerText.includes("Example")) throw Error("Pending role shortcuts");
  pendingSummary.querySelector("button").click();
  if (pendingSummary.querySelectorAll("li").length !== 1 || !csv.includes("Covered roster") ||
      !csv.includes("Pastor or preacher, Audio") || csv.includes("Example") || csv.includes("Music") ||
      !csv.includes("Predigt · #1") || !csv.includes("Audio · #2") || !csv.includes("Awaiting confirmation")) throw Error("Wrong pending team review " + csv);
  filter.value = "pendingAudio";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const audioRequests = document.querySelector(".service-team-review");
  audioRequests.open = true;
  audioRequests.querySelector("button").click();
  if (audioRequests.querySelectorAll(".team-review-position").length !== 1 ||
      !csv.includes("Audio · #2") || csv.includes("Predigt") || csv.includes("Video ·"))
    throw Error("Audio requests must isolate audio positions in review and export " + csv);
  filter.value = "pendingMixed";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const mixedReview = document.querySelector(".service-team-review");
  mixedReview.open = true;
  mixedReview.querySelector("button").click();
  if (mixedReview.querySelectorAll(".team-review-position").length !== 1 ||
      !mixedReview.querySelector(".team-review-position").textContent.includes("Video · #6") ||
      !csv.includes("Covered roster") || !csv.includes("Video · #6") || /Example|#3|Audio|Predigt/.test(csv))
    throw Error("Wrong outstanding team requests " + csv);
  const beforeReviewPrint = window.open;
  const printReview = (expectedRows = 1) => {
    const report = document.implementation.createHTMLDocument();
    let printed = false;
    window.open = () => ({ document:report, focus() {}, print() { printed = true; } });
    try { button("Print team review").click(); } finally { window.open = beforeReviewPrint; }
    if (!printed || report.querySelectorAll("tbody tr").length !== expectedRows) throw Error("Wrong printed team count");
    return report.body.textContent;
  };
  window.open = () => null;
  try { button("Print team review").click(); } finally { window.open = beforeReviewPrint; }
  await tick();
  if (!mixedReview.querySelector('[role="alert"]')) throw Error("Blocked print missing feedback");
  const outstandingPrint = printReview();
  await tick();
  if (mixedReview.querySelector('[role="alert"]') || !outstandingPrint.includes("Video · #6") ||
      /Example|#3|Audio|Predigt/.test(outstandingPrint)) throw Error("Outstanding request print included unrelated duties");
  if (pendingSummary.querySelector(".team-review-email")) throw Error("Unlinked duties offered mail");
  const draftAction = mixedReview.querySelector(".team-review-email");
  if (!draftAction?.textContent.includes("(1)")) throw Error("Missing pending draft");
  draftAction.click();
  const pendingRecipients = await waitFor(() => document.querySelector(".event-staff-email-recipients"));
  if (!pendingRecipients.textContent.includes("Second Operator") || pendingRecipients.textContent.includes("Alex Test"))
    throw Error("Wrong pending email recipients");
  escape();
  await tick();
  filter.value = "pendingPreacher";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const preachingReview = document.querySelector(".service-team-review");
  preachingReview.open = true;
  if (!preachingReview.querySelector("summary").textContent.includes("Preacher") ||
      preachingReview.querySelectorAll(".team-review-position").length !== 1) throw Error("Incorrect pending preacher review");
  preachingReview.querySelector("button").click();
  if (!csv.includes("Predigt · #1") || !csv.includes("Awaiting confirmation") || /Audio|Example/.test(csv))
    throw Error("Incorrect pending preacher CSV " + csv);
  const originalTab = document.querySelector(".filter-tab-active");
  [...document.querySelectorAll(".filter-tab")].find(el=>el.textContent==="Date range").click();
  const rangeGroup = await waitFor(()=>document.querySelector('[role="group"][aria-label="Date range"]'));
  const move = async label => {
    [...rangeGroup.querySelectorAll("button")].find(el=>el.textContent===label).click();
    await tick();
    if (filter.value!=="pendingPreacher") throw Error("Date navigation cleared staffing filter");
    return [...rangeGroup.querySelectorAll('input[type="date"]')].map(input=>input.valueAsNumber);
  };
  const sunday = await move("Upcoming Sunday");
  const later = await move("One week later");
  if (sunday[0]!==sunday[1] || later[0]-sunday[0]!==7*86400000 || later[1]!==later[0]) throw Error("Wrong Sunday navigation");
  const cycle = await move("Next 28 days");
  const previous = await move("Previous range");
  if (cycle[0]-previous[1]!==86400000 || cycle[0]-previous[0]!==28*86400000) throw Error("Non-adjacent periods");
  originalTab.click();
  await tick();
  filter.value = "missingAnyTeam";
  filter.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  const review = document.querySelector(".service-team-review");
  if (review?.querySelectorAll("li").length !== 2 || !review.textContent.includes("Pastor or preacher (2)") ||
      !review.textContent.includes("Audio (1)")) throw Error("Wrong team counts");
  review.open = true;
  const reasons = "Pastor or preacher (Name hidden, Declined, Vacant, Name unavailable)";
  if (!review.innerText.includes(reasons) || !review.innerText.includes("Audio (No matching role)"))
    throw Error("Missing or misleading staffing reasons " + review.innerText);
  review.querySelector("button").click();
  if (!csv.includes('"Missing preacher","Pastor or preacher"') || !csv.includes(reasons) || csv.includes("private") || csv.includes("Example") || csv.split("\r\n").length !== 3)
    throw Error("Combined review leaked names or reported wrong teams " + csv);
  const teamFilter = name => [...review.querySelectorAll("fieldset label")].find(label => label.textContent === name).querySelector("input");
  teamFilter("Pastor or preacher").click();
  teamFilter("Audio").click();
  await tick();
  button("Teams without visible assignments (CSV)").click();
  if (review.querySelectorAll("li").length !== 1 || !csv.includes("Empty roster") || csv.includes("Missing preacher") ||
      csv.includes("Music") || !csv.includes("Pastor or preacher, Audio") || !button("Mark matching services (1)") ||
      !review.querySelector("option[value=hidden]").disabled) throw Error("Combined team review scope " + csv);
  const combinedPrint = printReview();
  if (!combinedPrint.includes("Empty roster") || !combinedPrint.includes("Pastor or preacher, Audio") ||
      /Music|Example|Missing preacher/.test(combinedPrint)) throw Error("Team print ignored intersection");
  teamFilter("Match at least one selected team").click();
  await tick();
  button("Teams without visible assignments (CSV)").click();
  const anyPrint = printReview(2);
  if (review.querySelectorAll("li").length !== 2 || !csv.includes("Missing preacher") ||
      !csv.includes("Empty roster") || /Music|Example/.test(csv) || !button("Mark matching services (2)") ||
      review.querySelector("option[value=hidden]").disabled || !anyPrint.includes("Missing preacher") ||
      !anyPrint.includes("Empty roster")) throw Error("Any-team review scope " + csv);
  button("Clear team filters").click();
  await tick();
  const reason = review.querySelector("select");
  reason.value = "hidden";
  reason.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  review.querySelector("button").click();
  if (review.querySelectorAll("li").length !== 1 || csv.includes("Empty roster") || !csv.includes("Missing preacher"))
    throw Error("Reason filter did not scope report");
  button("Mark matching services (1)").click();
  await tick();
  if (!button("Unmark visible events (1)") || !button("Mark matching services (0)").disabled)
    throw Error("Reason filter marked unrelated services");
  button("Unmark visible events (1)").click();
  await tick();
  filter.value = "missingModeration";
  filter.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  button("Export staffing").click();
  if (!csv.includes("Empty roster") || !csv.includes("No saved positions") || !csv.includes('"","2099-11-30","00:15"') || !csv.includes("without a visible host") ||
      csv.includes("Covered roster")) throw Error("Empty service missing in export " + csv.slice(-150));
  let printed = "";
  window.open = () => ({ document: { open() {}, write(html) { printed += html; }, close() {}, getElementById() { return null; } } });
  button("Print staffing").click();
  if (!printed.includes("Empty roster") || !printed.includes("23:00–00:15 (+1)") || !printed.includes("No saved positions") ||
      !printed.includes("without a visible host") || printed.includes("Covered roster")) throw Error("Incorrect printed roster");
  button("Roster matrix").click();
  const matrix = await waitFor(() => document.querySelector(".staffing-roster-matrix"));
  if (!matrix.innerText.includes("Empty roster") || matrix.innerText.includes("Covered roster") ||
      !matrix.innerText.includes("without a visible host (1)")) throw Error("Matrix lost missing host review");
  for (const compact of [false, true]) {
    if (compact) {
      matrix.querySelector(".staffing-roster-tools label:last-child input").click();
      await tick();
    }
    printed = "";
    button("Print matrix").click();
    if (!printed.includes("Empty roster") || !printed.includes("without a visible host") || printed.includes("Covered roster"))
      throw Error("Matrix print dropped review row " + compact);
    csv = "";
    button("Export matrix").click();
    if (!csv.includes("Empty roster") || !csv.includes("without a visible host") || csv.includes("Covered roster"))
      throw Error("Matrix dropped review row " + compact);
  }
  filter.value = "missingAnyTeam";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  const splitColumns = [...matrix.querySelectorAll("label")].find(el=>el.textContent.trim()==="One column per role").querySelector("input");
  splitColumns.click();
  await tick();
  const dateStatus = matrix.querySelector(".roster-role-status");
  const scopeDates = async status => {
    dateStatus.value = status;
    dateStatus.dispatchEvent(new Event("change",{bubbles:true}));
    await tick();
  };
  await scopeDates("Declined");
  if (!button("Mark visible events (1)") || matrix.querySelector(".staffing-roster-table").textContent.includes("Empty roster"))
    throw Error("Mark count ignored declined date filter");
  button("Mark visible events (1)").click();
  await tick();
  button("Clear role columns").click();
  await tick();
  [...matrix.querySelectorAll(".roster-role-columns label")].find(label=>label.textContent.includes("Audio")).querySelector("input").click();
  await tick();
  await scopeDates("Missing");
  if (button("Unmark visible events") || !document.querySelector(".event-outside-selection")?.textContent.includes("Missing preacher"))
    throw Error("Filtered mark not preserved outside matrix");
  button("Mark only visible events (1)").click();
  await tick();
  if (document.querySelector(".event-outside-selection") || !button("Unmark visible events (1)"))
    throw Error("Replacement left hidden events marked");
  csv = "";
  document.querySelector(".marked-roster-report button").click();
  if (!csv.includes("Empty roster") || csv.includes("Missing preacher")) throw Error("Replacement selected unrelated dates");
  await scopeDates("");
  button("Unmark visible events (1)").click();
  await tick();
  splitColumns.click();
  filter.value = "missingModeration";
  filter.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  button("Mark visible events (1)").click();
  await tick();
  csv = "";
  document.querySelector(".marked-roster-report button").click();
  if (!csv.includes("Empty roster") || csv.includes("Covered roster")) throw Error("Incorrect marked CSV");
  const compareMarked = await waitFor(() => button("Compare ChurchTools staffing (1)"));
  compareMarked.click();
  await waitFor(() => document.querySelector('option[value="empty"]'));
  if (writes !== 1) throw Error("Review changed roster");
  const openLocal = requestId => root.render(<ServicesEvents key="local" accountId="manager" departmentId="site" contacts={[]} canManage
    departmentLocation="Hall" departmentTimeZone="Europe/Zurich" csrfToken="test" onNotice={() => {}}
    linkedEventNavigation={{ id: local.id, requestId }} onLinkedEventHandled={() => {}} />);
  openLocal(2);
  const retry = await waitFor(() => button("Retry loading notes"));
  if (document.querySelector(".event-staff-notes textarea")) throw Error("Failed load offered blank editor");
  retry.click();
  let editor = await waitFor(() => document.querySelectorAll(".event-staff-note")[1]);
  let field = editor.querySelector("textarea");
  const openNote = await waitFor(() => document.querySelector("#event-role-row-1 .staff-note-jump"));
  if (!openNote.innerText.includes("Open staff note") ||
      !document.querySelector("#event-role-row-0 .staff-note-jump")?.innerText.includes("Add staff note"))
    throw Error("Saved and blank role notes need distinct actions");
  openNote.click();
  if (document.activeElement !== field) throw Error("Wrong Audio editor");
  editor.querySelector(".button-quiet").click();
  if (document.activeElement.id !== "event-role-row-1") throw Error("Wrong Audio return position");
  let save = editor.querySelector("button");
  if (!editor.innerText.includes("#2 · Band · Audio") || field.value !== "Check microphones" || !save.disabled)
    throw Error("Incorrect role note after retry");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, "Test speakers");
  field.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  escape();
  await tick();
  if (field.isConnected) throw Error("Escape did not close role editor");
  openLocal(4);
  await waitFor(() => document.body.innerText.includes("Unsaved role notes restored"));
  editor = document.querySelectorAll(".event-staff-note")[1];
  field = editor.querySelector("textarea");
  save = editor.querySelector("button");
  if (field.value !== "Test speakers" || savedNote || !editor.querySelector(".discard-role-note"))
    throw Error("Reopening changed draft or saved automatically");
  save.click();
  const keep = await waitFor(() => button("Keep my draft"));
  if (!editor.innerText.includes("Updated instructions") || field.value !== "Test speakers" || !save.disabled || savedNote)
    throw Error("Conflict lost draft or allowed silent overwrite");
  keep.click();
  await tick();
  if (savedNote) throw Error("Keeping draft wrote changes");
  save.click();
  await waitFor(() => document.querySelector(".event-staff-notes [role=status]"));
  if (savedNote !== "Test speakers" || !save.disabled || writes !== 1) throw Error("Incorrect note save");
  function editNote(value) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  }
  editNote("Discard this");
  await tick();
  editor.querySelector(".discard-role-note").click();
  await tick();
  if (field.value !== savedNote || !save.disabled) throw Error("Discard failed to restore saved text");
  editNote("Previous roster draft");
  await tick();
  escape();
  await tick();
  local.rosterRevision = "456.789";
  openLocal(5);
  await waitFor(() => document.body.innerText.includes("roster changed before staff notes loaded"));
  if (document.querySelector(".event-staff-note textarea")) throw Error("Old draft attached to a different roster");
  memberResponse = () => Response.json([{ positionIndex: 1, roleName: "Audio", category: "Band", note: "Member note" }]);
  root.render(<ServicesEvents key="member" accountId="member" departmentId="site" contacts={[]} canManage={false}
    departmentLocation="Hall" departmentTimeZone="Europe/Zurich" csrfToken="test" onNotice={() => {}}
    linkedEventNavigation={{ id: local.id, requestId: 3 }} onLinkedEventHandled={() => {}} />);
  await waitFor(() => document.querySelector(".event-staff-note")?.innerText.includes("Member note"));
  if (document.querySelector(".event-staff-notes textarea")) throw Error("Member note editable");
  const memberJump = await waitFor(() => document.querySelector("#event-role-row-1 .staff-note-jump"));
  if (document.querySelectorAll(".staff-note-jump").length !== 1) throw Error("Other note disclosed");
  memberJump.click();
  if (document.activeElement.innerText !== "Member note") throw Error("Volunteer note jump failed");
  memberResponse = () => Response.json([{ positionIndex: 1, roleName: "Audio", category: "Tech", note: "Other team" }]);
  window.dispatchEvent(new Event("focus"));
  await waitFor(() => document.body.innerText.includes("roster changed before staff notes loaded"));
  if (document.querySelector(".staff-note-jump") || document.body.innerText.includes("Other team") || document.body.innerText.includes("Member note"))
    throw Error("Member notes shown under stale categories");
  memberResponse = () => Response.json({ error: "No access" }, { status: 403 });
  window.dispatchEvent(new Event("focus"));
  await tick();
  if (document.querySelector(".event-staff-notes") || document.body.innerText.includes("roster changed before staff notes loaded"))
    throw Error("Revoked member note access did not clear");
  if (document.querySelector(".event-staffing-follow-up")) throw Error("Member offered planner follow-up");
  local.positions = [
    {name:"Audio", category:"Tech", contactId:"pat", responseStatus:"pending", lastUnansweredReminderEmailSentAt:"2026-12-01T10:00:00Z"},
    {name:"Band", category:"Music", contactId:"pat", responseStatus:"pending"},
    {name:"Video", contactId:"pat", responseStatus:"accepted"},
    {name:"Setup", contactId:"pat", churchToolsManaged:true, responseStatus:"pending"},
    {name:"Piano", category:" music "}, {name:"Welcome"},
    {name:"Piano", category:"Tech", responseStatus:"declined", contactId:"pat", canEditAssignment:true},
    {name:"Setup", category:"Tech", responseStatus:"declined", contactId:"pat", canEditAssignment:false}
  ];
  const priorWrites = writes;
  root.render(<ServicesEvents key="reminders" accountId="manager" departmentId="site" canManage canEmailStaff
    contacts={[{id:"pat",firstName:"Pat",lastName:"Volunteer"}]} departmentLocation="Hall" departmentTimeZone="Europe/Zurich"
    csrfToken="test" onNotice={() => {}} linkedEventNavigation={{id:local.id,requestId:9}} onLinkedEventHandled={() => {}} />);
  const prepare = await waitFor(() => document.querySelector(".prepare-follow-up"));
  const panel = prepare.closest("details");
  panel.open = true;
  if (panel.querySelectorAll(".follow-up-assign").length !== 3) throw Error("Incorrect editable role count");
  for (const [status, index] of [["unfilled",4],["declined",6]]) {
    const trigger = panel.querySelector('[data-status="' + status + '"] .follow-up-assign');
    trigger.click();
    const cancel = await waitFor(() => button("Cancel role assignment"));
    const row = document.getElementById("event-role-row-" + index);
    if (!row.contains(cancel) || !row.querySelector('button[aria-expanded=true]'))
      throw Error("Wrong editor for " + status);
    if (index === 6) {
      button("Clear volunteer from this role").click();
      await waitFor(() => row.innerText.includes("The event changed."));
      if (!attemptedAssignment?.rosterRevision || attemptedAssignment.rosterRevision !== local.rosterRevision ||
          attemptedAssignment.assignments[0].positionIndex !== index || attemptedAssignment.assignments[0].expectedContactId !== "pat")
        throw Error("Lost the reviewed Piano assignment");
    }
    cancel.click();
    await tick();
    if (document.activeElement !== trigger || writes !== priorWrites) throw Error("Cancel lost follow-up focus or wrote data");
  }
  const picks = panel.querySelectorAll("input");
  if (!prepare.disabled || picks.length !== 2) throw Error("Wrong reminder eligibility");
  if (panel.querySelector("time")?.dateTime !== "2026-12-01T10:00:00Z") throw Error("Missing pending reminder history");
  button("Select all eligible duties").click();
  await tick();
  if (!picks[0].checked || !picks[1].checked || !prepare.innerText.includes("(2)") ||
      !panel.innerText.includes("Recipients (1)")) throw Error("Bulk reminder recipient count");
  button("Clear duties").click();
  await tick();
  if (!prepare.disabled || picks[0].checked || picks[1].checked) throw Error("Reminder clear did not reset");
  picks[0].click();
  await tick();
  button("Select only duties without a recorded reminder").click();
  await tick();
  if (picks[0].checked || !picks[1].checked) throw Error("Previously reminded duty remained selected");
  await tick();
  const followUpFilter = panel.querySelector(".follow-up-scope");
  const filterBy = async value => {
    followUpFilter.value = value;
    followUpFilter.dispatchEvent(new Event("change", { bubbles:true }));
    await tick();
  };
  await filterBy("cover");
  if (!followUpFilter.textContent.includes("Need cover (4)") || panel.querySelector(".prepare-follow-up") ||
      panel.querySelectorAll(".follow-up-assign").length !== 3) throw Error("Coverage filter mismatch");
  const coverRows = exportDuties(panel).slice(1).sort();
  const separateRows = [];
  for (const status of ["declined", "unfilled"]) {
    await filterBy(status);
    if (panel.querySelectorAll("[data-status]").length !== 1 ||
        panel.querySelector("[data-status]")?.dataset.status !== status || panel.querySelector(".prepare-follow-up"))
      throw Error("Wrong coverage subset " + status);
    separateRows.push(...exportDuties(panel).slice(1));
  }
  if (JSON.stringify(separateRows.sort()) !== JSON.stringify(coverRows)) throw Error("Lost coverage duties");
  await filterBy("pending");
  if (!panel.querySelector(".prepare-follow-up").disabled || panel.querySelector(".follow-up-assign") ||
      panel.querySelector("input:checked")) throw Error("Follow-up filter kept hidden reminders");
  button("Select all eligible duties").click();
  await tick();
  const pendingRows = exportDuties(panel);
  if (pendingRows.length !== 4 || !pendingRows.some(line => line.includes("2026-12-01T10:00:00Z")) ||
      /Piano|Video|Volunteer/.test(pendingRows.join(""))) throw Error("Wrong pending export");
  const category = panel.querySelector("select");
  if (category.options.length !== 4 || !category.textContent.includes("Music (2)")) throw Error("Follow-up category counts");
  category.value = [...category.options].find(option => option.textContent.startsWith("Music")).value;
  category.dispatchEvent(new Event("change", { bubbles:true }));
  await tick();
  if (!panel.querySelector(".prepare-follow-up").disabled || panel.querySelectorAll("input").length !== 1 ||
      !panel.querySelector('[data-status="unfilled"]').innerText.includes("Piano") ||
      panel.querySelector('[data-status="awaiting"]').innerText.includes("Audio")) throw Error("Category scope leaked duties");
  const musicRows = exportDuties(panel);
  if (musicRows.length !== 3 || !musicRows.some(row => row.includes('"Piano"')) ||
      !musicRows.some(row => row.includes('"Band"')) || /Audio|Tech|Volunteer/.test(musicRows.join("")))
    throw Error("Category export included duties outside Music");
  button("Select all eligible duties").click();
  await tick();
  panel.querySelector(".prepare-follow-up").click();
  const recipients = await waitFor(() => document.querySelector(".event-staff-email-recipients input:checked"));
  const scope = recipients.closest(".event-staff-email-recipients").innerText;
  if (!scope.includes("Band") || /Audio|Video|Setup/.test(scope) || writes !== priorWrites)
    throw Error("Reminder selection expanded or sent " + scope);
  let appliedPreset;
  const presetKey = "test-preacher-" + Date.now();
  const showFilter = today => root.render(<StaffingFilterPresets key={today} storageKey={presetKey} today={today}
    current={{ period:"range", from:today, to:today, role:"", category:"", responsible:"", status:"",
      staffing:"pendingPreacher", showHidden:false }} available={()=>true} apply={row=>{ appliedPreset=row; }} />);
  showFilter("2026-12-31");
  await tick();
  const savedFilters = document.querySelector(".event-staffing-presets");
  savedFilters.open = true;
  const period = savedFilters.querySelector("select");
  period.value = "sunday";
  period.dispatchEvent(new Event("change",{bubbles:true}));
  const presetName = savedFilters.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(presetName,"Preaching");
  presetName.dispatchEvent(new Event("input",{bubbles:true}));
  await tick();
  savedFilters.querySelector("form button").click();
  await waitFor(()=>savedFilters.textContent.includes("2027-01-03"));
  showFilter("2027-01-04");
  await tick();
  document.querySelector(".event-staffing-presets strong ~ button").click();
  if (appliedPreset?.staffing !== "pendingPreacher" || appliedPreset.from !== "2027-01-10" || appliedPreset.to !== appliedPreset.from)
    throw Error("Saved pending preacher filter did not roll forward");
  localStorage.removeItem(presetKey);
  let chosen;
  const dates = Array.from({length:11}, (_, i) => ({...event, id:"service-"+i, title:"Service "+i,
    eventDate:"2027-01-"+String(i+1).padStart(2,"0"), positions:[
      {name:"Audio",contactId:"sam",sourceAssigneeName:"Sam",sourceResponseStatus:"pending"},
      {name:"Video",contactId:"former",sourceAssigneeName:"Former",sourceResponseStatus:"pending"}
    ]}));
  const showDraftReview = (services, key="bulk") => root.render(<ServiceTeamReview key={key} events={services} contacts={[{id:"sam"},{id:"replacement"},{id:"former",archivedAt:"2026-01-01"}]}
    marked={new Set(["service-1","service-10","outside"])} directory={new Map()} pending="unconfirmed"
    onDraft={slots=>chosen=slots} />);
  showDraftReview(dates);
  const chooseDates = await waitFor(()=>document.querySelector(".team-review-email"));
  chooseDates.closest("details").open=true;
  const boxes=[...document.querySelectorAll(".team-review-date")];
  if(boxes.length!==11 || !chooseDates.disabled || boxes.some(b=>b.checked))throw Error("Unexpected default email batch");
  document.querySelector(".team-review-marked").click();
  await tick();
  chooseDates.click();
  if(!chooseDates.textContent.includes("(1)") || chosen?.map(s=>s.event.id+":"+s.index).join()!=="service-1:0,service-10:0")
    throw Error("Wrong marked service recipients");
  for(const box of boxes.filter(b=>!b.checked).slice(0,8)) {box.click();await tick();}
  if(boxes.filter(b=>b.checked).length!==10 || !boxes.find(b=>!b.checked)?.disabled)throw Error("Draft limit bypassed");
  chooseDates.click();
  if(chosen.length!==10)throw Error("Wrong batch size");
  const excluded=document.querySelector(".team-review-excluded");
  excluded.click();
  await tick();
  const excludedRows=[...document.querySelectorAll(".team-review-position")];
  if(excludedRows.length!==11 || !excludedRows.every(b=>b.textContent.includes("Video · #2 · Without a visible active contact")) ||
      document.querySelector(".team-review-email"))throw Error("Incorrect excluded contact review");
  button("Without a visible active contact (CSV)").click();
  if(!csv.includes("Video · #2") || /Audio|Sam|Former|#1/.test(csv))throw Error("Excluded CSV leaked unrelated data "+csv.slice(0,200));
  excluded.click();
  await tick();
  if(document.querySelectorAll(".team-review-date:checked").length!==10)throw Error("Lost draft dates after reviewing exclusions");
  const replacementDates = dates.map((item,i)=> i!==1 ? item : {...item,positions:[
    {...item.positions[0],contactId:"replacement",sourceAssigneeName:"Replacement"},item.positions[1]
  ]});
  showDraftReview(replacementDates);
  await waitFor(()=>document.querySelector(".team-review-changed"));
  const changedBox = document.querySelector(".team-review-changed").closest("li").querySelector(".team-review-date");
  if(changedBox.checked || document.querySelectorAll(".team-review-date:checked").length!==9)
    throw Error("Changed assignment remained selected or unrelated dates lost");
  const currentDraft = document.querySelector(".team-review-email");
  currentDraft.click();
  if(chosen.length!==9 || chosen.some(slot=>slot.event.id==="service-1"))throw Error("Stale draft included replacement");
  changedBox.click();
  await tick();
  currentDraft.click();
  if(chosen.length!==10 || !currentDraft.textContent.includes("(2)") || document.querySelector(".team-review-changed"))
    throw Error("Reviewed replacement could not be selected");
  showDraftReview(dates.slice(0,2),"automatic");
  await waitFor(()=>document.querySelectorAll(".team-review-date:checked").length===2);
  const added = dates.slice(0,3).map((item,i)=> i!==0 ? item : {...item,positions:[...item.positions,
    {name:"Audio",contactId:"replacement",sourceAssigneeName:"Replacement",sourceResponseStatus:"pending"}
  ]});
  showDraftReview(added,"automatic");
  await waitFor(()=>document.querySelectorAll(".team-review-date").length===3);
  document.querySelector(".team-review-email").click();
  if(chosen.length!==1 || chosen[0].event.id!=="service-1" || !document.querySelector(".team-review-changed"))
    throw Error("Automatic draft silently expanded after roster refresh");
  button("Use all dates").click();
  await tick();
  document.querySelector(".team-review-email").click();
  if(chosen.length!==4 || document.querySelector(".team-review-changed"))throw Error("Could not accept updated roster");
  const duties = [...document.querySelectorAll(".team-review-duty")];
  if (duties.length !== 2 || !duties[1].getAttribute("aria-label").includes("Audio · #3"))
    throw Error("Missing individual duty choices");
  duties[1].click();
  await tick();
  button("Use all dates").click();
  await tick();
  document.querySelector(".team-review-email").click();
  if (chosen.length !== 3 || chosen.some(slot => slot.index !== 0)) throw Error("Excluded duty returned to draft");
  duties[0].click();
  await tick();
  document.querySelector(".team-review-email").click();
  if (chosen.length !== 2 || chosen.some(slot => slot.event.id === "service-0") ||
      document.querySelectorAll(".team-review-date:checked").length !== 2) throw Error("Empty date retained");
  const audio = dates[0].positions[0];
  const video = {...audio, name:"Video", contactId:"replacement", sourceAssigneeName:"Replacement"};
  showDraftReview([[audio], [video], [{...audio, name:"Ton / Bild"}], [{...audio, name:"Band"}]]
    .map((positions,i)=>({...dates[i],positions})), "team-scope");
  await waitFor(()=>document.querySelectorAll(".team-review-date:checked").length===4);
  const teamScope = document.querySelector(".service-team-review");
  teamScope.open = true;
  const toggleScope = async name => {
    [...teamScope.querySelectorAll("fieldset label")].find(label=>label.textContent===name).querySelector("input").click();
    await tick();
  };
  await toggleScope("Audio");
  await toggleScope("Video or projection");
  button("Use all dates").click();
  await tick();
  teamScope.querySelector(".team-review-email").click();
  if(chosen.length!==1 || chosen[0].event.id!=="service-2")throw Error("Shared duty duplicated in draft");
  await toggleScope("Match at least one selected team");
  if(!teamScope.querySelector(".team-review-email").disabled)throw Error("Changed team scope retained draft dates");
  button("Use all dates").click();
  await tick();
  teamScope.querySelector(".team-review-email").click();
  if(chosen.map(s=>s.event.id).join()!=="service-0,service-1,service-2" ||
      !teamScope.querySelector(".team-review-email").textContent.includes("(2)"))throw Error("Wrong any-team draft recipients");
  button("Clear team filters").click();
  await tick();
  if(!teamScope.querySelector(".team-review-email").disabled)throw Error("Clearing team scope expanded draft");
  root.render(<ServiceTeamReview key="custom" cover events={[{...event,positions:[
    {name:"Welcome",category:"Kids"}, {name:"Welcome",category:"Entrance",sourceResponseStatus:"declined"},
    {name:"Setup",sourceAssigneeName:"Name hidden in ChurchTools"}, {name:"Ton / Bild"}
  ]}]} contacts={[]} marked={new Set()} directory={new Map()} />);
  const customReview = await waitFor(()=>button("Vacant and declined duties (CSV)")?.closest("details"));
  await tick();
  customReview.open = true;
  customReview.querySelector("button").click();
  if (!csv.includes("Kids · Welcome · #1") || !csv.includes("Entrance · Welcome · #2") ||
      csv.includes("Setup") || csv.split("Ton / Bild · #4").length !== 2) throw Error("Custom coverage report " + csv);
  [...customReview.querySelectorAll("fieldset label")].find(el=>el.textContent==="Kids · Welcome").querySelector("input").click();
  await tick();
  button("Vacant and declined duties (CSV)").click();
  if (!csv.includes("Kids · Welcome · #1") || /Entrance|Setup|Bild/.test(csv)) throw Error("Custom category scope " + csv);
  showDraftReview([{...dates[0],positions:[
    {...audio,name:"Welcome",category:"Kids"}, {...video,name:"Welcome",category:"Entrance"},
    {...audio,name:"Welcome",category:"Entrance",responseStatus:"accepted"},
    {...video,name:"Setup",category:"Hall"}
  ]}], "custom-requests");
  const customDraft = await waitFor(()=>document.querySelector(".team-review-email"));
  customDraft.closest("details").open = true;
  customDraft.click();
  if (chosen.map(s=>s.index).join()!=="0,3")throw Error("Custom requests crossed categories");
  [...document.querySelectorAll(".service-team-review fieldset label")].find(el=>el.textContent==="Kids · Welcome").querySelector("input").click();
  await tick();
  button("Use all dates").click();
  await tick();
  customDraft.click();
  if (chosen.length!==1 || chosen[0].index!==0)throw Error("Wrong custom duty draft");
  const previousFetch = window.fetch;
  const outcomes = [403,404,409,201];
  let reads=0, claims=0, notice="";
  window.fetch = async (url, options) => {
    if(url==="/api/events") {
      reads++;
      return Response.json(outcomes.slice(claims).map(status=>({...local,id:"claim-"+status,title:"Service "+status,
        positions:[{name:"Filled",contactId:"someone"},{name:"Role "+status,canClaim:true,staffingRoleId:"role-"+status},
          {name:"Backup "+status,canClaim:true,staffingRoleId:"backup"}]})));
    }
    if(url.endsWith("/claim")) {
      const status=outcomes[claims++];
      const payload=JSON.parse(options.body);
      if(url!=="/api/events/claim-"+status+"/positions/1/claim" || options.method!=="POST" ||
        payload.expectedPositionName!=="Role "+status || payload.staffingRoleId!=="role-"+status ||
        options.headers["x-csrf-token"]!=="test" || options.headers["x-department-id"]!=="site") throw Error("Wrong slot");
      return Response.json(status===201 ? {status:"accepted"} : {error:"Claim "+status},{status});
    }
    return previousFetch(url,options);
  };
  root.render(<ServicesEvents accountId="member" departmentId="site" departmentLocation="Hall" departmentTimeZone="Europe/Zurich"
    contacts={[]} canManage={false} csrfToken="test" onNotice={text=>{notice=text;}} />);
  (await waitFor(()=>[...document.querySelectorAll("button")].find(b=>b.textContent==="List"))).click();
  (await waitFor(()=>button("Open roles for me"))).click();
  for(const status of outcomes) {
    const claim = await waitFor(()=>document.querySelector('button[aria-label="Claim duty · Role '+status+'"]'));
    const before = reads;
    const backup = document.querySelector('button[aria-label="Claim duty · Backup '+status+'"]');
    claim.click();
    claim.click();
    backup.click();
    await waitFor(()=>notice===(status===201?"Duty claimed and confirmed.":"Claim "+status));
    if(reads!==before+1 || claims!==outcomes.indexOf(status)+1 || claim.isConnected)
      throw Error("Claim did not refresh exactly once "+status);
  }
  let submitted;
  window.fetch = async (url, options) => {
    if(url==="/api/events" && options?.method==="POST") {
      submitted=JSON.parse(options.body);
      return Response.json({error:"Fixture stops after submission"},{status:400});
    }
    return previousFetch(url,options);
  };
  root.render(<ServicesEvents key="night" accountId="planner" departmentId="site" departmentLocation="Hall"
    departmentTimeZone="Europe/Zurich" contacts={[]} canManage csrfToken="test" onNotice={()=>{}} />);
  (await waitFor(()=>button("Add event"))).click();
  const start = await waitFor(()=>document.querySelector('input[name="startTime"]'));
  const form=start.form;
  form.elements.title.value="Night service";
  for(const [field,value] of [["startTime","23:00"],["endTime","00:30"]]) {
    const input=form.elements[field];
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(input,value);
    input.dispatchEvent(new Event("input",{bubbles:true}));
    await tick();
  }
  if(!form.textContent.includes("Ends the next day")) throw Error("Missing overnight notice");
  form.requestSubmit();
  await waitFor(()=>submitted);
  if(submitted.startTime!=="23:00" || submitted.endTime!=="00:30") throw Error("Wrong overnight times");
  document.body.textContent = "PASS imported service dialog";
}
check().catch(error => { document.body.textContent = String(error); });
