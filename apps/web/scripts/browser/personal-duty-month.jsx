import React from "react";
import { PublicEventRegistration } from "../../src/PublicEventRegistration";
import { createRoot } from "react-dom/client";
import { ownDutyCalendar, buildOwnDutyRows, ownDutyCsv, ownDutyPrintHtml } from "../../src/OwnDutyExports";
import { WorshipPlanning } from "../../src/WorshipPlanning";
import { useTeamPreference } from "../../src/AgendaTeamPreference";
import { MarkedServiceSongs } from "../../src/MarkedServiceSongs";
import { OwnCalendarDuty } from "../../src/OwnCalendarDuty";
import { ServicesEvents } from "../../src/ServicesEvents";

const today = new Date().toISOString().slice(0, 10);
const next = new Date(today.slice(0, 7) + "-01T12:00:00Z");
next.setUTCMonth(next.getUTCMonth() + 1);
const audio = { name: "Audio", contactId: "me", canRespond: true, responseStatus: "pending" };
const event = { viewerAgendaContactId: "me", attendanceRecordedAt: today + "T10:00:00Z", attendanceAdults: 43, attendanceChildren: 7, id: "current", title: "Gathering", eventDate: today, kind: "service", startTime: "10:00",
  endTime: "11:00", assetIds: [], location: "Hall", positions: [audio,
    { ...audio, name: "Band", responseStatus: "accepted" }, { name: "Private", contactId: "other" }],
  timePlan: [{ title: "Line check", songId: "hymn", arrangementId: "live", startTime: "09:45", position: "Audio", responsiblePositions: ["audio", "Video", "Moderation"], durationMinutes: 10 },
    { title: "Hidden", songId: "hymn", songRestricted: true },
    { title: "Reprise", notes: "Prepare lectern", responsibleContactIds: ["me", "singer"], songId: "hymn", arrangementId: "live" }] };
