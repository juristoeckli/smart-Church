import "./text-download.mjs";
import React from "react";
import { RoleQualificationPicker } from "../../src/VolunteerQualificationReview";
import { servicePlanLinkFromHash } from "../../src/service-plan-link";
import { ServicesEvents } from "../../src/ServicesEvents";
import { createRoot } from "react-dom/client";
import { buildStaffingMatrix } from "../../src/StaffingRosterMatrix";
import { RosterQualificationReview } from "../../src/RosterQualificationReview";

const role = { name: "Audio", contactId: "lee", responseStatus: "accepted", qualificationIds: ["sound"] };
const service = { id: "service", eventDate: "2027-06-01", startTime: "10:00", title: "Sunday", location: "Hall", positions: [
  { ...role, name: "Hidden" }, { ...role, qualificationIds: ["sound", "training"] },
  { ...role, responseStatus: "declined" }, { ...role, contactId: "archived" },
  { ...role, name: "Band", responseStatus: "pending", qualificationIds: ["music", "unknown"] },
  { ...role, name: "Video", qualificationIds: ["video"] }, { ...role, contactId: undefined },
  { name: "Audio", category: "Stream", qualificationIds: ["unknown", "training"] },
  { name: "Audio", qualificationIds: ["sound"] },
] };
const events = [service, { ...service, id: "cancelled", cancelledAt: "2027-05-01" },
  { ...service, id: "past", eventDate: "2027-05-30" }];
const matrix = buildStaffingMatrix(events, [{ id: "lee", firstName: "Lee" }, { id: "archived", archivedAt: "2026-01-01" }],
  position => position.name !== "Hidden", date => date, event => event.startTime);