let includeOpenRole = true;
let calendarReads = 0, openedAppointment, factsParams;
const originalStartAt = "2026-01-01T10:00:00";
window.fetch = async (url, options) => {
  if (options?.method && options.method !== "GET") throw Error("Unexpected write");
  if (url.startsWith("/api/events/recorded-facts-review?")) {
    if (new URL(url, location.href).searchParams.get("eventIds") !== "current,other") throw Error("Wrong review selection");
    if (++countReads === 1) return Response.json({ events: [null] });
    if (countReads === 3) return Response.json({ events: [{id:"current", visitors:7, attendance:7, adults:5, children:2}] });
    return Response.json({ events: [
      {id:"other", visitors:null, attendance:0, adults:0, children:0}, {id:"current", visitors:0, attendance:7, adults:5, children:2},
    ] });
  }
  if (url.startsWith("/api/events/recorded-facts-export?")) {
    factsParams = new URL(url, location.href.startsWith("http") ? location.href : "https://example.org").searchParams;
    return new Response("Visitors", { headers: { "X-Event-Selection": "marked" } });
  }
  if (url === "/api/events/staffing-roles") return Response.json({ roles: [{ id: "audio", category: "Tech", name: "Audio" }] });
  if (url.endsWith("/service-events/calendar-index")) return Response.json({
    scheduleIssues: [
      { eventId: "current", calendarId: "church", kind: "time", tags: ["Choir"], targets: [{appointmentId:"series",originalStartAt,date:today,time:"11:30",title:"Moved rehearsal",kind:"time",calendarName:"=Community <Hall>",end:today+"T12:45"}] },
      { eventId: "current", calendarId: "church", kind: "time", tags: ["Célébration"] },
      { eventId: "parallel", calendarId: "other", kind: "date", tags: ["Célébration"] },
      { eventId: "hidden", calendarId: "church", kind: "time", tags: [] }],
    calendars: [{ id: "church", name: "Community" }, { id: "other", name: "Not linked" }],
    links: [{ eventId: "current", calendarId: "church", tags: ["Célébration", "Choir"] },
      { eventId: "parallel", calendarId: "church", tags: ["Choir"] },
      { eventId: "parallel", calendarId: "other", tags: ["Célébration", "Private rehearsal"] }],
  });
  if (url.endsWith("/service-events/current/calendar-links")) {
    calendarReads++;
    if (calendarReads === 1) return Response.json({}, { status: 503 });
    return Response.json([{ appointmentId: "series", originalStartAt, date: today, time: "11:30",
      calendarName: "Community", title: "Moved service" }]);
  }
  if (url.startsWith("/api/events/volunteer-absences?month=")) return Response.json({
    linked: true, rows: [{ startsOn: today, endsOn: today }], conflicts: ["current"],
  });
  if (url.startsWith("/api/worship/songs")) return Response.json([{ id: "hymn", title: "Hymn", active: true,
    arrangements: [{ id: "live", name: "Acoustic", key: "D", bpm: 90, timeSignature: "6/8", active: true,
      chartUrl: "https://example.org/chart", audioUrl: "https://example.org/audio" },
      { id: "alternate", name: "Organ", key: "G", chartUrl: "http://example.org/unsafe", bpm: 110, timeSignature: "4/4", active: true }] }]);
  if (url === "/api/events") return Response.json([event,
    { ...event, id: "missed", title: "Missing report", eventDate: "2001-01-01", attendanceRecordedAt: null,
      positions: [{ name: "Piano" }, { name: "Piano", contactId: "other", responseStatus: "declined" }],
      timePlan: [{ title: "Alternate", responsiblePositions: ["Piano", "Choir"], responsibleContactIds: ["me"], songId: "hymn", arrangementId: "alternate" }, { title: "Unknown", songId: "hymn", arrangementUnavailable: true }] },
    { ...event, id: "cancelled", title: "Cancelled report", eventDate: "2001-01-02", cancelledAt: today + "T10:00:00Z" },
    { ...event, id: "parallel", title: "Rehearsal", room: "Stage", startTime: "10:30", endTime: "11:30",
      positions: [{ ...audio, name: "Lighting", responseStatus: "accepted" }, ...(includeOpenRole ? [{ name:"Usher", staffingRoleId:"usher", canClaim:true }] : [])] },
    { ...event, id: "other", title: "Next gathering", eventDate: next.toISOString().slice(0, 10), positions: [{ ...audio, responseStatus: "accepted" }, audio] }]);
  if (url.includes("agenda-group-notes")) return Response.json({ ownerId: event.id, columns: [], columnOptions: [], notes: [], importedNotes: [] });
  return Response.json([]);
};
let countReads = 0;
import "./text-download.mjs";
let blob, filename;
URL.createObjectURL = value => { blob = value; return "blob:test"; };
HTMLAnchorElement.prototype.click = function () { filename = this.download; };
async function waitFor(find) {
  for (let i = 0; i < 90; i++) {
    const value = find();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 35));
  }
  throw Error("Missing " + find + " " + document.body.innerText.slice(0, 160));
}
async function test() {
  const night = { ...event, eventDate: "2026-03-28", startTime: "23:30", endTime: "03:30" };
  const directEvent = { ...event, timePlan: [
    { title: "Welcome", responsibleContactIds: ["me"] },
    { title: "Both ways", position: "Audio", responsibleContactIds: ["me"] },
    { title: "Other person", responsibleContactIds: ["other"] },
    { title: "Secret", responsibleContactIds: ["me"], songRestricted: true },
  ] };
  const rowsFor = value => buildOwnDutyRows([value], () => true, false, () => "");
  const imported = { ...directEvent, positions: [
    { name: "Audio", canRespond: true, contactId: "me", churchToolsManaged: true },
    { name: "Band", canRespond: true, contactId: "me", churchToolsManaged: true, responseStatus: "pending" },
    { name: "Video", canRespond: true, contactId: "me" }
  ] };
  if (rowsFor(imported).map(row => row.status).join() !== "Assigned,Requested,Requested" ||
      buildOwnDutyRows([imported], () => true, true, () => "").map(row => row.role).join() !== "Band,Video")
    throw Error("Missing ChurchTools response became a pending request");
  const directRows = rowsFor(directEvent);
  for (const output of [ownDutyCsv(directRows, true), ownDutyPrintHtml(directRows, "Hall", false, true),
    ownDutyCalendar(directRows, "UTC", true).replaceAll("\r\n ", "")]) {
    if (output.split("Welcome").length !== 2 || output.split("Both ways").length !== 2 || /Other person|Secret/.test(output))
      throw Error("Incorrect direct cue scope " + output);
  }
  if (ownDutyCsv(directRows).includes("Welcome") ||
      ownDutyCsv(rowsFor({ ...directEvent, viewerAgendaContactId: undefined }), true).includes("Welcome") ||
      ownDutyCsv(rowsFor({ ...directEvent, cancelledAt: today }), true).includes("Welcome") ||
      ownDutyCsv(rowsFor({ ...directEvent, positions: [{ ...audio, responseStatus: "declined" }] }), true).includes("Welcome"))
    throw Error("Direct assignment exported outside active scope");
  const sample = ownDutyCalendar(buildOwnDutyRows([
    night, { ...event, id: "all", eventDate: "2026-12-31", isAllDay: true },
    { ...night, id: "cancelled", cancelledAt: today }, { ...night, id: "declined", positions: [{ ...audio, responseStatus: "declined" }] },
  ], () => true, false, () => ""), "Europe/Zurich");
  if (!sample.includes("DTSTART:20260328T223000Z") || !sample.includes("DTEND:20260329T013000Z") ||
      !sample.includes("DTSTART;VALUE=DATE:20261231") || !sample.includes("DTEND;VALUE=DATE:20270101") ||
      sample.split("BEGIN:VEVENT").length !== 3 || /Line check|cancelled|declined|Private/.test(sample))
    throw Error("Incorrect all-day, overnight, DST or private duty handling");
  const root = createRoot(document.getElementById("root"));
  root.render(<ServicesEvents departmentId="site" departmentLocation="Hall" departmentTimeZone="UTC"
    canManage={false} onOpenCalendarAppointment={target => { openedAppointment = target; }} accountId="member" contacts={[]} csrfToken="" onNotice={() => {}} />);
  const calendar = () => document.querySelector(".schedule-calendar");
  const exportButton = () => [...calendar().querySelectorAll("button")].find(b => b.textContent.includes("Export my duties"));
  await waitFor(() => document.querySelector(".schedule-calendar-event"));
  if (document.querySelector(".schedule-calendar .event-comparison-toggle, .calendar-roster-toggle, .month-roster-export, .month-roster-print")) throw Error("Manager roster shown to member");
  if (exportButton()) throw Error("Unexpected personal export");
  const quick = document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button");
  [...quick].find(b=>b.textContent==="Open roles for me").click();
  await waitFor(()=>document.querySelector(".schedule-calendar-event")?.textContent.includes("Usher"));
  if(document.querySelectorAll(".schedule-calendar-event").length!==1 || exportButton()) throw Error("Wrong member claim scope");
  includeOpenRole = false;
  quick[0].click();
  await waitFor(()=>document.querySelectorAll(".schedule-calendar-event").length>1);
  const search = document.querySelector('input[aria-label="Search services and events"]');
  function findServices(query) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, query);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const calendars = (await waitFor(() => document.querySelector('option[value="church"]'))).closest("select");
  const schedule = document.querySelector('option[value="changed"]').closest("select");
  const review = value => {
    schedule.value = value;
    schedule.dispatchEvent(new Event("change", { bubbles: true }));
  };
  review("time");
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length === 1);
  if (!schedule.selectedOptions[0].textContent.endsWith("(1)") || !document.querySelector(".schedule-calendar-event").textContent.includes("Gathering"))
    throw Error("Wrong service schedule review");
  review("");
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length > 1);
  const tagFilter = document.querySelector(".event-tag-filter");
  const tag = name => [...tagFilter.querySelectorAll("label")].find(el => el.textContent.includes(name))?.querySelector("input");
  tag("Choir").click();
  await waitFor(() => tag("Choir").checked);
  tag("Célébration").click();
  const allTags = await waitFor(() => tagFilter.querySelector(".appointment-tags-all"));
  if (document.querySelectorAll(".schedule-calendar-event").length !== 2) throw Error("Any tag lost events");
  allTags.click();
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length === 1);
  review("changed");
  await waitFor(() => !document.querySelector(".schedule-calendar-event"));
  if (!schedule.selectedOptions[0].textContent.endsWith("(0)")) throw Error("Combined tags from different appointments");
  review("");
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length === 1);
  tagFilter.querySelector("button").click();
  await waitFor(() => !tag("Choir").checked);
  calendars.value = "church";
  calendars.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => !tag("Private rehearsal"));
  findServices("community celebration acoustic audio");
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length === 1 &&
    document.querySelector(".schedule-calendar-event").textContent.includes("Gathering"));
  calendars.value = "";
  calendars.dispatchEvent(new Event("change", { bubbles: true }));
  findServices("Hidden");
  await waitFor(() => !document.querySelector(".schedule-calendar-event"));
  findServices("");
  await waitFor(() => document.querySelectorAll(".schedule-calendar-event").length >= 2);
  await waitFor(() => calendar().querySelector(".personal-duty-conflicts summary")?.textContent.includes("Overlaps my absence (1)"));
  if (!calendar().querySelector(".schedule-calendar-event").textContent.includes("Overlaps my absence"))
    throw Error("Missing personal conflict");
  const filters = document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button");
  filters[1].click();
  await waitFor(() => calendar().textContent.includes("My duties (3)"));
  const chooseConflict = value => {
    const select = calendar().querySelector(".personal-conflict-filter");
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  chooseConflict("absence");
  await waitFor(() => calendar().textContent.includes("My duties (2)") && calendar().querySelectorAll(".schedule-calendar-event").length === 1);
  if (calendar().querySelector(".schedule-calendar-event").textContent.includes("Rehearsal")) throw Error("Wrong absence selection");
  chooseConflict("duties");
  await waitFor(() => calendar().textContent.includes("My duties (3)") && calendar().querySelectorAll(".schedule-calendar-event").length === 2);
  chooseConflict("");
  await waitFor(() => calendar().querySelector(".personal-conflict-filter").value === "");
  const mySongs = () => document.querySelector(".personal-service-songs");
  await waitFor(() => mySongs()?.textContent.includes("Acoustic"));
  if (!mySongs().textContent.includes("Gathering × 2") || !mySongs().textContent.includes("Rehearsal × 1") ||
      mySongs().textContent.includes("Next gathering") || mySongs().querySelector(".worship-files, .song-role-slot, .song-staffing-filter, .song-role-missing")) throw Error("Incorrect personal songs " + mySongs().textContent);
  mySongs().open = true;
  const personalCues = mySongs().querySelectorAll(".song-run-sheet-cue");
  if (personalCues.length !== 3 || mySongs().textContent.includes("Hidden") ||
      !personalCues[0].textContent.includes("09:45") || !personalCues[1].textContent.includes("#3")) throw Error("Wrong personal cue labels " + mySongs().textContent);
  personalCues[1].click();
  await waitFor(() => document.activeElement?.dataset.cueIndex === "2");
  document.activeElement.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => !document.querySelector(".event-my-duty-requests"));
  const badge = selector => calendar().querySelector(".schedule-calendar-event .schedule-calendar-own-duty " + selector)?.textContent;
  if (!badge(".is-requested")?.includes("Audio") || !badge(".is-confirmed")?.includes("Band") ||
      badge(".is-requested").includes("Band")) throw Error("Roles did not match their replies");
  calendar().querySelector('input[type="checkbox"]').click();
  await waitFor(() => calendar().querySelector('input[type="checkbox"]:checked'));
  exportButton().click();
  const csv = blob.content;
  if (!csv.includes("Reprise") || !csv.includes("Line check") || !csv.includes("Band") || /Private|Next gathering/.test(csv) ||
      !filename.includes(today.slice(0, 7))) throw Error("Wrong month " + csv);
  const downloadCalendar = async () => {
    [...calendar().querySelectorAll("button")].find(button => button.textContent.includes("(.ics)")).click();
    if (!filename.endsWith(".ics") || !blob.type.startsWith("text/calendar")) throw Error("Missing calendar download");
    return (blob.content).replaceAll("\r\n ", "");
  };
  chooseConflict("absence");
  await waitFor(() => calendar().textContent.includes("My duties (2)") && mySongs()?.textContent.includes("Gathering × 2"));
  if (mySongs().textContent.includes("Rehearsal × 1")) throw Error("Songs outside conflict selection");
  exportButton().click();
  if (blob.content.includes("Lighting") || !blob.content.includes("Audio")) throw Error("Wrong absence CSV");
  const limitedCalendar = await downloadCalendar();
  if (limitedCalendar.split("BEGIN:VEVENT").length !== 2 || limitedCalendar.includes("Rehearsal")) throw Error("Wrong absence ICS");
  chooseConflict("");
  await waitFor(() => calendar().textContent.includes("My duties (3)"));
  const full = await downloadCalendar();
  if (full.split("BEGIN:VEVENT").length !== 3 || !full.includes("Audio · Requested") || !full.includes("Band · Confirmed")
    || !full.includes("Line check") || /Private|Next gathering/.test(full)) throw Error("Wrong personal calendar");
  filters[3].click();
  await waitFor(() => calendar().textContent.includes("My duties (2)") && badge(".is-confirmed")?.includes("Band"));
  if (badge(".is-requested")) throw Error("Pending duty in confirmed month");
  exportButton().click();
  if (filename !== "my-confirmed-duties-" + today.slice(0, 7) + ".csv") throw Error("Unscoped confirmed CSV");
  if (!blob.content.includes("Band") || !blob.content.includes("Lighting") || /Audio|Reprise|Line check|Private/.test(blob.content))
    throw Error("Wrong confirmed CSV " + blob.content);
  const confirmed = await downloadCalendar();
  if (filename !== "my-confirmed-duties-" + today.slice(0, 7) + ".ics") throw Error("Unscoped confirmed calendar");
  if (!confirmed.includes("Band · Confirmed") || !confirmed.includes("Lighting · Confirmed") || /Audio|Reprise|Line check|Private/.test(confirmed))
    throw Error("Wrong confirmed calendar " + confirmed);
  filters[2].click();
  await waitFor(() => calendar().textContent.includes("My duties (1)") && badge(".is-requested"));
  exportButton().click();
  if (!mySongs()?.textContent.includes("Gathering × 1") || [...mySongs().querySelectorAll(".song-service-cues")].some(row => row.textContent.includes("Rehearsal"))) throw Error("Incorrect pending songs");
  const pair = calendar().querySelector(".personal-duty-overlaps");
  if (!pair?.textContent.includes("Overlaps my other duties (1)") || !pair.textContent.includes("Lighting #1") ||
      !pair.textContent.includes("10:30–11:00 · 30 min") || !pair.textContent.includes("Hall · Stage") ||
      pair.textContent.includes("Private") || !calendar().querySelector(".schedule-calendar-event").textContent.includes("Overlaps my other duties"))
    throw Error("Missing overlap with filtered assignment");
  if ((blob.content).includes("Band") || calendar().querySelector(".is-confirmed")) throw Error("Accepted duty leaked");
  const pending = await downloadCalendar();
  if (pending.split("BEGIN:VEVENT").length !== 2 || /Lighting|Band|Rehearsal|Reprise/.test(pending)) throw Error("Wrong pending calendar");
  const move = index => calendar().querySelectorAll(".schedule-calendar-toolbar button")[index].click();
  move(2);
  const nextMonth = next.toISOString().slice(0, 7);
  await waitFor(() => calendar().textContent.includes(nextMonth + " · My duties (1)"));
  if (calendar().querySelector(".personal-duty-conflicts")) throw Error("Conflict outside selected month");
  if (!calendar().querySelector(".schedule-calendar-day:not(.is-outside) .is-requested")?.textContent.includes("Audio #2"))
    throw Error("Duplicate duty lost original roster number");
  exportButton().click();
  const nextCsv = blob.content;
  if (!nextCsv.includes("Audio #2") || nextCsv.includes("Audio #1") || !nextCsv.includes("Next gathering") || nextCsv.includes('"Gathering"') || !filename.includes(nextMonth))
    throw Error("Month navigation did not refresh export");
  move(0);
  await waitFor(() => calendar().textContent.includes(today.slice(0, 7) + " · My duties (1)"));
  (await waitFor(() => calendar().querySelector(".personal-duty-conflicts summary"))).click();
  calendar().querySelector(".personal-duty-conflicts button").click();
  await waitFor(() => document.querySelector(".event-my-duty-requests")?.textContent.includes("Audio"));
  const warningText = document.querySelector(".event-my-duty-requests").textContent;
  if (!warningText.includes("Hall · Stage · Lighting #1 · 10:30–11:00 · 30 min"))
    throw Error("Missing exact personal duty overlap");
  if (!warningText.includes("Overlaps my absence"))
    throw Error("Missing absence warning at response time");
  const closeDetails = () => document.querySelector(".event-my-duty-requests").closest(".modal-backdrop")
    .dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  closeDetails();
  await waitFor(() => !document.querySelector(".event-my-duty-requests"));
  calendarReads = 0;
  document.querySelector(".schedule-view-toggle button").click();
  const linked = await waitFor(() => document.querySelector(".event-row-calendars"));
  const preview = [...document.querySelectorAll(".event-row-agenda > small")].find(el => el.textContent.includes("Line check"));
  if (!preview?.textContent.includes("Audio, Video, Moderation") || /Hidden|Audio, audio/.test(preview.textContent)
      || !preview.textContent.includes("Restricted song")) throw Error("Incorrect role preview " + preview?.textContent);
  if (!mySongs()?.textContent.includes("Next gathering × 1")) throw Error("List did not include next month's pending song");
  if (calendarReads || !linked.textContent.includes("Community") || linked.textContent.includes("Not linked"))
    throw Error("Wrong linked calendar or eager appointment fetch");
  if (preview.querySelector(".event-preview-cue > span:not(.event-song-links) button") || preview.textContent.includes("singer")) throw Error("Unavailable profile exposed");
  const issuePicker = document.querySelector('option[value="changed"]').closest("select");
  issuePicker.value = "time";
  issuePicker.dispatchEvent(new Event("change", { bubbles: true }));
  const direct = await waitFor(() => document.querySelector(".event-clickable-row .event-calendar-link-actions button"));
  if (document.body.textContent.includes("Schedule differences · CSV")) throw Error("Member report exposed");
  direct.click();
  if (!direct.textContent.includes("Moved rehearsal") || openedAppointment?.originalStartAt !== originalStartAt ||
      openedAppointment.date !== today || openedAppointment.appointmentId !== "series" || calendarReads)
    throw Error("Lost direct schedule target");
  openedAppointment = undefined;
  issuePicker.value = "";
  issuePicker.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => !document.querySelector(".event-clickable-row .event-calendar-link-actions button"));
  linked.querySelector("summary").click();
  (await waitFor(() => linked.querySelector('[role="status"] button'))).click();
  const appointment = await waitFor(() => linked.querySelector(".event-calendar-link-actions button"));
  if (!appointment.textContent.includes("11:30")) throw Error("Missing moved time");
  appointment.click();
  if (openedAppointment?.originalStartAt !== originalStartAt || openedAppointment.date !== today ||
      openedAppointment.appointmentId !== "series" || calendarReads !== 2 || document.querySelector(".event-my-duty-requests"))
    throw Error("Lost original occurrence or opened event details");
  linked.open = false;
  await waitFor(() => !linked.querySelector(".event-calendar-link-actions"));
  const assignments = document.querySelector(".personal-run-sheets");
  assignments.open = true;
  await waitFor(() => assignments.innerText.includes("Line check"));
  const personalSongLink = await waitFor(() => [...assignments.querySelectorAll(".event-song-links button")]
    .find(button => button.textContent.includes("Hymn · Acoustic · Key: D · 90 BPM · 6/8")));
  const cueLinks = [...personalSongLink.parentElement.querySelectorAll("a")];
  if(cueLinks.map(link=>link.href).join()!=="https://example.org/chart,https://example.org/audio" ||
     cueLinks.some(link=>link.target!=="_blank" || link.rel!=="noreferrer")) throw Error("Incorrect personal rehearsal links");
  personalSongLink.focus();
  personalSongLink.click();
  await waitFor(() => document.getElementById("worship-song-hymn"));
  document.querySelector(".worship-footer button").click();
  await waitFor(() => document.activeElement === personalSongLink);
  if (/Reprise|Band|Hidden/.test(assignments.innerText)) throw Error("Non-pending assignment in requests");
  filters[3].click();
  await waitFor(() => filters[3].getAttribute("aria-pressed") === "true");
  const beforeDutyPrint = window.open;
  let confirmedPrint = "";
  window.open = () => ({document:{open(){}, write(value){ confirmedPrint = value; }, close(){}, getElementById(){return null;} }});
  try {
    [...document.querySelectorAll("button")].find(button => button.textContent === "Print my duties").click();
  } finally { window.open = beforeDutyPrint; }
  if (!confirmedPrint.includes("My confirmed duties") || !confirmedPrint.includes("Band") ||
      !confirmedPrint.includes("Lighting") || /Line check|Reprise|Private|Requested/.test(confirmedPrint))
    throw Error("Incorrect confirmed list print " + confirmedPrint.slice(-240));
  filters[1].click();
  const assignmentLink = await waitFor(() => [...assignments.querySelectorAll("li button")].find(b => b.textContent.includes("Reprise")));
  assignmentLink.focus();
  assignmentLink.click();
  await waitFor(() => document.activeElement?.matches('tr[data-cue-index="2"]'));
  const restrictedRow = document.querySelector('tr[data-cue-index="1"]');
  if (!restrictedRow?.textContent.includes("Restricted song") || restrictedRow.textContent.includes("Hidden")) throw Error("Unmasked song title");
  if (!document.activeElement.textContent.includes("Reprise") || assignments.innerText.includes("Hidden")) throw Error("Wrong personal cue");
  document.activeElement.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => !document.querySelector("#event-detail-agenda"));
  await waitFor(() => document.activeElement === assignmentLink);
  if (!assignments.open) throw Error("Lost personal assignments");
  filters[2].click();
  await waitFor(() => !assignments.innerText.includes("Reprise"));
  for (const selector of [".event-name-trigger", ".event-details-button", ".event-time-cell"]) {
    (await waitFor(() => document.querySelector(".event-clickable-row " + selector))).click();
    await waitFor(() => document.querySelector(".event-my-duty-requests")?.textContent.includes("Audio"));
    if (selector === ".event-name-trigger") {
      const exportSheet = [...document.querySelectorAll(".event-details-modal button")].find(b => b.textContent.includes("Run sheet CSV"));
      if (!exportSheet) throw Error("Missing single run sheet export");
      exportSheet.click();
      const oneSheet = await blob.text();
      if (!filename.startsWith("run-sheets-") || !oneSheet.includes("Line check") || !oneSheet.includes("Reprise") ||
          oneSheet.includes("Next gathering")) throw Error("Single run sheet export mixed event dates");
    }
    closeDetails();
    await waitFor(() => !document.querySelector(".event-my-duty-requests"));
  }
  const song = await waitFor(() => document.querySelector(".event-clickable-row .event-song-links button"));
  song.closest("details").open = true;
  const sequence = song.closest(".event-row-agenda").querySelectorAll(".event-preview-cue");
  const repriseSong = sequence[2]?.querySelector(".event-song-links button");
  if (sequence[0]?.querySelector(".event-song-links button") !== song ||
      !song.getAttribute("aria-label")?.includes("#1 · Line check") || sequence[1]?.querySelector(".event-song-links") ||
      !repriseSong?.getAttribute("aria-label")?.includes("#3 · Reprise") ||
      sequence[2].querySelectorAll(".event-song-links a").length !== 2 ||
      ![...sequence[2].querySelectorAll(".event-song-links a")].every(link => link.getAttribute("aria-label")?.includes("#3 · Reprise")))
    throw Error("Misplaced rehearsal links");
  repriseSong.click();
  await waitFor(() => document.getElementById("worship-song-hymn"));
  document.querySelector(".worship-footer button").click();
  await waitFor(() => document.activeElement === repriseSong);
  if (!song.textContent.includes("Hymn · Acoustic · Key: D · 90 BPM · 6/8")) throw Error("Missing arrangement");
  song.click();
  await waitFor(() => document.getElementById("worship-song-hymn"));
  document.querySelector(".worship-footer button").click();
  await waitFor(() => document.activeElement === song);
  if (document.querySelector(".event-my-duty-requests") || !song.closest("details").open) throw Error("Lost list context");
  song.click();
  const period = (await waitFor(() => document.querySelector('.worship-modal option[value="next-all"]'))).closest("select");
  period.value = "next-all";
  period.dispatchEvent(new Event("change", { bubbles: true }));
  const history = await waitFor(() => [...document.querySelectorAll("#worship-song-hymn details")].find(el => el.querySelector("summary")?.textContent.includes("(3)")));
  history.open = true;
  const current = await waitFor(() => [...history.querySelectorAll("li")].find(el => el.querySelector("button")?.textContent.includes("· Gathering")));
  if (document.querySelector(".song-occurrence-export")) throw Error("Manager report exposed");
  const links = current.querySelectorAll(".song-usage-cue");
  if (links.length !== 2 || !links[1].textContent.includes("#3 · Reprise · Acoustic")) throw Error("Incorrect reprise links");
  links[1].click();
  await waitFor(() => document.activeElement?.dataset.cueIndex === "2");
  const evening = { ...event, eventDate: "2025-12-31", startTime: "23:55",
    timePlan: event.timePlan.map(item => ({ ...item, timing: "service" })) };
  root.render(<WorshipPlanning departmentId="site" canManage today="2026-01-02" contacts={[]}
    staffingRoleCatalog={{ roles: [] }} csrfToken="" onOpenUsageEvent={() => {}} onChanged={() => {}} usageEvents={[evening]} onClose={() => {}} onNotice={() => {}} />);
  (await waitFor(() => document.querySelector(".song-occurrence-export:enabled"))).click();
  const report = blob.content;
  if (filename !== "song-occurrences.csv" || report.trim().split("\r\n").length !== 3 ||
      !report.includes("23:55") || !report.includes("00:05") || !report.includes("2026-01-01") ||
      !report.includes("Reprise") || report.includes("Hidden")) throw Error("Incorrect occurrence report " + report);
  function openVersion(request, version) {
    root.render(<WorshipPlanning departmentId="site" canManage today="2026-01-02" contacts={[]}
      selectedSongId="hymn" selectedSongRequestId={request} selectedArrangementId={version}
      staffingRoleCatalog={{ roles: [] }} csrfToken="" onOpenUsageEvent={() => {}} onChanged={() => {}}
      usageEvents={[evening]} onClose={() => {}} onNotice={() => {}} />);
  }
  const selectedVersion = () => document.querySelector('#worship-song-hymn select[aria-label*="Hymn"]');
  openVersion(1, "alternate");
  await waitFor(()=>selectedVersion()?.value==="alternate");
  openVersion(2, "removed");
  await waitFor(()=>selectedVersion()?.value==="" && document.querySelector('#worship-song-hymn small[role="status"]'));
  openVersion(3, "live");
  await waitFor(()=>selectedVersion()?.value==="live");
  const libraryFetch = window.fetch;
  let attempts = 0, savedTemplate;
  window.fetch = async (url, options) => {
    if (url === "/api/events/volunteer-qualifications") {
      if (++attempts === 1) throw Error("Offline");
      return Response.json([{ id: "mix", name: "Mixer", active: true, category: "Tech", contactIds: [] }]);
    }
    if (url === "/api/service-plan-templates" && options?.method === "POST") {
      savedTemplate = JSON.parse(options.body);
      return Response.json({ ...savedTemplate, id: "saved" });
    }
    return libraryFetch(url, options);
  };
  root.render(<WorshipPlanning key="template-requirements" departmentId="site" canManage today="2026-01-02"
    initialTemplate={{ name:"Sunday", active:true, items:[], positions:[{ name:"Audio", qualificationIds:["obsolete"] }] }}
    contacts={[]} staffingRoleCatalog={{ roles: [] }} csrfToken="" onChanged={() => {}} onClose={() => {}} onNotice={() => {}} />);
  (await waitFor(() => document.querySelector(".qualification-manager-error button"))).click();
  const requirements = await waitFor(() => document.querySelector(".worship-position-qualifications select"));
  requirements.value = "mix";
  requirements.dispatchEvent(new Event("change", { bubbles:true }));
  await waitFor(() => document.querySelector(".worship-position-qualifications select").value === "mix");
  document.querySelector(".role-qualification-warning button").click();
  await waitFor(() => !document.querySelector(".role-qualification-warning"));
  requirements.form.requestSubmit();
  await waitFor(() => savedTemplate);
  if (attempts !== 2 || savedTemplate.positions[0].qualificationIds.join() !== "mix") throw Error("Incorrect template qualifications");
  window.fetch = libraryFetch;
  let openedPerson;
  const originalDutyFetch = window.fetch;
  window.fetch = async (url, options) => url === "/api/events" ? Response.json([
    { ...event, positions:[audio, {name:"Video"}] },
    { ...event, id:"unknown", title:"Unresolved", positions:[audio, {name:"Band",assigneeName:"Assigned in ChurchTools (name unavailable)"}, {name:"Audio",assigneeName:"Name hidden in ChurchTools"}] },
    { ...event, id:"full", title:"Filled", positions:[audio] },
    { ...event, id:"empty", title:"No personal duty", positions:[{name:"Video"}] },
  ]) : originalDutyFetch(url, options);
  root.render(<ServicesEvents key="vacancies" departmentId="site" canManage accountId="manager"
    departmentTimeZone="UTC" contacts={[]} csrfToken="" onNotice={() => {}} />);
  await waitFor(() => document.querySelector(".schedule-view-toggle button")).then(button => button.click());
  await waitFor(() => document.querySelector('.event-clickable-row .event-action'));
  const savedFetch = window.fetch;
  const attendanceWrites = [];
  window.fetch = async (url, options) => {
    if (url !== "/api/events/current/attendance") return savedFetch(url, options);
    attendanceWrites.push(JSON.parse(options.body));
    if (attendanceWrites.length === 1) return Response.json({ current:{ adults:45, children:7 } }, { status:409 });
    if (attendanceWrites.length === 2) return Response.json({ current:{ adults:45, children:10 } }, { status:409 });
    return Response.json({ attendanceAdults:47, attendanceChildren:10, attendanceRecordedAt: today + "T12:00:00Z" });
  };
  document.querySelector('button[aria-label="Record attendance headcount: Gathering"]').click();
  const modalCount = await waitFor(() => document.querySelector(".attendance-modal"));
  const adultsInput = modalCount.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(adultsInput,"47");
  adultsInput.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(() => adultsInput.value === "47");
  const saveCounts = modalCount.querySelector('button[type="submit"]');
  saveCounts.click();
  const conflictCount = await waitFor(() => modalCount.querySelector(".attendance-conflict"));
  if (!saveCounts.disabled || !conflictCount.textContent.includes("45") || adultsInput.value !== "47" ||
      attendanceWrites[0].expected.adults !== 43 || attendanceWrites[0].expected.children !== 7)
    throw Error("Stale attendance overwrote draft or allowed resubmit");
  if (conflictCount.querySelector(".merge-attendance")) throw Error("Offered to merge conflicting edits");
  conflictCount.querySelectorAll("button")[1].click();
  await waitFor(() => !saveCounts.disabled);
  if (attendanceWrites.length !== 1) throw Error("Draft review saved without approval");
  saveCounts.click();
  const mergeAttendance = await waitFor(() => modalCount.querySelector(".merge-attendance"));
  mergeAttendance.click();
  await waitFor(() => !saveCounts.disabled);
  if (attendanceWrites.length !== 2 || adultsInput.value !== "47" || modalCount.querySelectorAll("input")[1].value !== "10")
    throw Error("Independent counts not combined as draft");
  saveCounts.click();
  await waitFor(() => !modalCount.isConnected);
  if (attendanceWrites[2].expected.children !== 10 || attendanceWrites[2].children !== 10)
    throw Error("Merged attendance stale");
  if (attendanceWrites[1].expected.adults !== 45 || attendanceWrites[1].expected.children !== 7 ||
      attendanceWrites[1].adults !== 47) throw Error("Retry used stale counts");
  window.fetch = savedFetch;
  const vacancyModes = await waitFor(() => document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button")[2]);
  document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button")[1].click();
  await waitFor(() => mySongs()?.textContent.includes("Filled × 2"));
  document.querySelector(".personal-duty-vacancies").click();
  await waitFor(() => document.querySelectorAll(".event-clickable-row .event-name-trigger").length === 1);
  const vacancySheets = document.querySelector(".personal-run-sheets");
  vacancySheets.open = true;
  await waitFor(() => vacancySheets.innerText.includes("Gathering"));
  if (/Filled|Unresolved|No personal duty/.test(vacancySheets.innerText)) throw Error("Unfiltered personal run sheets");
  if (!mySongs()?.textContent.includes("Gathering × 2") || mySongs().textContent.includes("Filled"))
    throw Error("My songs ignored the vacancy filter");
  document.querySelector(".personal-duty-vacancies").click();
  await waitFor(() => mySongs()?.textContent.includes("Filled × 2"));
  await waitFor(() => vacancySheets.innerText.includes("Filled"));
  vacancySheets.open = false;
  vacancyModes.click();
  const visibleDuties = () => [...document.querySelectorAll(".event-clickable-row .event-name-trigger")].map(row => row.textContent);
  await waitFor(() => visibleDuties().length === 3);
  document.querySelector(".personal-duty-vacancies").click();
  await waitFor(() => visibleDuties().length === 1);
  if (!visibleDuties()[0].includes("Gathering")) throw Error("False vacancy for an unresolved ChurchTools role");
  const vacancyPreset = document.querySelector(".event-staffing-presets");
  vacancyPreset.open = true;
  const vacancyName = vacancyPreset.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(vacancyName,"Requests with vacancies");
  vacancyName.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(() => !vacancyPreset.querySelector("form button").disabled);
  vacancyPreset.querySelector("form button").click();
  const restoreVacancies = await waitFor(() => vacancyPreset.querySelector("strong + button"));
  document.querySelector(".personal-duty-vacancies").click();
  await waitFor(() => visibleDuties().length === 3);
  restoreVacancies.click();
  await waitFor(() => visibleDuties().length === 1 && document.querySelector(".personal-duty-vacancies").checked);
  [...document.querySelectorAll("button")].find(el => el.textContent.includes("Export my duties")).click();
  if (filename !== "my-pending-duties.csv" || !blob.content.includes("Gathering") || /Unresolved|Filled|Video/.test(blob.content))
    throw Error("Unexpected personal vacancy export " + blob.content);

  root.render(null);
  await waitFor(() => !document.querySelector(".schedule-view-toggle"));
  window.fetch = originalDutyFetch;
  root.render(<ServicesEvents key="planner" onOpenCalendarAppointment={() => {}} onOpenStaffProfile={id => { openedPerson = id; }} departmentId="site" departmentLocation="Hall" departmentTimeZone="UTC"
    canManage canEmailStaff worshipFileAccess={{ canUpload: false }} accountId="planner" contacts={[{ id: "me", firstName: "Jo", lastName: "Lee" }, { id: "singer", firstName: "Kim", lastName: "Song" }]} csrfToken="" onNotice={() => {}} />);
  await waitFor(() => document.querySelector(".schedule-view-toggle"));
  document.querySelectorAll(".schedule-view-toggle button")[0].click();
  const listExport = await waitFor(() => [...document.querySelectorAll("button")].find(button =>
    button.textContent.trim() === "Export staffing" && !button.disabled));
  const plannerModes = document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button");
  plannerModes[3].click();
  const savedFilters = await waitFor(() => document.querySelector(".event-staffing-presets"));
  savedFilters.open = true;
  const filterName = savedFilters.querySelector("input");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(filterName, "My accepted roles");
  filterName.dispatchEvent(new Event("input", {bubbles:true}));
  await waitFor(() => !savedFilters.querySelector("form button").disabled);
  savedFilters.querySelector("form button").click();
  const restoreConfirmed = await waitFor(() => savedFilters.querySelector("strong + button"));
  plannerModes[0].click();
  await waitFor(() => plannerModes[0].getAttribute("aria-pressed") === "true");
  restoreConfirmed.click();
  await waitFor(() => plannerModes[3].getAttribute("aria-pressed") === "true");
  restoreConfirmed.nextElementSibling.click();
  savedFilters.open = false;
  plannerModes[0].click();
  await waitFor(() => plannerModes[0].getAttribute("aria-pressed") === "true");
  const searchAgenda = value => {
    const plannerSearch = document.querySelector('input[aria-label="Search services and events"]');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(plannerSearch, value);
    plannerSearch.dispatchEvent(new Event("input", { bubbles: true }));
  };
  searchAgenda("Hidden");
  await waitFor(() => !document.querySelector(".event-clickable-row"));
  searchAgenda("lectern next gathering");
  const shortcut = await waitFor(() => document.querySelector(".event-search-cues button"));
  if (shortcut.textContent !== "#3 · Reprise" || document.querySelectorAll(".event-search-cues button").length !== 1) throw Error("Wrong note match");
  shortcut.focus();
  shortcut.click();
  await waitFor(() => document.activeElement?.matches('tr[data-cue-index="2"]'));
  document.activeElement.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => document.activeElement === shortcut);
  for (const query of ["acoustic", "Jo Lee"]) {
    searchAgenda(query + " next gathering");
    await waitFor(() => [...document.querySelectorAll(".event-search-cues button")].map(el => el.textContent).join("|") === "#1 · Line check|#3 · Reprise");
    searchAgenda("Hidden");
    await waitFor(() => !document.querySelector(".event-clickable-row"));
  }
  searchAgenda("Kim Moderation acoustic next gathering");
  await waitFor(() => document.querySelectorAll(".event-clickable-row").length === 1 &&
    document.querySelector(".event-clickable-row").textContent.includes("Next gathering"));
  const filteredAgenda = document.querySelector(".event-clickable-row .event-row-agenda");
  filteredAgenda.closest("details").open = true;
  const resultCue = [...filteredAgenda.querySelectorAll(".event-preview-jump")].find(button => button.textContent.includes("Reprise"));
  resultCue.focus();
  resultCue.click();
  await waitFor(() => document.activeElement?.matches('tr[data-cue-index="2"]'));
  if (!document.activeElement.textContent.includes("Reprise")) throw Error("Wrong filtered result cue");
  document.activeElement.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => document.activeElement === resultCue);
  if (!filteredAgenda.closest("details").open || document.querySelectorAll(".event-clickable-row").length !== 1 ||
      !document.querySelector('input[aria-label="Search services and events"]').value.includes("Moderation"))
    throw Error("Lost filtered agenda context");
  searchAgenda("");
  await waitFor(() => document.querySelectorAll(".event-clickable-row").length > 1);
  const plannerPreview = [...document.querySelectorAll(".event-row-agenda > small")].find(el =>
    el.textContent.includes("Line check") && el.querySelector(".event-preview-cue > span:not(.event-song-links) button"));
  const previewCues = plannerPreview?.querySelectorAll(".event-preview-cue");
  if (!previewCues?.[0].textContent.includes("Jo Lee") || previewCues[1].querySelector("button") ||
      !previewCues[2]?.textContent.includes("Jo Lee, Kim Song")) throw Error("Missing cue assignments " + plannerPreview?.textContent);
  plannerPreview.closest("details").open = true;
  [...previewCues[2].querySelectorAll("button")].find(button => button.textContent === "Kim Song").click();
  if (openedPerson !== "singer" || document.querySelector("#event-detail-agenda")) throw Error("Incorrect preview profile navigation");
  openedPerson = undefined;
  plannerPreview.closest("details").open = false;
  listExport.click();
  if (filename !== "event-staffing.csv" || !blob.content.includes("Lighting") || !blob.content.includes("Band") ||
      !blob.content.includes("Next gathering")) throw Error("Incorrect list export");
  const duplicateNumbers = blob.content.split("\r\n").filter(line => line.includes('"Next gathering"')).map(line => line.split(",").at(-4));
  if (!blob.content.includes('"2","' + next.toISOString().slice(0, 10) + '","11:00","UTC"')) throw Error("Missing staffing end time");
  if (duplicateNumbers.join() !== '"1","2"') throw Error("Missing repeated role numbers " + duplicateNumbers);
  const reportFilter = (await waitFor(() => document.querySelector('option[value="changed"]'))).closest("select");
  reportFilter.value = "time";
  reportFilter.dispatchEvent(new Event("change", { bubbles: true }));
  const reportAction = text => [...document.querySelectorAll("button")].find(button => button.textContent.includes(text));
  (await waitFor(() => reportAction("Schedule differences · CSV (1)"))).click();
  if (filename !== "schedule-differences.csv" || !blob.content.includes("'=Community <Hall>") ||
      !blob.content.includes("12:45") || !blob.content.includes("Different time") || blob.content.includes("Next gathering"))
    throw Error("Wrong appointment comparison " + blob.content);
  let comparison;
  const previousOpen = window.open;
  window.open = () => ({ document: { open() {}, write(value) { comparison = value; }, close() {} }, print() {} });
  reportAction("Print · Schedule differences").click();
  window.open = previousOpen;
  if (!comparison?.includes("&lt;Hall&gt;") || !comparison.includes("Moved rehearsal") || comparison.includes("Next gathering"))
    throw Error("Incorrect print scope");
  reportFilter.value = "";
  reportFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => !reportAction("Schedule differences · CSV"));
  document.querySelectorAll(".schedule-view-toggle button")[1].click();
  (await waitFor(() => document.querySelector(".calendar-roster-toggle input"))).click();
  const band = await waitFor(() => document.querySelector('.calendar-roster-slot[aria-label^="Gathering · Band #2"]'));
  if (!band.textContent.includes("Jo Lee")) throw Error("Missing volunteer label " + band.textContent);
  const marks = () => [...calendar().querySelectorAll(".event-comparison-toggle input")];
  const markAction = label => [...document.querySelectorAll(".event-advanced-filters button")].find(button => button.textContent.startsWith(label));
  marks()[0].click();
  (await waitFor(() => markAction("Mark visible events"))).click();
  await waitFor(() => document.querySelectorAll(".event-multi-staffing").length === 2 && marks().every(input => input.checked));
  move(2);
  await waitFor(() => marks().some(input => !input.checked));
  if (marks().some(input => input.checked)) throw Error("Selection spilled into next month");
  marks()[0].click();
  await waitFor(() => marks()[0].checked);
  move(0);
  await waitFor(() => marks().length > 1 && marks().every(input => input.checked));
  markAction("Unmark visible events").click();
  await waitFor(() => marks().every(input => !input.checked) && document.querySelectorAll(".event-multi-staffing").length === 1);
  move(2);
  await waitFor(() => marks()[0]?.checked);
  move(0);
  await waitFor(() => marks().length > 1);
  const outside = () => document.querySelector(".event-outside-selection");
  if (!outside()?.textContent.includes("Next gathering")) throw Error("Hidden selection missing");
  outside().querySelector("summary").click();
  marks()[0].click();
  await waitFor(() => marks()[0].checked);
  document.querySelector(".marked-facts-export").click();
  await waitFor(() => filename === "marked-event-facts-" + today + "-to-" + next.toISOString().slice(0, 10) + ".csv");
  if (factsParams.get("eventIds") !== "current,other" || factsParams.get("includeEmpty") !== "true") throw Error("Wrong facts selection");
  if (factsParams.has("includeAttendance")) throw Error("Attendance should be optional");
  document.querySelector(".facts-attendance-columns").click();
  document.querySelector(".marked-facts-empty").click();
  await waitFor(() => !document.querySelector(".marked-facts-empty").checked);
  filename = "";
  document.querySelector(".marked-facts-export").click();
  await waitFor(() => filename.startsWith("marked-event-facts-"));
  if (factsParams.get("includeAttendance") !== "true" || factsParams.has("includeEmpty") || factsParams.get("eventIds") !== "current,other") throw Error("Empty facts filter lost selection");
  const countsPanel = document.querySelector(".marked-count-review");
  if (countReads) throw Error("Fetched counts before opening");
  countsPanel.open = true;
  await waitFor(() => countsPanel.textContent.includes("Counts unavailable"));
  countsPanel.querySelector("button").click();
  await waitFor(() => countsPanel.querySelectorAll("tbody tr").length === 2);
  const countFilter = countsPanel.querySelector("select");
  for (const [key, expected] of [["different","0|7|-7"],["missing","—|0|—"]]) {
    countFilter.value = key;
    countFilter.dispatchEvent(new Event("change", { bubbles:true }));
    await waitFor(() => [...countsPanel.querySelectorAll("tbody td")].map(cell => cell.textContent).join("|") === expected);
  }
  if (countReads !== 2 || !countsPanel.querySelector("tbody").textContent.includes("Next gathering")) throw Error("Wrong counts for date");
  countsPanel.querySelector("tbody button").click();
  await waitFor(() => document.querySelector(".event-details-modal")?.textContent.includes("Next gathering"));
  window.dispatchEvent(new KeyboardEvent("keydown", { key:"Escape" }));
  await waitFor(() => countReads === 3 && countsPanel.querySelector("select"));
  const unavailableFilter = countsPanel.querySelector("select");
  unavailableFilter.value = "unavailable";
  unavailableFilter.dispatchEvent(new Event("change", { bubbles:true }));
  await waitFor(() => countsPanel.querySelector("tbody button")?.disabled);
  if (!countsPanel.querySelector("tbody").textContent.includes("Next gathering")) throw Error("Unavailable service lost");
  unavailableFilter.value = "all";
  unavailableFilter.dispatchEvent(new Event("change",{bubbles:true}));
  const directEdit = await waitFor(() => countsPanel.querySelector(".review-edit-attendance"));
  if (countsPanel.querySelectorAll(".review-edit-attendance").length !== 1) throw Error("Unavailable attendance editable");
  const reviewFetch = window.fetch;
  let correction;
  window.fetch = async (url, options) => {
    if (url === "/api/events/current/attendance") {
      correction = JSON.parse(options.body);
      return Response.json({attendanceAdults:6, attendanceChildren:2, attendanceRecordedAt:today+"T14:00:00Z"});
    }
    if (url.startsWith("/api/events/recorded-facts-review?")) return Response.json({events:[
      {id:"current", visitors:7, attendance:8, adults:6, children:2}
    ]});
    return reviewFetch(url, options);
  };
  directEdit.click();
  const correctForm = await waitFor(() => document.querySelector(".attendance-modal form"));
  const [adultField, childField] = correctForm.querySelectorAll("input");
  if (adultField.value !== "5" || childField.value !== "2") throw Error("Used stale schedule counts");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(adultField,"6");
  adultField.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(() => adultField.value === "6");
  correctForm.requestSubmit();
  await waitFor(() => countsPanel.querySelector("tbody td:nth-child(3)")?.textContent === "8");
  if (correction.expected.adults !== 5 || correction.expected.children !== 2 || correction.adults !== 6)
    throw Error("Wrong comparison snapshot");
  window.fetch = reviewFetch;
  countsPanel.open = false;

  const [exportMarked, printMarked] = document.querySelectorAll(".marked-roster-report button");
  exportMarked.click();
  if (filename !== "event-staffing-marked.csv" || !blob.content.includes("Next gathering") ||
      !blob.content.includes("Band") || blob.content.includes("Lighting")) throw Error("Incorrect marked CSV");
  let markedHtml;
  const savedOpen = window.open;
  window.open = () => ({ document: { open() {}, write(text) { markedHtml = text; }, close() {} } });
  printMarked.click();
  window.open = savedOpen;
  const markedDoc = new DOMParser().parseFromString(markedHtml, "text/html");
  if (!markedDoc.querySelector("h1").textContent.includes("Marked events (2/2)") ||
      markedDoc.querySelectorAll("tbody tr").length !== 5 ||
      !markedDoc.querySelector("tbody").textContent.includes("Next gathering") ||
      markedDoc.querySelector("tbody").textContent.includes("Lighting")) throw Error("Incorrect marked print");
  let agendas;
  window.open = () => ({ focus() {}, document: { open() {}, write(text) {
    agendas = new DOMParser().parseFromString(text, "text/html");
  }, close() {}, getElementById(id) { return agendas.getElementById(id); } } });
  document.querySelector(".marked-run-sheets-csv").click();
  const markedSheetsCsv = await blob.text();
  if (!filename.startsWith("run-sheets-") || !filename.endsWith(".csv") ||
      !["Gathering", "Next gathering", "Jo Lee", "90 BPM", "6/8"].every(value => markedSheetsCsv.includes(value)) ||
      markedSheetsCsv.includes("Rehearsal")) throw Error("Wrong marked run sheet CSV " + markedSheetsCsv.slice(0,400));
  document.querySelector(".marked-run-sheets").click();
  window.open = savedOpen;
  if ([...agendas.querySelectorAll("section h1")].map(el => el.textContent).join("|") !== "Gathering|Next gathering" ||
      agendas.querySelectorAll("table").length !== 2 || agendas.body.textContent.includes("Hidden") ||
      !agendas.body.textContent.includes("Restricted song") || !agendas.body.textContent.includes("Line check") ||
      !agendas.body.textContent.includes("Jo Lee")) throw Error("Incorrect marked run sheets " + agendas.body.textContent.slice(0, 180));
  const rehearsal = await waitFor(() => document.querySelector(".marked-service-songs"));
  rehearsal.open = true;
  if (rehearsal.querySelectorAll(".worship-files").length !== 2 || rehearsal.querySelector(".churchtools-arrangement-files") ||
      [...rehearsal.querySelectorAll("a")].map(a => a.href).join(",") !== "https://example.org/chart,https://example.org/audio")
    throw Error("Incorrect local rehearsal access");
  if (rehearsal.querySelectorAll(".event-duty-quick-filters > .staffing-person-link").length !== 1 ||
      rehearsal.querySelectorAll(".song-service-cues > .button").length !== 2 || [...rehearsal.querySelectorAll(".song-service-cues")].some(row => row.textContent.includes("Rehearsal")) ||
      !rehearsal.textContent.includes("90 BPM") || !rehearsal.textContent.includes("6/8") ||
      ![...rehearsal.querySelectorAll(".song-service-cues > .button")].every(b => b.textContent.includes("× 2"))) throw Error("Wrong rehearsal list " + rehearsal.textContent);
  if (rehearsal.querySelectorAll(".song-run-sheet-cue").length !== 4 || rehearsal.textContent.includes("Hidden")) throw Error("Incorrect marked cues");
  const responsible = rehearsal.querySelector("select");
  if (responsible.options.length !== 3 || [...rehearsal.querySelector(".song-service-cues small").querySelectorAll(".cue-role-assignment")]
      .map(row => row.textContent.trim()).join("|") !== "Audio · Jo Lee|Video —|Moderation —")
    throw Error("Missing responsible people " + responsible.options.length + " " + rehearsal.querySelector(".song-service-cues small").textContent);
  responsible.value = "singer";
  responsible.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => rehearsal.querySelectorAll(".song-run-sheet-cue").length === 2);
  if (rehearsal.textContent.includes("Line check") || !rehearsal.textContent.includes("Reprise") ||
      rehearsal.textContent.includes("× 2")) throw Error("Responsible filter retained unrelated cues");
  [...rehearsal.querySelectorAll("small button")].find(b => b.textContent === "Kim Song").click();
  if (rehearsal.querySelector(".song-reminder-draft")) throw Error("Unrelated volunteer reminder");
  if (openedPerson !== "singer") throw Error("Wrong rehearsal profile");
  responsible.value = "";
  responsible.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => rehearsal.querySelectorAll(".song-run-sheet-cue").length === 4);
  const issueFilter = rehearsal.querySelector(".song-staffing-filter");
  issueFilter.value = "awaiting";
  issueFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => rehearsal.querySelectorAll(".song-run-sheet-cue").length === 2);
  const pendingSlots = rehearsal.querySelectorAll(".song-role-slot");
  if (pendingSlots.length !== 2 || !pendingSlots[1].textContent.includes("Audio #2")) throw Error("Wrong pending song assignments");
  const draft = rehearsal.querySelector(".song-reminder-draft");
  if (!draft?.textContent.includes("(2)")) throw Error("Missing pending duties");
  draft.click();
  const composer = await waitFor(() => document.querySelector(".event-staff-email[open]"));
  if (!composer.textContent.includes("Only selected pending duties") || !composer.textContent.includes("Jo Lee") ||
      composer.textContent.includes("Kim Song")) throw Error("Wrong song reminder scope " + composer.textContent.slice(0, 160));
  composer.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => !document.querySelector(".event-staff-email"));
  pendingSlots[1].click();
  await waitFor(() => document.activeElement.id === "event-role-row-1" && document.activeElement.textContent.includes("Audio"));
  document.activeElement.closest(".modal-backdrop").dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
  await waitFor(() => !document.getElementById("event-role-row-1"));
  document.querySelector(".marked-run-sheets-pdf").click();
  await waitFor(() => blob?.type === "application/pdf");
  const pdf = await blob.text();
  if (!pdf.startsWith("%PDF-") || (pdf.match(/\/Type\s*\/Page\b/g) ?? []).length !== 2 ||
      filename !== "run-sheets-" + today + "-to-" + next.toISOString().slice(0, 10) + ".pdf") throw Error("Invalid combined PDF");
  document.querySelector(".marked-workload").click();
  const workloadFilter = await waitFor(() => document.querySelector(".marked-workload-filter input"));
  if (!workloadFilter.checked || !workloadFilter.parentElement.textContent.includes("2/2")) throw Error("Wrong workload scope");
  const summarize = [...document.querySelectorAll(".event-workload label")].find(label => label.textContent.includes("Summarize by volunteer"));
  summarize.querySelector("input").click();
  const counted = () => document.querySelector(".workload-counted-events")?.textContent || "";
  await waitFor(() => counted().includes("Next gathering"));
  if (counted().includes("Rehearsal") || !counted().includes("Gathering")) throw Error("Workload includes unmarked event");
  const overlaps = [...document.querySelectorAll(".event-workload summary")].find(item => item.textContent.includes("Overlapping duties"));
  overlaps.click();
  await waitFor(() => overlaps.parentElement.querySelector("li")?.textContent.includes("Rehearsal"));
  workloadFilter.click();
  await waitFor(() => counted().includes("Rehearsal"));
  document.querySelectorAll(".schedule-view-toggle button")[1].click();
  await waitFor(() => calendar() && marks()[0]?.checked && outside());
  document.querySelector(".marked-attendance").click();
  const attendanceOnly = await waitFor(() => document.querySelector(".marked-attendance-filter input"));
  const attendanceRows = () => document.querySelectorAll(".attendance-report-table tbody .event-name-trigger");
  if (!attendanceOnly.checked || attendanceRows().length !== 2) throw Error("Expected two marked attendance rows");
  document.querySelector(".attendance-report-heading > button").click();
  if (filename !== "church-attendance-marked.csv" || blob.content.includes("Rehearsal") ||
      !blob.content.includes("Next gathering") || !blob.content.includes("43")) throw Error("Attendance CSV selection");
  attendanceOnly.click();
  await waitFor(() => [...attendanceRows()].some(row => row.textContent === "Rehearsal"));
  document.querySelectorAll(".schedule-view-toggle button")[1].click();
  await waitFor(() => calendar() && marks()[0]?.checked && outside());
  markAction("Unmark events outside this view").click();
  await waitFor(() => !outside() && marks()[0].checked);
  marks()[0].click();
  await waitFor(() => !markAction("Clear selection"));
  if (document.querySelector(".marked-roster-report")) throw Error("Stale marked report");
  const rosterExport = () => document.querySelector(".month-roster-export").click();
  rosterExport();
  if (filename !== "event-staffing-" + today.slice(0, 7) + ".csv" || !blob.content.includes("Jo Lee") ||
      !blob.content.includes("Lighting") || blob.content.includes("Next gathering")) throw Error("Wrong manager calendar export");
  const plannerSearch = document.querySelector('input[aria-label="Search services and events"]');
  const setQuery = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(plannerSearch, value);
    plannerSearch.dispatchEvent(new Event("input", { bubbles: true }));
  };
  setQuery("Rehearsal");
  await waitFor(() => document.querySelectorAll(".calendar-roster-slot").length === 1);
  rosterExport();
  if (!blob.content.includes("Lighting") || blob.content.includes("Band")) throw Error("Ignored roster filter");
  let html;
  const originalOpen = window.open;
  window.open = () => ({ document: { open() {}, write(text) { html = text; }, close() {} } });
  document.querySelector(".month-roster-print").click();
  window.open = originalOpen;
  const printed = new DOMParser().parseFromString(html, "text/html");
  if (!printed.querySelector("h1").textContent.includes(today.slice(0, 7)) || printed.querySelectorAll("tbody tr").length !== 1 ||
      !printed.querySelector("thead").textContent.includes("Time (UTC)") ||
      !printed.querySelector("tbody").textContent.includes("10:30–11:30") ||
      printed.querySelector("tbody td:last-child").textContent !== "1" || !printed.querySelector("tbody").textContent.includes("Lighting")) throw Error("Incorrect printed month");
  setQuery("");
  (await waitFor(() => document.querySelector('.calendar-roster-slot[aria-label^="Gathering · Band #2"]'))).click();
  await waitFor(() => document.activeElement.id === "event-role-row-1" && document.activeElement.textContent.includes("Band"));
  root.render(<ServicesEvents key="past-reports" departmentId="site" departmentLocation="Hall" departmentTimeZone="UTC"
    canManage canViewChurchToolsArrangementFiles accountId="reports" contacts={[]} csrfToken="" onNotice={() => {}} />);
  await waitFor(() => !document.getElementById("event-role-row-1") && document.querySelector(".schedule-view-toggle"));
  document.querySelectorAll(".schedule-view-toggle button")[0].click();
  (await waitFor(() => document.querySelectorAll(".event-toolbar-dates .filter-tabs button")[1])).click();
  await waitFor(() => document.querySelectorAll(".event-comparison-toggle input").length === 5);
  markAction("Mark visible events").click();
  await waitFor(() => document.querySelector(".marked-run-sheets")?.textContent.includes("4/5"));
  const versions = await waitFor(() => document.querySelector(".marked-service-songs"));
  if (versions.querySelectorAll(".churchtools-arrangement-files").length !== 2 ||
      versions.querySelector(".worship-files:not(.churchtools-arrangement-files)") || versions.querySelector('a[href*="unsafe"]'))
    throw Error("Incorrect imported rehearsal access");
  if (versions.querySelectorAll(".staffing-person-link").length !== 3 ||
      ![...versions.querySelectorAll(".staffing-person-link:enabled")].some(item=>item.textContent.includes("unavailable")) ||
      !versions.textContent.includes("Key: G") || !versions.textContent.includes("Key: D") ||
      versions.textContent.includes("Cancelled report")) throw Error("Wrong arrangements " + versions.textContent);
  if (versions.querySelector(".song-reminder-draft")) throw Error("Unexpected reminder permission");
  const rehearsalSearch = versions.querySelector(".rehearsal-search");
  const findMusic = query => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(rehearsalSearch, query);
    rehearsalSearch.dispatchEvent(new Event("input", { bubbles: true }));
  };
  const materials = versions.querySelector(".rehearsal-link-filter");
  const chooseLinks = value => {
    materials.value = value;
    materials.dispatchEvent(new Event("change", { bubbles: true }));
  };
  chooseLinks("both");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 1);
  const unknownTiming = versions.querySelector(".rehearsal-timing").textContent;
  if (!unknownTiming.includes("Duration unknown") || unknownTiming.includes("Known playing time"))
    throw Error("Unknown playing time treated as zero");
  if (!versions.querySelector('a[href="https://example.org/chart"]') || !versions.querySelector('a[href="https://example.org/audio"]'))
    throw Error("Missing selected rehearsal links");
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Acoustic") || /Organ|example.org/.test(blob.content)) throw Error("Incorrect rehearsal link export");
  chooseLinks("none");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 2);
  if (versions.querySelector('a[href*="example.org"]')) throw Error("Unexpected rehearsal URL");
  findMusic("  4/4  ORGAN  110  hymn ");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 1);
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Organ") || blob.content.includes("Acoustic") || blob.content.includes("Unavailable arrangement"))
    throw Error("Rehearsal search exported other arrangements");
  findMusic("Organ 6/8");
  await waitFor(() => versions.querySelector(".rehearsal-export").disabled);
  findMusic("");
  chooseLinks("");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 3);
  function exact(field,value) {
    const select = versions.querySelector('[data-song-field="' + field + '"]');
    select.value = value;
    select.dispatchEvent(new Event("change",{ bubbles:true }));
  }
  exact("key","D");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 1);
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Acoustic") || /Organ|Unavailable arrangement/.test(blob.content)) throw Error("Wrong marked key");
  exact("meter","4/4");
  await waitFor(() => versions.querySelector(".rehearsal-export").disabled);
  exact("key","");
  exact("bpm","110");
  await waitFor(() => !versions.querySelector(".rehearsal-export").disabled);
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Organ") || blob.content.includes("Acoustic")) throw Error("Wrong marked meter");
  exact("meter","");
  exact("bpm","");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 3);
  exact("bpm","range");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 2);
  exact("bpm-max","90");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 1);
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Acoustic") || /Organ|Unavailable arrangement/.test(blob.content))
    throw Error("Unexpected arrangement in tempo range");
  exact("bpm","");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 3);
  const music = versions.querySelector(".song-details-filter");
  const changeMusic = value => {
    music.value = value;
    music.dispatchEvent(new Event("change", { bubbles: true }));
  };
  if (!music.textContent.includes("Missing key (0)") || !music.textContent.includes("Unavailable arrangement (1)"))
    throw Error("Unavailable arrangement inherited song details " + music.textContent);
  if (!music.textContent.includes("Missing arrangement duration (2)")) throw Error("Incorrect unknown duration count " + music.textContent);
  changeMusic("duration");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 2);
  versions.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Missing arrangement duration") || blob.content.includes("Unavailable arrangement"))
    throw Error("Missing duration filter included unavailable arrangement");
  changeMusic("unavailable");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 1);
  if (!versions.querySelector(".staffing-person-link").textContent.includes("unavailable") ||
      versions.querySelector(".churchtools-arrangement-files")) throw Error("Wrong unavailable arrangement");
  const exportSongs = versions.querySelector(".rehearsal-export");
  exportSongs.click();
  if (filename !== "rehearsal-list.csv" || !blob.content.includes("Unavailable arrangement") ||
      blob.content.includes("Acoustic") || blob.content.includes("Cancelled report")) throw Error("Unfiltered rehearsal export");
  changeMusic("key");
  await waitFor(() => !versions.querySelector(".song-service-cues"));
  if (!exportSongs.disabled) throw Error("Empty rehearsal export enabled");
  changeMusic("");
  await waitFor(() => versions.querySelectorAll(".staffing-person-link").length === 3);
  const gaps = versions.querySelector(".song-staffing-filter");
  for (const kind of ["missing", "unfilled", "declined", "awaiting"]) {
    if (!gaps.querySelector('option[value="' + kind + '"]')) throw Error("Missing issue " + kind);
  }
  gaps.value = "unfilled";
  gaps.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => versions.querySelectorAll(".song-run-sheet-cue").length === 1);
  if (!versions.querySelector(".song-role-missing").textContent.includes("Choir") ||
      !versions.querySelector(".song-role-slot").textContent.includes("Piano #1")) throw Error("Wrong vacancy");
  (await waitFor(() => document.querySelector(".marked-attendance"))).click();
  await waitFor(() => document.querySelector(".missing-attendance"));
  if (attendanceRows().length !== 3 || document.querySelector(".attendance-report").textContent.includes("Cancelled report") ||
      !document.querySelector(".missing-attendance").textContent.includes("Missing report")) throw Error("Missing or cancelled report included in totals");
  document.querySelectorAll(".schedule-view-toggle button")[0].click();
  await waitFor(() => document.querySelector(".event-toolbar-main .event-duty-quick-filters button"));
  document.querySelectorAll(".event-toolbar-main .event-duty-quick-filters button")[1].click();
  await waitFor(() => mySongs()?.textContent.includes("Missing report × 1"));
  if (mySongs().textContent.includes("Cancelled report")) throw Error("Cancelled personal assignment");
  const batches = [];
  const renderDrafts = (person, complete = false) => root.render(<MarkedServiceSongs departmentId="site"
    contacts={[{ id: person, firstName: "Example", lastName: person }]}
    catalog={new Map([["hymn", { id: "hymn", title: "Song", ...(complete ? { defaultKey: "G", bpm: 98, timeSignature: "4/4" } : {}), arrangements: [{ id: "live", active: true, name: "Live", durationSeconds: 150 }] }]])}
    openSlot={() => {}} openPerson={() => {}} eventLabel={item => item.title}
    onPendingDraft={slots => batches.push(slots.map(slot => slot.event.id))}
    events={Array.from({ length: 11 }, (_, i) => ({
      ...event, id: String(i), eventDate: "2027-01-" + String(i + 1).padStart(2, "0"),
      positions: [{ ...audio, contactId: person }], timePlan: [event.timePlan[0], { ...event.timePlan[0], durationMinutes: i === 0 ? 2 : 4 }],
    }))} />);
  renderDrafts("first");
  const draftButtons = () => [...document.querySelectorAll(".song-reminder-draft")];
  await waitFor(() => draftButtons().length === 2);
  const serviceChoice = document.querySelector(".rehearsal-service");
  serviceChoice.value = "10";
  serviceChoice.dispatchEvent(new Event("change", { bubbles:true }));
  await waitFor(() => draftButtons().length === 1);
  draftButtons()[0].click();
  if (batches.pop().join() !== "10" || !document.querySelector(".rehearsal-timing").textContent.includes("5:00"))
    throw Error("Service filter included unrelated reminders or timing");
  serviceChoice.value = "";
  serviceChoice.dispatchEvent(new Event("change", { bubbles:true }));
  await waitFor(() => draftButtons().length === 2);
  const draftMusic = document.querySelector(".marked-service-songs .song-details-filter");
  for (const label of ["Missing key (1)", "Missing tempo (1)", "Missing time signature (1)", "Incomplete details (1)"])
    if (!draftMusic.textContent.includes(label)) throw Error("Count each arrangement once " + draftMusic.textContent);
  if (!document.querySelector(".song-detail-warnings")?.textContent.includes("Missing tempo"))
    throw Error("Rehearsal warning text unavailable");
  draftMusic.value = "overrun";
  draftMusic.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelectorAll(".marked-service-songs .song-run-sheet-cue").length === 1);
  if (!draftMusic.textContent.includes("Over scheduled time (1)") || draftButtons().length !== 1 ||
      !document.querySelector(".song-service-cues").textContent.includes("0:30")) throw Error("Wrong rehearsal timing filter");
  document.querySelector(".marked-service-songs .rehearsal-export").click();
  const timingRows = blob.content.split("\r\n");
  if (timingRows.length !== 2 || !timingRows[1].includes("#2") || !timingRows[1].includes("2:30") || !timingRows[1].includes("0:30"))
    throw Error("Wrong overrun export");
  draftButtons()[0].click();
  if (batches.pop().join() !== "0") throw Error("Timing filter included unrelated reminders");
  draftMusic.value = "unavailable";
  draftMusic.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => !draftButtons().length);
  draftMusic.value = "meter";
  draftMusic.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => draftButtons().length === 2);
  document.querySelector(".marked-service-songs .rehearsal-export").click();
  let rehearsalHtml, printedSongs = false;
  const beforePrint = window.open;
  window.open = () => ({ document: { open() {}, write(html) { rehearsalHtml = html; }, close() {} }, print() { printedSongs = true; } });
  document.querySelector(".marked-service-songs .rehearsal-print").click();
  window.open = beforePrint;
  const printedList = new DOMParser().parseFromString(rehearsalHtml, "text/html");
  if (printedList.querySelector(".rehearsal-timing")?.textContent !== document.querySelector(".marked-service-songs .rehearsal-timing").textContent)
    throw Error("Printed timing differs from rehearsal list");
  if (!printedSongs || printedList.querySelectorAll("tbody tr").length !== 22 ||
      printedList.querySelectorAll("tr.service").length !== 11 || !printedList.body.textContent.includes("Missing tempo") ||
      !printedList.body.textContent.includes("2:30") || !printedList.body.textContent.includes("0:30"))
    throw Error("Incorrect printed rehearsal list");
  const rehearsalRows = blob.content.split("\r\n");
  if (rehearsalRows.length !== 23 || !rehearsalRows[1].includes("#1") || !rehearsalRows[2].includes("#2") ||
      !rehearsalRows[1].includes("Missing time signature")) throw Error("Missing rehearsal reprise or fields");
  draftButtons().forEach(button => button.click());
  if (batches[0].join(",") !== "0,1,2,3,4,5,6,7,8,9" || batches[1].join(",") !== "10") throw Error("Incorrect draft grouping");
  const person = document.querySelector(".marked-service-songs select");
  person.value = "first";
  person.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => person.value === "first");
  renderDrafts("second");
  await waitFor(() => person.querySelector('option[value="second"]'));
  if (draftButtons().length || person.value !== "first") throw Error("Reassignment broadened reminder scope");
  person.value = "";
  person.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => draftButtons().length === 2);
  renderDrafts("second", true);
  await waitFor(() => draftMusic.textContent.includes("Missing key (0)"));
  for (const [value, expected] of [["flagged", 1], ["clear", 21]]) {
    draftMusic.value = value;
    draftMusic.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => document.querySelectorAll(".marked-service-songs .song-run-sheet-cue").length === expected);
    document.querySelector(".marked-service-songs .rehearsal-export").click();
    if (blob.content.split("\r\n").length !== expected + 1 || blob.content.includes("0:30") !== (value === "flagged"))
      throw Error("Combined rehearsal checks " + value);
  }
  const medley = { ...event, timePlan: [
    { ...event.timePlan[0], title: "Lead", durationMinutes: 4 },
    { ...event.timePlan[0], title: "Hidden", durationMinutes: 0, songRestricted: true },
    { ...event.timePlan[0], title: "Final", durationMinutes: 0 },
    { ...event.timePlan[0], title: "After", durationMinutes: 0, timing: "after" },
  ] };
  let target;
  root.render(<MarkedServiceSongs key="medley" departmentId="site" contacts={[]} events={[medley]}
    eventLabel={item => item.title} openCue={(item, index) => { target = [item, index]; }}
    catalog={new Map([["hymn", { id: "hymn", title: "Song", arrangements: [
      { id: "live", active: true, name: "Live", durationSeconds: 150 },
    ] }]])} />);
  await waitFor(() => !draftMusic.isConnected);
  const medleyFilter = document.querySelector(".marked-service-songs .song-details-filter");
  const playingTime = () => document.querySelector(".marked-service-songs .rehearsal-timing").textContent;
  if (playingTime() !== "Song cues (3) · Known playing time 7:30") throw Error("Incorrect reprise time " + playingTime());
  const jump = document.querySelector(".rehearsal-jump");
  if (jump.options.length !== 4 || !jump.options[2].textContent.includes("Final") || jump.textContent.includes("Hidden"))
    throw Error("Incorrect visible cue order");
  jump.value = "2";
  jump.dispatchEvent(new Event("change", { bubbles: true }));
  if (target?.[0] !== medley || target[1] !== 2) throw Error("Wrong reprise target");
  medleyFilter.value = "overrun";
  medleyFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelectorAll(".song-run-sheet-cue").length === 1);
  document.querySelector(".song-run-sheet-cue").click();
  if (target?.[0] !== medley || target[1] !== 2 || !document.querySelector(".song-service-cues").textContent.includes("1:00"))
    throw Error("Shared timing included a restricted song, another phase or the wrong reprise");
  if (playingTime() !== "Song cues (1) · Known playing time 2:30") throw Error("Filtered cue timing");
  medleyFilter.value = "unscheduled";
  medleyFilter.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelector(".song-run-sheet-cue")?.textContent.includes("After"));
  document.querySelector(".marked-service-songs .rehearsal-export").click();
  if (blob.content.split("\r\n").length !== 2 || !blob.content.includes("No scheduled minutes") ||
      !blob.content.includes("After") || /Hidden|Final|Lead/.test(blob.content)) throw Error("Incorrect untimed phase export");
  let roleDraft;
  root.render(<MarkedServiceSongs key="role-scope" departmentId="site"
    contacts={[{id:"me", firstName:"Sound"},{id:"second", firstName:"Visual"},{id:"direct", firstName:"Coordinator"}]}
    events={[{...event, positions:[audio,{...audio,name:"Video",contactId:"second"}],
      timePlan:[{...event.timePlan[0],responsibleContactIds:["direct"]},{...event.timePlan[0],title:"Audio only", responsiblePositions:["Audio"]}]}]}
    catalog={new Map([["hymn",{id:"hymn",title:"Song",arrangements:[{id:"live",active:true,name:"Live"}]}]])}
    eventLabel={item => item.title} openSlot={()=>{}} onPendingDraft={slots => {roleDraft=slots;}} />);
  await waitFor(() => !medleyFilter.isConnected);
  const roleNames = () => document.querySelector(".song-service-cues").textContent;
  if (!["Sound","Visual","Coordinator"].every(name => roleNames().includes(name))) throw Error("Missing shared cue staff");
  const roleFilter = document.querySelector(".rehearsal-role");
  roleFilter.value = [...roleFilter.options].find(option => option.textContent === "Video").value;
  roleFilter.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(() => document.querySelectorAll(".song-run-sheet-cue").length === 1);
  document.querySelector(".song-reminder-draft").click();
  if (!roleNames().includes("Visual") || /Sound|Coordinator/.test(roleNames())) throw Error("Wrong role assignees");
  if (roleDraft?.length !== 1 || roleDraft[0].index !== 1) throw Error("Reminder included another role");
  document.querySelector(".rehearsal-export").click();
  if (!blob.content.includes("Video") || /Audio|Moderation/.test(blob.content)) throw Error("Wrong rehearsal role export");
  let reads = 0;
  window.fetch = async (url, opts) => {
    if (url !== "/api/events/current/agenda-group-notes" || opts.headers["x-department-id"] !== "site")
      throw Error("Unexpected team note scope");
    reads++;
    return Response.json({columns:[{key:"audio",label:"Audio"},{key:"video",label:"Video"}],notes:[{itemId:"lead",category:"Audio",note:"Local mix"}],
      importedNotes:[{itemId:"lead",category:"Audio",note:"Imported mix"},{itemId:"secret",category:"Audio",note:"Hidden mix"}]});
  };
  function NoteRehearsal({account}) {
    const preference = useTeamPreference(account, "site");
    const [focus,setFocus] = React.useState(preference.preferred);
    return <MarkedServiceSongs departmentId="site" contacts={[]} noteView={()=>({...preference,focus,setFocus})}
    events={[{...event,timePlan:[{...event.timePlan[0],agendaItemId:"lead"},{...event.timePlan[1],agendaItemId:"secret"},
      {...event.timePlan[2],agendaItemId:"repeat"}, {...event.timePlan[2],title:"No stable ID"}]}]}
    catalog={new Map([["hymn",{id:"hymn",title:"Song",arrangements:[{id:"live",active:true,name:"Live"}]}]])}
    eventLabel={item=>item.title} openCue={(item,index)=>{target=[item,index];}} />;
  }
  root.render(<NoteRehearsal account="planner" />);
  await waitFor(()=>!roleFilter.isConnected);
  document.querySelector(".marked-service-songs").open = true;
  const notePanel = await waitFor(()=>document.querySelector(".rehearsal-team-notes"));
  if (reads) throw Error("Loaded notes before request");
  notePanel.open = true;
  const team = await waitFor(()=>notePanel.querySelector("select"));
  if (notePanel.textContent.includes("mix")) throw Error("Notes appeared before choosing team");
  for (const [value, expected] of [["local:audio","Local mix"],["import:Audio","Imported mix"]]) {
    team.value = value;
    team.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>notePanel.querySelector("p")?.textContent === expected);
    if (notePanel.querySelectorAll("p").length !== 1) throw Error("Wrong team notes");
  }
  const addLocal = notePanel.querySelector('input[type="checkbox"]:not(:checked)');
  addLocal.click();
  await waitFor(()=>notePanel.querySelectorAll(".rehearsal-note-cue p").length === 2);
  if (!notePanel.textContent.includes("Audio · Local mix") ||
      !notePanel.textContent.includes("Audio · ChurchTools · Imported mix") || notePanel.textContent.includes("Hidden mix"))
    throw Error("Mixed team source labels or restricted note");
  notePanel.querySelector(".rehearsal-note-cue button").click();
  if (target[1] !== 0) throw Error("Incorrect note target");
  document.querySelector(".rehearsal-export").click();
  if (blob.content.includes("mix")) throw Error("Team notes leaked into CSV");
  [...notePanel.querySelectorAll("button")].find(b => b.textContent.includes("Use this team")).click();
  await waitFor(()=>notePanel.textContent.includes("Clear default team"));
  notePanel.querySelector('input[type="checkbox"]:not(:checked)').click();
  const partialNotes = await waitFor(()=>[...notePanel.querySelectorAll("button")].find(b => b.textContent === "Some teams missing notes (1)"));
  partialNotes.click();
  await waitFor(()=>partialNotes.getAttribute("aria-pressed") === "true");
  if (notePanel.querySelector(".rehearsal-note-cue small bdi")?.textContent.trim() !== "Video" ||
      notePanel.querySelectorAll(".rehearsal-note-cue").length !== 1) throw Error("Wrong missing team for shared song");
  const missingNotes = [...notePanel.querySelectorAll("button")].find(b => b.textContent === "Without team notes (1)");
  missingNotes.click();
  await waitFor(() => notePanel.querySelector(".rehearsal-note-cue")?.textContent.includes("Reprise"));
  if (/mix|Hidden|No stable ID/.test(notePanel.textContent)) throw Error("Wrong team note gaps");
  notePanel.querySelector(".rehearsal-note-cue button").click();
  if (target[1] !== 2) throw Error("Incorrect missing note target");
  for (const account of ["other","planner"]) {
    root.render(<NoteRehearsal key={account} account={account} />);
    await waitFor(()=>!document.querySelector(".marked-service-songs").open);
    document.querySelector(".marked-service-songs").open = true;
    const restored = await waitFor(()=>document.querySelector(".rehearsal-team-notes"));
    restored.open = true;
    await waitFor(()=>restored.querySelector("select"));
    if (restored.querySelectorAll(".rehearsal-note-cue p").length !== (account === "planner" ? 2 : 0))
      throw Error("Team preference crossed accounts or failed to restore");
  }
  const oldFetch = window.fetch;
  window.fetch = (url, options) => url === "/api/events" ? Response.json([{ ...event, pastorNames: ["First Pastor"],
    positions: [{ name: "Pastor", assigneeName: "First Pastor" }, { name: "Pastor 2", assigneeName: "Second Pastor" },
      { name: "Pastor", assigneeName: "Declined Pastor", responseStatus: "declined" }] }]) : oldFetch(url, options);
  root.render(<ServicesEvents key="pastors" departmentId="site" departmentLocation="Hall" departmentTimeZone="UTC"
    canManage={false} accountId="pastor-viewer" contacts={[]} csrfToken="" onNotice={() => {}} />);
  const monthNames = await waitFor(() => document.querySelector(".schedule-calendar-event .event-gathering-leaders"));
  document.querySelector(".schedule-view-toggle button").click();
  const listNames = await waitFor(() => document.querySelector(".event-list-speakers"));
  for (const view of [monthNames, listNames]) {
    if (!view.textContent.includes("First Pastor") || !view.textContent.includes("Second Pastor") ||
        view.textContent.includes("Declined Pastor")) throw Error("Partial pastor summary " + view.textContent);
  }
  root.render(<OwnCalendarDuty matches={()=>true} event={{ positions:[
    { name:"Audio", canRespond:true, contactId:"me", churchToolsManaged:true },
    { name:"Video", canRespond:true, contactId:"me", churchToolsManaged:true, responseStatus:"pending" },
    { name:"Host", canRespond:true, contactId:"me" }
  ] }} />);
  await waitFor(()=>document.querySelector(".schedule-calendar-own-duty .is-assigned"));
  const assignedBadge = document.querySelector(".schedule-calendar-own-duty .is-assigned").textContent;
  const pendingBadge = document.querySelector(".schedule-calendar-own-duty .is-requested").textContent;
  if (!assignedBadge.includes("Audio") || /Video|Host/.test(assignedBadge) || pendingBadge.includes("Audio") ||
      !pendingBadge.includes("Video") || !pendingBadge.includes("Host")) throw Error("Incorrect duty badges");
  const originalHash = location.hash;
  const registration = { title:"Vigil",eventDate:"2026-12-31",startTime:"23:00",endTime:"00:30",location:"Hall",
    status:"registered",registrationOpen:true };
  window.fetch = async url=>Response.json(url.endsWith("/receipt") ? {...registration,location:"Receipt hall"}
    : url.endsWith("/vigil") ? registration : {});
  for(const mode of ["signup","receipt"]) {
    location.hash = mode==="receipt" ? "receipt="+"a".repeat(64) : "";
    root.render(<PublicEventRegistration key={mode} token="vigil" />);
    const details = await waitFor(()=>{
      const panel = document.querySelector(".public-registration-details");
      return panel?.textContent.includes(mode==="receipt"?"Receipt hall":"Hall") && panel;
    });
    if(!details.textContent.includes("2026") || !/23:00.*2027.*00:30/.test(details.textContent))
      throw Error("Wrong public overnight dates "+details.textContent);
  }
  location.hash = originalHash;
  root.unmount();
  document.body.textContent = "PASS personal duty month";
}
test().catch(error => { document.body.textContent = String(error); });