const base = { active: true, contactIds: ["lee"] };
const qualifications = [
  { ...base, id: "sound", name: "Mixer", expirations: { lee: "2027-05-31" } },
  { ...base, id: "video", name: "Camera", expirations: { lee: service.eventDate } },
  { ...base, id: "training", name: "Safety", requiresVerification: true },
  { ...base, id: "music", name: "Rehearsal", contactIds: [] },
];
let opened;
const root = createRoot(document.getElementById("root"));
const render = data => root.render(<RosterQualificationReview matrix={matrix} qualifications={data} today="2027-05-31"
  onOpenSlot={(event, index) => { opened = [event.id, index]; }} />);
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
async function test() {
  let required = ["sound", "unknown-id"];
  const picker = ready => root.render(<RoleQualificationPicker role="Audio" ready={ready}
    qualifications={qualifications} required={required} onChange={ids => { required = ids; picker(true); }} />);
  picker(false);
  await tick();
  if (document.querySelector("select,button") || !document.body.textContent.includes("cannot be checked")) throw Error("Editable before load");
  picker(true);
  await tick();
  const select = document.querySelector("select");
  select.value = "video";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  if (required.join() !== "video,unknown-id" || document.body.textContent.includes("unknown-id")) throw Error("Lost or exposed unavailable requirement");
  document.querySelector('[role="alert"] button').click();
  await tick();
  if (required.join() !== "video" || document.querySelector('[role="alert"]')) throw Error("Incorrect requirement removal");
  render(qualifications);
  await tick();
  document.querySelector("summary").click();
  const rows = () => [...document.querySelectorAll("li")];
  if (rows().length !== 3 || !["Audio #2", "Mixer · Expired", "Safety · Verification required", "Band #5", "Rehearsal · Not held",
    "Requirement unavailable"].every(value => document.body.textContent.includes(value))) throw Error(document.body.textContent);
  const openFilter = document.querySelector('.qualification-verification input[type="checkbox"]');
  openFilter.click();
  await tick();
  if (rows().length !== 1 || !rows()[0].textContent.includes("Stream · Audio #8 · Unfilled") ||
      rows()[0].textContent.includes("Safety") || rows()[0].querySelectorAll("button").length !== 1) throw Error("Invalid open slot review");
  rows()[0].querySelector("button").click();
  if (opened?.join() !== "service,7") throw Error("Wrong open slot");
  let qualificationCsv;
  const originalCreate = URL.createObjectURL, originalClick = HTMLAnchorElement.prototype.click;
  URL.createObjectURL = blob => { qualificationCsv = blob.content; return "blob:review"; };
  HTMLAnchorElement.prototype.click = () => {};
  document.querySelector(".qualification-review-export").click();
  if (qualificationCsv.split("\r\n").length !== 2 || !qualificationCsv.includes('"Stream","Audio","8","Unfilled","Requirement unavailable"') ||
      /Hidden|unknown|Mixer|Safety|Lee/.test(qualificationCsv)) throw Error("Wrong open review export " + qualificationCsv);
  openFilter.click();
  await tick();
  const input = document.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, "sAfEtY");
  input.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  if (rows().length !== 1) throw Error("Qualification filter did not narrow the review");
  document.querySelector(".qualification-review-export").click();
  if (qualificationCsv.split("\r\n").length !== 2 || !qualificationCsv.includes("Safety · Verification required") ||
      !qualificationCsv.includes("Mixer · Expired") || /Band|Stream|Hidden/.test(qualificationCsv)) throw Error("Wrong filtered review export " + qualificationCsv);
  const many = Array.from({ length: 23 }, (_, i) => ({ ...service, title: i === 22 ? "=Last" : "Review " + i, id: "event-" + i }));
  root.render(<RosterQualificationReview matrix={buildStaffingMatrix(many, [{ id:"lee", firstName:"Lee" }],
    position => position.name !== "Hidden", date => date, event => event.startTime)}
    qualifications={qualifications} today="2027-05-31" onOpenSlot={() => {}} />);
  await tick();
  document.querySelector(".qualification-review-export").click();
  if (rows().length !== 20 || qualificationCsv.split("\r\n").length !== 24 || !qualificationCsv.includes("\"'=Last\""))
    throw Error("Review export missed a later match or failed to escape an event title");
  render(qualifications);
  await tick();
  URL.createObjectURL = originalCreate;
  HTMLAnchorElement.prototype.click = originalClick;
  rows()[0].querySelector("button").click();
  if (opened?.join() !== "service,1") throw Error("Wrong assignment");
  render([...qualifications.map(item => ({ ...item, ...base, requiresVerification: false, expirations: {} })), { ...base, id: "unknown" }]);
  await tick();
  if (document.querySelector("summary")) throw Error("Resolved assignments still shown");
  let checks = 0;
  window.fetch = async (url, options) => {
    if (options?.method && options.method !== "GET") throw Error("Unexpected write");
    if (url.endsWith("/verifications")) return Response.json({ verifications: {} });
    if (url === "/api/worship/songs") return Response.json([{ id: "music", title: "Hymn", defaultKey: "F", bpm: 117, timeSignature: "6/8", arrangements: [], active: true }]);
    if (url.includes("agenda-group-notes")) return Response.json({ ownerId: "service", canManage: false, columns: [], columnOptions: [], notes: [], importedNotes: [] });
    if (url === "/api/events") return Response.json([{ ...service, eventDate: "2099-06-01", kind: "service", isAllDay: false,
      endTime: "11:00", viewerAgendaContactId: "lee", assetIds: [], timePlan: [{ title: "Opening", isSectionHeading: true, timing: "service" },
        { title: "Song", timing: "service", songId: "music", position: "Audio", responsiblePositions: ["Stage", "Band", "Video", "Guest"], responsibleContactIds: ["lee"], durationMinutes: 3 },
        { title: "Song", songId: "music", notes: "Quiet reprise", durationMinutes: 4, timing: "service", responsiblePositions: ["AUDIO", "Audio"] },
        { title: "Private song", timing: "service", songRestricted: true, position: "Audio" }], positions: [{ name: "Band", contactId: "pat", responseStatus: "declined" }, { ...service.positions[1], category: "Stream" }, { name: "audio", category: "Hall", staffingRoleSortOrder: 1 },
          { name: "Video", category: "Stream", contactId: "jo", responseStatus: "pending" }, { name: "Guest", sourceAssigneeName: "Name hidden in ChurchTools" }, { name: "Lighting", category: "Stream", staffingRoleSortOrder: 1 }, { name: "Video", category: "Hall", contactId: "sam", responseStatus: "pending" }] }]);
    if (url === "/api/events/volunteer-qualifications") { checks++; return Response.json(qualifications); }
    return Response.json([]);
  };
  const page = canManage => root.render(<ServicesEvents departmentId="site" departmentLocation="Hall" departmentTimeZone="Europe/Zurich"
    canManage={canManage} canEmailStaff={canManage} onOpenStaffProfile={() => {}} contacts={[{ id: "sam", firstName: "Sam", lastName: "Example" }, { id: "lee", firstName: "Lee", lastName: "Example", status: "member" }, { id: "jo", firstName: "Jo", lastName: "Example" }]}
    accountId="planner" csrfToken="token" onNotice={() => {}} />);
  const roster = () => [...document.querySelectorAll("button")].find(el => el.textContent === "Roster matrix");
  page(true);
  await tick();
  document.querySelector(".schedule-view-toggle button").click();
  await tick();
  const cuePreview = [...document.querySelectorAll(".event-preview-cue")].find(row => row.textContent.includes("Stage"));
  if (!cuePreview.textContent.includes("#2 · 10:00 Song") ||
      !cuePreview.parentElement.textContent.includes("#3 · 10:03 Song")) throw Error("Missing computed preview times");
  const profileLabels = [...cuePreview.querySelectorAll(":scope > span:not(.event-song-links) button")].map(button => button.textContent);
  if (profileLabels.length !== 3 || !["Lee Example", "Jo Example", "Sam Example"].every(name => profileLabels.includes(name)) ||
      cuePreview.textContent.includes("pat") || !cuePreview.textContent.includes("Name hidden in ChurchTools"))
    throw Error("Wrong preview assignments " + cuePreview.textContent);
  roster().click();
  await tick();
  const summary = [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Upcoming assignments needing qualification review (1)"));
  if (!summary) throw Error("Roster review missing " + document.body.textContent.slice(-320));
  summary.click();
  for (const name of ["Mixer", "Safety"]) {
    [...summary.parentElement.querySelectorAll("li button")].find(button => button.textContent.includes(name)).click();
    await tick();
    if (name === "Mixer" && document.activeElement.id !== "qualification-expiration-sound-lee") throw Error("Wrong expiration focus");
    if (name === "Safety" && ![...document.querySelectorAll("#qualification-settings-training details[open] summary")].some(el => el.textContent.includes("Credential verification")))
      throw Error("Verification panel not open");
    document.querySelector('.qualification-manager-modal button[aria-label="Close"]').click();
    await tick();
  }
  summary.parentElement.querySelector("li button").click();
  await tick();
  if (document.activeElement.id !== "event-role-row-1") throw Error("Incorrect role focus " + document.activeElement.id);
  const personal = document.querySelector('#event-detail-agenda option[value="mine"]').closest("select");
  if (personal.querySelectorAll('option[value^="person:"]').length !== 3 || !personal.querySelector('[value="person:lee"]'))
    throw Error("Direct and role assignments should share one person");
  const cueSearch = document.querySelector('#event-detail-agenda input[type="search"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(cueSearch, "Private song");
  cueSearch.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  if (document.querySelector("tr[data-cue-index]")) throw Error("Restricted song matched search");
  cueSearch.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  const reminderButton = () => [...document.querySelectorAll("#event-detail-agenda button")]
    .find(el => el.textContent.includes("Prepare reminders for visible duties (" + (personal.value.startsWith("person:") ? 1 : 2) + ")"));
  if (!reminderButton()) throw Error("Missing whole-plan reminder");
  for (const [value, expected] of [["person:lee", false], ["person:jo", true], ["role:audio", false], ["role:video", true]]) {
    personal.value = value;
    personal.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    if (personal.value !== value || !!reminderButton() !== expected) throw Error("Wrong reminder scope " + value);
  }
  personal.value = "issue:all";
  personal.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  const affected = [...document.querySelectorAll("tr[data-cue-index]")];
  if (personal.selectedOptions[0]?.textContent !== "All staffing issues (2)" || affected.length !== 2 ||
      !["No matching position · Stage", "Declined · Band · #1", "Awaiting response · Video · #4", "Unassigned · Audio · #3"]
        .every(label => affected[0].textContent.includes(label)) ||
      affected.some(row => /Private song|Unassigned · Guest/.test(row.textContent))) throw Error("Incorrect combined review");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(cueSearch, "#3 hymn 117 6/8 reprise");
  cueSearch.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  if (document.querySelectorAll("tr[data-cue-index]").length !== 1 || !document.querySelector('tr[data-cue-index="2"]') ||
      document.body.textContent.includes("Prepare reminders for visible duties")) throw Error("Wrong song or reminder search");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(cueSearch, "missing-role-search");
  cueSearch.dispatchEvent(new Event("input", { bubbles: true }));
  await tick();
  if (document.querySelector("tr[data-cue-index]") || document.body.textContent.includes("Prepare reminders for visible duties"))
    throw Error("Filtered-out duties remained in reminders");
  cueSearch.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  const followUp = [...document.querySelectorAll("#event-detail-agenda button")].find(el =>
    el.textContent.includes("Prepare reminders for visible duties (2)"));
  if (!followUp || followUp.disabled) throw Error("Missing run sheet reminder");
  followUp.click();
  await tick();
  const mail = document.querySelector(".event-staff-email");
  if (!mail.open || !mail.innerText.includes("Jo Example · Video") || mail.innerText.includes("Lee Example") ||
      !mail.querySelector(".event-staff-email-recipients input:checked")) throw Error("Wrong reminder " + mail.innerText);
  mail.querySelector(".event-staff-email-recipients input:checked").click();
  await tick();
  followUp.click();
  await tick();
  if (!mail.querySelector(".event-staff-email-recipients input:checked")) throw Error("Did not refresh visible duties");
  [...mail.querySelectorAll("button")].find(el => el.textContent.includes("Restore previous selection")).click();
  await tick();
  if (mail.querySelector(".event-staff-email-recipients input:checked")) throw Error("Lost original recipient selection");
  mail.open = false;
  let exported;
  URL.createObjectURL = value => { exported = value; return "blob:test"; };
  HTMLAnchorElement.prototype.click = () => {};
  [...document.querySelectorAll("#event-detail-agenda button")].find(b => b.textContent.includes("Export my view")).click();
  const reviewCsv = await exported.text();
  const chooseIssueTeam = async team => {
    const option = [...personal.options].find(option => option.value.startsWith("issue:") && option.textContent === team);
    if (!option) throw Error("Team option missing " + team);
    personal.value = option.value;
    personal.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
  };
  await chooseIssueTeam("Hall (2)");
  if (!document.body.textContent.includes("Prepare reminders for visible duties (1)")) throw Error("Wrong Hall count");
  await chooseIssueTeam("Hall · Unassigned (2)");
  if (document.querySelectorAll("tr[data-cue-index]").length !== 2 ||
      document.body.textContent.includes("Prepare reminders for visible duties") ||
      document.querySelector('tr[data-cue-index="1"]').textContent.includes("Awaiting response · Video"))
    throw Error("Other team duties leaked into Hall review");
  await chooseIssueTeam("Hall · Awaiting response (1)");
  const hallRow = document.querySelector('tr[data-cue-index="1"]');
  if (!hallRow?.textContent.includes("Awaiting response · Video · #7 · Hall") || hallRow.textContent.includes("Awaiting response · Video · #4")) throw Error("Wrong video duty");
  [...document.querySelectorAll("#event-detail-agenda button")].find(b => b.textContent.includes("Prepare reminders for visible duties (1)")).click();
  await tick();
  if (!mail.open || !mail.innerText.includes("Sam Example · Video") || mail.innerText.includes("Jo Example")) throw Error("Wrong Hall recipients " + mail.innerText);
  mail.open = false;
  await chooseIssueTeam("Stream (1)");
  if (document.querySelectorAll("tr[data-cue-index]").length !== 1 ||
      !document.body.textContent.includes("Prepare reminders for visible duties (1)"))
    throw Error("Stream did not get its own reminder");
  [...document.querySelectorAll("#event-detail-agenda button")].find(b => b.textContent.includes("Export my view")).click();
  const streamCsv = await exported.text();
  if (/Choose position|#3 · Hall · Unassigned|#2 · Stream · Lee Example/.test(streamCsv)) throw Error("Selector text in CSV " + streamCsv.slice(0, 300));
  if (!streamCsv.includes("Awaiting response · Video · #4 · Stream") || /Unassigned · Audio|Declined · Band|Quiet reprise|Awaiting response · Video · #7/.test(streamCsv))
    throw Error("Incorrect team CSV " + streamCsv);
  if (!["No matching position · Stage", "Declined · Band · #1", "Awaiting response · Video · #4", "Unassigned · Audio · #3"]
      .every(label => reviewCsv.includes(label)) || /Private song|Unassigned · Guest/.test(reviewCsv))
    throw Error("Incorrect combined export " + reviewCsv);
  for (const [kind, count, label] of [["missing", 1, "No matching position · Stage"], ["declined", 1, "Declined · Band · #1"],
    ["awaiting", 1, "Awaiting response · Video · #4"], ["unfilled", 2, "Unassigned · Audio · #3"]]) {
    personal.value = "issue:" + kind;
    personal.dispatchEvent(new Event("change", { bubbles: true }));
    await tick();
    const cues = [...document.querySelectorAll("tr[data-cue-index]")];
    if (cues.length !== count || !cues.every(row => row.textContent.toLowerCase().includes(label.toLowerCase())) ||
        !personal.selectedOptions[0].textContent.endsWith("(" + count + ")") || cues.some(row => row.textContent.includes("Unassigned · Guest")))
      throw Error("Incorrect staffing review " + kind + " " + cues.map(row => row.textContent).join(" / "));
  }
  if (!document.querySelector('tr[data-cue-index="2"]').textContent.includes("AUDIO · #3")) throw Error("Lost original role spelling");
  const vacant = [...document.querySelectorAll("tr[data-cue-index] button")].find(b => b.textContent === "Audio · #3");
  vacant.click();
  await tick();
  if (document.activeElement.id !== "event-role-row-2") throw Error("Incorrect vacancy jump");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  if (document.activeElement !== vacant) throw Error("Lost vacancy filter");
  personal.value = "mine";
  personal.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  if (document.querySelectorAll("tr[data-cue-index]").length !== 1 || !document.querySelector('tr[data-cue-index="1"]') ||
      !document.querySelector(".event-agenda-table-section") || ![...document.querySelectorAll("#event-detail-agenda button")].some(b => b.textContent.includes("Export my view") && !b.disabled))
    throw Error("Personal run sheet without note columns");
  const roleLink = document.querySelector('#event-detail-agenda button[aria-label="Show staffing · Audio (2)"]');
  if (!roleLink || document.querySelector('#event-detail-agenda button[aria-label*="Show staffing · Stage"]')) throw Error("Incorrect role links");
  const go = async (trigger, id) => {
    trigger.click();
    await tick();
    if (document.activeElement.id !== id) throw Error("Expected focus on " + id);
  };
  const action = text => [...document.querySelectorAll('[id^="event-role-row-"] button')].find(button => button.textContent === text);
  const chooser = document.querySelector('#event-detail-agenda select[aria-label="Choose position · Audio"]');
  if (!chooser || chooser.options.length !== 3 || !chooser.textContent.includes("#2 · Stream · Lee Example") ||
      !chooser.textContent.includes("#3 · Hall · Unassigned") || !document.querySelector('select[aria-label="Choose position · Video"]'))
    throw Error("Wrong run-sheet positions " + chooser?.textContent);
  for (const [category, index] of [["Stream", 1], ["Hall", 2]]) {
    const team = document.querySelector('#event-detail-agenda button[aria-label="Show staffing · Audio · ' + category + ' (1)"]');
    if (!team) throw Error("Missing team link " + category);
    await go(team, "event-role-row-" + index);
    if (action("Next position") || action("Previous position")) throw Error("Team navigation crossed categories");
    action("Back to run sheet").click();
    await tick();
    if (document.activeElement !== team || personal.value !== "mine") throw Error("Lost selected team or agenda filter");
  }
  chooser.value = "1";
  chooser.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
  if (document.activeElement.id !== "event-role-row-1" || !action("Next position").disabled)
    throw Error("Chooser used display order instead of roster index");
  action("Back to run sheet").click();
  await tick();
  if (document.activeElement !== chooser || chooser.value || personal.value !== "mine") throw Error("Lost position selector");
  await go(roleLink, "event-role-row-2");
  await go(action("Next position"), "event-role-row-1");
  await go(action("Previous position"), "event-role-row-2");
  action("Back to run sheet").click();
  await tick();
  if (document.activeElement !== roleLink || personal.value !== "mine") throw Error("Lost cue or filter");
  await go(roleLink, "event-role-row-2");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  if (document.activeElement !== roleLink || !roleLink.isConnected) throw Error("Lost cue on Escape");
  const cueList = document.querySelector("#event-role-row-2 details.staffing-role-description");
  if (!cueList || document.querySelector("#event-role-row-5 details.staffing-role-description") ||
      cueList.querySelectorAll("button").length !== 2 || cueList.textContent.includes("Private song")) throw Error("Wrong role cues");
  cueList.querySelector("summary").click();
  const cue = cueList.querySelectorAll("button")[1];
  if (!cue.textContent.includes("#3 · 10:03 · Opening · Song")) throw Error("Wrong role cue label " + cue.textContent);
  cue.click();
  await tick();
  if (document.activeElement.dataset.cueIndex !== "2") throw Error("Missed hidden role cue");
  const back = [...document.querySelectorAll("button")].find(el => el.textContent === "Back to staffing");
  back.click();
  await tick();
  if (document.activeElement !== cue || personal.value !== "mine") throw Error("Lost staffing position or filters");
  document.querySelector("#event-detail-songs summary").click();
  await tick();
  const last = [...document.querySelectorAll("#event-detail-songs button")].filter(button => button.textContent === "Show in run sheet").at(-1);
  last.click();
  await tick();
  if (document.activeElement.dataset.cueIndex !== "2") throw Error("Run sheet jump missed second song");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  if (personal.value !== "mine" || document.querySelector('tr[data-cue-index="2"]') || !last.isConnected || last !== document.activeElement) throw Error("Escape should return to song without closing event");
  page(false);
  await tick();
  if (document.querySelector(".event-staff-email") || document.body.textContent.includes("Prepare reminders for visible duties"))
    throw Error("Staff reminders leaked");
  if (checks !== 1 || roster() || document.body.textContent.includes("Upcoming assignments needing qualification review")) throw Error("Manager review leaked");
  root.unmount();
  const id = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const baseLink = "#services-events/" + id + "/" + id + "/duties";
  if (!servicePlanLinkFromHash(baseLink)?.openDuties ||
      ["0", "41", "1,1", "-1", "3,", "1/2"].some(tail => servicePlanLinkFromHash(baseLink + "/" + tail)))
    throw Error("Invalid duty link parsing");
  const link = servicePlanLinkFromHash(baseLink + "/3,2");
  if (!link?.openDuties || link.dutyNumbers.join() !== "3,2") throw Error("Missing reminder slots");
  const own = { name: "Audio", contactId: "member-contact", category: "Production", canCommentOnConfirmation: true, canRespond: true, responseStatus: "pending" };
  window.fetch = async (url, options) => {
    if (options?.method && options.method !== "GET") throw Error("Unexpected response");
    if (url === "/api/events/volunteer-absences?month=2099-06") return Response.json({ linked: true, conflicts: [id], rows: [] });
    if (url.includes("agenda-group-notes")) return Response.json({ ownerId: id, canManage: false, columns: [], columnOptions: [], notes: [], importedNotes: [] });
    return Response.json(url === "/api/events" ? [{ ...service, id, eventDate: "2099-06-01", kind: "service",
      assetIds: [], timePlan: [{ title: "Setup", isSectionHeading: true },
        { title: "Sound check", startTime: "09:45", durationMinutes: 5, responsiblePositions: ["audio", "Audio"] },
        { title: "Hidden track", position: "Audio", songRestricted: true },
        { title: "Piano only", position: "Band" }], positions: [own, { ...own, canRespond: false, name: "Other" }, own], endTime: "11:00" },
      { ...service, id: "existing", eventDate: "2099-06-01", title: "Concurrent", startTime: "10:30", endTime: "11:30",
        positions: [{ ...own, name: "Mixer", responseStatus: "accepted" }, { ...own, name: "Excluded", responseStatus: "declined" }] },
      { ...service, id: "adjacent", eventDate: "2099-06-01", title: "Adjacent", startTime: "11:00", positions: [own] }] : []);
  };
  const member = createRoot(document.getElementById("root"));
  member.render(<ServicesEvents departmentId={id} departmentLocation="Hall" departmentTimeZone="Europe/Zurich"
    canManage={false} contacts={[]} accountId="member" csrfToken="" onNotice={() => {}}
    linkedEventNavigation={{ ...link, id, requestId: 1 }} />);
  for (let i = 0; i < 15 && !document.querySelector(".event-my-duty-requests"); i++) await tick();
  const panel = document.querySelector(".event-my-duty-requests");
  const items = [...(panel?.querySelectorAll("li") ?? [])];
  if (items.length !== 2 || !items[0].textContent.includes("Audio · #3") || !items[0].querySelector("mark") ||
      items[1].querySelector("mark") || panel.textContent.includes("Other") || !panel.querySelector('[role="status"]'))
    throw Error("Wrong reminder targets " + panel?.textContent);
  for (let i = 0; i < 10 && !panel.textContent.includes("Overlaps my absence"); i++) await tick();
  if (!panel.textContent.includes("Overlaps my absence") || !panel.textContent.includes("Concurrent · Hall · Mixer #1 · 10:30–11:00 · 30 min") ||
      /Adjacent|Excluded/.test(panel.textContent)) throw Error("Wrong duty conflicts " + panel.textContent);
  const request = items[0];
  const cueLinks = request.querySelectorAll("details button");
  if (cueLinks.length !== 1 || !cueLinks[0].textContent.includes("Setup · Sound check") ||
      !request.textContent.includes("Production") || /Hidden track|Piano only/.test(request.textContent))
    throw Error("Unexpected duty cues " + request.textContent);
  [...request.querySelectorAll("button")].find(el => el.textContent === "Accept").click();
  await tick();
  const comment = request.querySelector("textarea");
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(comment, "I can help");
  comment.dispatchEvent(new Event("input", { bubbles: true }));
  request.querySelector("summary").click();
  cueLinks[0].click();
  await tick();
  if (document.activeElement.dataset.cueIndex !== "1") throw Error("Missed requested duty cue");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await tick();
  if (document.activeElement !== cueLinks[0] || request.querySelector("textarea")?.value !== "I can help")
    throw Error("Lost duty request focus or confirmation comment");
  member.unmount();
  document.body.textContent = "PASS roster qualifications";
}
test().catch(error => { document.body.textContent = String(error); });
