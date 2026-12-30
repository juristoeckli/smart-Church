import "./text-download.mjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceStaffEmail, pendingStaffIndexes, canEmailAssignedStaff } from "../../src/ServiceStaffEmail";

const contacts = ["Lee", "Pat"].map(id => ({ id, firstName: id, lastName: "Example" }));
const events = ["First", "Second"].map((id, i) => ({
  id, title: id, eventDate: "2027-01-0" + (i + 1), startTime: "10:00",
  positions: [{ name: "Audio", contactId: contacts[i].id }],
}));
events[1].positions.push({ name: "Band", contactId: "Lee" }, { name: "Video", contactId: "Lee" });
const requests = [];
let reviewContents = false;
let previewLifetimeMs = 600000;
window.fetch = async (url, options) => {
  if (!url.endsWith("/preview")) throw Error("Only previews are permitted");
  requests.push(JSON.parse(options.body));
  if (reviewContents) return Response.json({
    previewLifetimeMs, emailConfigured:true, emailEligibleCount:2, previewToken:"review", sampleContactId:requests.at(-1).eventStaff.sampleContactId ?? "Pat",
    sampleEmail:{subject:"Ready",text:"Preview"},
    staffDeliveries:["Lee","Pat"].map((contactId,index)=>({contactId,eventIds:index ? ["Second"] : ["First","Second"],eventLinks:[
      ...(index ? [] : [{eventId:"First",agenda:true,attachments:true,duties:true,songCount:1}]), {
      eventId:"Second",agenda:index===0,attachments:index===1,songCount:index, ...(index===0 ? {duties:true} : {})
    }],agendaLinkCount:1-index,attachmentLinkCount:index,songListCount:index}))
  });
  return Response.json({ emailConfigured: true, emailEligibleCount: 1,
    staffDeliveries: [{ contactId: "Lee", eventIds: ["Second"], eventLinks: [{ eventId: "Second", agenda: true, attachments: false, duties: true, songCount: 3 }], agendaLinkCount: 1, attachmentLinkCount: 0, songListCount: 3 }],
    previewToken: "example",
    sampleEmail: { subject: "Example", text: "Test" } });
};
const tick = () => new Promise(resolve => setTimeout(resolve, 120));
const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
function input(el, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
async function check() {
  const root = createRoot(document.getElementById("root"));
  root.render(<ServiceStaffEmail event={events[0]} events={events}
    contacts={contacts} initialEventIds={events.map(event => event.id)} departmentId="site" csrfToken="" />);
  await tick();
  const search = document.querySelector('input[type="search"]');
  const actions = () => [...document.querySelectorAll(".event-staff-email-coverage > ul > li")].map(row => row.querySelectorAll("button"));
  if (!actions()[1][0].textContent.includes("(2)")) throw Error("Count people once across roles");
  const serviceFilter = document.querySelector(".staff-mail-service-filter");
  const selectService = async id => {
    serviceFilter.value = id;
    serviceFilter.dispatchEvent(new Event("change", {bubbles:true}));
    await tick();
  };
  await selectService("First");
  if (document.querySelectorAll(".event-staff-email-recipients input").length !== 1 ||
      document.querySelector(".event-staff-email-recipients").textContent.includes("Pat")) throw Error("Wrong service recipients");
  await selectService("Second");
  input(search, "Pat");
  await tick();
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  input(search, "Lee");
  await tick();
  button("Select matching dates only").click();
  await tick();
  await selectService("");
  input(search, "Video");
  await tick();
  const coverage = document.querySelector(".event-staff-email-coverage");
  coverage.open = true;
  if (!coverage.innerText.includes("No recipients selected") || !coverage.innerText.includes("Preview to check eligibility"))
    throw Error("Before preview, show empty events without assuming eligibility");
  for (const label of document.querySelectorAll("label")) {
    if (label.textContent.includes("Include signed-in") || label.textContent.includes("Include songs from") || label.textContent.includes("Include each recipient") || label.textContent.includes("Include response links")) label.querySelector("input").click();
  }
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Test");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (!requests[0]?.eventStaff.includeDutyLinks || requests[0]?.eventStaff.includeDuties !== true) throw Error("Missing duties in preview request");
  const choices = requests[0]?.eventStaff.recipientEvents;
  if (requests.length !== 1 || choices?.length !== 2 || choices.some(row => row.eventIds.join() !== "Second"))
    throw Error("Preview must keep hidden Pat and include only Lee's matching date");
  const rows = coverage.querySelectorAll(":scope > ul > li");
  if (rows.length !== 2 || !rows[0].innerText.includes("No recipients selected") ||
      !rows[1].innerText.includes("Selected (2) · Can receive email (1)") ||
      !rows[1].innerText.includes("Cannot receive this email") || !rows[1].innerText.includes("Video"))
    throw Error("Event coverage must count recipients once across roles and distinguish undeliverable contacts");
  if (!rows[1].innerText.includes("Response link included · Run sheet included · No attachment link · Songs (3)") ||
      rows[0].innerText.includes("Run sheet included")) throw Error("Incorrect link preview for selected date");
  const coverageFilter = coverage.querySelector("select");
  const showCoverage = async value => {
    coverageFilter.value = value;
    coverageFilter.dispatchEvent(new Event("change",{bubbles:true}));
    await tick();
  };
  if (!coverageFilter.textContent.includes("Some recipients eligible (1)") || !coverageFilter.textContent.includes("No recipients selected (1)"))
    throw Error("Wrong event coverage filter counts");
  await showCoverage("empty");
  if (rows[0].hidden || !rows[1].hidden) throw Error("Empty event filter");
  let exported;
  URL.createObjectURL = blob => { exported = blob; return "blob:review"; };
  HTMLAnchorElement.prototype.click = function () {
    if (!["staff-email-review.csv", "staff-email-follow-up.csv", "staff-email-duties.csv"].includes(this.download)) throw Error("Unexpected export");
  };
  coverage.querySelector(".staff-email-export").click();
  const emptyCsv = await exported.text();
  if (!emptyCsv.includes("No recipients selected") || emptyCsv.includes("Second") || emptyCsv.includes("Lee")) throw Error("Empty filter leaked recipients");
  await showCoverage("partial");
  coverage.querySelector(".staff-email-export").click();
  const partialCsv = await exported.text();
  if (partialCsv.split("\r\n").length !== 3 || partialCsv.includes("First") || !partialCsv.includes("Video") ||
      !partialCsv.includes("Cannot receive this email") || !partialCsv.includes("Can receive email") || !partialCsv.includes("Pat Example"))
    throw Error("Unexpected staff email export " + partialCsv);
  coverage.querySelector(".staff-email-follow-up").click();
  const followUp = await exported.text();
  if (followUp.split("\r\n").length !== 2 || !followUp.includes("Pat Example") || followUp.includes("Lee") ||
      !followUp.includes("Audio") || followUp.includes("First")) throw Error("Wrong follow-up list");
  if (!rows[0].hidden || rows[1].hidden || !button("Queue email") || requests.length !== 1)
    throw Error("Review filters must not alter the mail preview");
  button("All dates for selected people shown").click();
  await tick();
  if (button("Queue email") || requests.length !== 1) throw Error("Date changes must discard the old preview");
  if (coverage.querySelector(".staff-email-follow-up") || coverageFilter.value || !coverageFilter.textContent.includes("Eligibility unchecked (2)") || [...rows].some(row=>row.hidden))
    throw Error("Invalidated preview still filtered by eligibility");
  if (coverage.innerText.includes("Songs (3)") || coverage.innerText.includes("Run sheet included") || coverage.innerText.includes("Cannot receive this email") || coverage.innerText.includes("No recipients selected") ||
      !coverage.innerText.includes("Preview to check eligibility")) throw Error("Stale event eligibility");
  const dates = [...document.querySelectorAll(".event-staff-email-review input")];
  if (dates.length !== 2 || !dates.every(el => el.checked)) throw Error("Expected both dates restored");
  if (!actions()[0][1].disabled) throw Error("Video filter should prevent removing Audio");
  actions()[1][1].click();
  await tick();
  if (!rows[1].innerText.includes("Pat") || rows[1].innerText.includes("Lee") || !rows[0].innerText.includes("Lee"))
    throw Error("Removing one event must retain hidden people and other dates");
  input(search, "Audio");
  await tick();
  actions()[0][1].click();
  await tick();
  if (document.querySelector(".event-staff-email-review").textContent.includes("Lee") || !rows[0].innerText.includes("No recipients selected"))
    throw Error("Removing the last date must remove the recipient");
  input(search, "Video");
  await tick();
  actions()[1][0].click();
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (coverageFilter.value) throw Error("Stale partial filter reapplied to new preview");
  const final = requests[1]?.eventStaff.recipientEvents;
  if (final?.length !== 2 || final.some(row => row.eventIds.join() !== "Second")) throw Error("Unexpected recipients after date edits");
  actions()[1][1].click();
  await tick();
  if (button("Queue email") || requests.length !== 2) throw Error("Event edits require fresh preview");
  input(search, "");
  await tick();
  const pickOne = (row, label) => [...rows[row].querySelectorAll("button")].find(el=>el.getAttribute("aria-label")?.includes(label));
  const addLee = "Add for this event · Lee";
  const removeLee = "Remove for this event · Lee";
  rows[1].querySelector(".event-staff-email-unselected").open = true;
  if (rows[1].querySelectorAll(".event-staff-email-unselected button").length !== 1) throw Error("Repeated volunteer in matching list");
  pickOne(1,addLee).click();
  await tick();
  if (pickOne(0,removeLee) || !pickOne(1,removeLee)) throw Error("Individual addition leaked across dates");
  pickOne(0,addLee).click();
  await tick();
  pickOne(1,removeLee).click();
  await tick();
  if (!pickOne(0,removeLee) || pickOne(1,removeLee) || !pickOne(1,"Remove for this event · Pat") || requests.length!==2)
    throw Error("Individual removal changed a different date or recipient");
  pickOne(1,addLee).click();
  await tick();
  pickOne(1,"Remove for this event · Pat").click();
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (coverageFilter.value || !coverageFilter.textContent.includes("All selected recipients eligible (1)") ||
      !coverageFilter.querySelector('option[value="none"]')) throw Error("Missing full and zero eligibility counts");
  await showCoverage("none");
  if (rows[0].hidden || !rows[1].hidden) throw Error("Wrong undeliverable date");
  await showCoverage("all");
  if (!rows[0].hidden || rows[1].hidden) throw Error("Wrong deliverable date");
  await showCoverage("");
  pickOne(1,"Add for this event · Pat").click();
  await tick();
  // Keep both dates for Lee so the missing-content filter must narrow the preview.
  await tick();
  reviewContents = true;
  document.querySelector('button[type="submit"]').click();
  await tick();
  const checkLinks=document.querySelector('section[aria-label="Email preview"] option[value="attachments"]').parentElement;
  const review=checkLinks.closest("details");
  review.open=true;
  for(const [key,person] of [["duties","Pat"],["agenda","Pat"],["songs","Lee"],["attachments","Lee"]]){
    if (!checkLinks.querySelector('option[value="' + key + '"]')) throw Error("Missing preview filter " + key);
    checkLinks.value=key;
    checkLinks.dispatchEvent(new Event("change",{bubbles:true}));
    await tick();
    if(review.querySelectorAll("li").length!==1 || !review.querySelector("li").textContent.includes(person))
      throw Error("Wrong missing mail content filter "+key);
  }
  const dateLinks = review.querySelectorAll("li .staffing-person-link");
  if (dateLinks.length !== 1 || !dateLinks[0].textContent.includes("Second")) throw Error("Included an unaffected date");
  const previewCount = requests.length;
  dateLinks[0].click();
  await tick();
  if (!document.activeElement.closest(".event-staff-email-review")?.open || !document.activeElement.textContent.includes("Second") ||
      !document.activeElement.querySelector("input")?.checked || requests.length !== previewCount || !button("Queue email"))
    throw Error("Date shortcut changed draft or focused wrong service");
  review.querySelector("li button").click();
  await tick();
  if(requests.at(-1).eventStaff.sampleContactId!=="Lee" || requests.at(-1).personIds.length!==2 ||
      !document.body.textContent.includes("Sample for Lee")) throw Error("Wrong sample or changed recipients");
  const beforeCorrection = requests.length;
  const removeDate = review.querySelectorAll(".staff-preview-remove-date");
  if (removeDate.length !== 1 || !removeDate[0].getAttribute("aria-label").includes("Second"))
    throw Error("Preview correction offered an unrelated service");
  removeDate[0].click();
  await tick();
  if (requests.length !== beforeCorrection || button("Queue email") || !pickOne(0,"Remove for this event · Lee") ||
      !pickOne(1,"Add for this event · Lee") || !pickOne(1,"Remove for this event · Pat"))
    throw Error("Preview correction affected another recipient, retained preview or sent mail");
  pickOne(1,"Add for this event · Lee").click();
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const previousRequests = requests.length;
  input(search,"Pat");
  await tick();
  const trimRecipients = button("Remove recipients outside filters (1)");
  if (!trimRecipients || !button("Queue email")) throw Error("Filtering changed selection before explicit removal");
  trimRecipients.click();
  await tick();
  if (button("Queue email") || requests.length !== previousRequests || button("Remove recipients outside filters") ||
      !pickOne(1,"Remove for this event · Pat") || pickOne(0,"Remove for this event · Pat") ||
      document.querySelector(".event-staff-email-review").textContent.includes("Lee"))
    throw Error("Filtered removal lost dates, retained a recipient or kept an outdated preview");
  const twins = contacts.map(person => ({...person,firstName:"Chris",lastName:"Smith",email:"private@example.org"}));
  root.render(<ServiceStaffEmail key="duplicates" event={events[1]} events={events}
    contacts={twins} initialEventIds={["Second"]} departmentId="site" csrfToken="" />);
  await tick();
  const recipientList = document.querySelector(".event-staff-email-recipients");
  if (!recipientList.textContent.includes("Chris Smith · #Lee") || !recipientList.textContent.includes("Chris Smith · #Pat"))
    throw Error("Ambiguous mail recipients");
  const refSearch = document.querySelector('input[type="search"]');
  for (const id of ["Lee","Pat"]) {
    input(refSearch, "#" + id);
    await tick();
    const box = recipientList.querySelector("input");
    if (recipientList.querySelectorAll("input").length !== 1 || !recipientList.textContent.includes("#"+id))
      throw Error("Reference search included a different volunteer");
    if (!box.checked) box.click();
    await tick();
  }
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field,"Test");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const payload = requests.at(-1);
  if (payload.personIds.slice().sort().join() !== "Lee,Pat" || /#Lee|#Pat|private@example/.test(JSON.stringify(payload)) ||
      !document.body.textContent.includes("Sample for Chris Smith · #Pat"))
    throw Error("Duplicate recipient preview mismatch");
  const sample = document.querySelector('section[aria-label="Email preview"] option[value="Lee"]').parentElement;
  if (!sample.textContent.includes("#Lee") || !sample.textContent.includes("#Pat")) throw Error("Ambiguous sample options");
  sample.value = "Lee";
  sample.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  if (requests.at(-1).eventStaff.sampleContactId !== "Lee" || !document.body.textContent.includes("Sample for Chris Smith · #Lee"))
    throw Error("Sample did not switch to the selected contact");
  document.querySelector(".event-staff-email-coverage .staff-email-export").click();
  const duplicateReport = await exported.text();
  if (!duplicateReport.includes("Chris Smith · #Lee") || !duplicateReport.includes("Chris Smith · #Pat") ||
      duplicateReport.includes("private@example")) throw Error("Ambiguous duplicate report");
  const refreshComposer = async (people, meeting) => {
    root.render(<ServiceStaffEmail key="duplicates" event={meeting} events={[events[0],meeting]}
      contacts={people} initialEventIds={["Second"]} departmentId="site" csrfToken="" />);
    await tick();
  };
  const requireNewPreview = () => {
    if (button("Queue email") || document.querySelector('section[aria-label="Email preview"]'))
      throw Error("Outdated staff email remained actionable");
    if (document.querySelector("textarea[required]").value !== "Test")
      throw Error("Roster refresh erased message draft");
  };
  previewLifetimeMs = 350;
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (!button("Queue email")) throw Error("Fresh preview missing");
  await new Promise(resolve => setTimeout(resolve, 400));
  requireNewPreview();
  input(refSearch, "");
  await tick();
  if (!document.body.textContent.includes("Email preview expired") ||
      document.querySelectorAll(".event-staff-email-recipients input:checked").length !== 2)
    throw Error("Expiration lost recipients or prompt");
  input(refSearch, "#Pat");
  await tick();
  previewLifetimeMs = 600000;
  const songToggle = [...document.querySelectorAll("label")].find(label =>
    label.textContent.includes("Include songs from the run sheet")).querySelector("input");
  songToggle.click();
  await tick();
  const song = { songId: "song", arrangementId: "arrangement", title: "Hymn" };
  const musicalEvent = { ...events[1], timePlan: [song] };
  for (const change of [{ songRestricted: true }, { arrangementUnavailable: true }]) {
    await refreshComposer(twins, musicalEvent);
    document.querySelector('button[type="submit"]').click();
    await tick();
    if (!button("Queue email") || !requests.at(-1).eventStaff.includeSongList) throw Error("Missing song preview");
    await refreshComposer(twins, { ...musicalEvent, timePlan: [{ ...song, ...change }] });
    requireNewPreview();
    await refreshComposer(twins, musicalEvent);
    requireNewPreview();
  }
  songToggle.click();
  await refreshComposer(twins, events[1]);
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (!button("Queue email")) throw Error("Could not restore regular preview");
  await refreshComposer([{...twins[0],email:"updated@example.org"},twins[1]],events[1]);
  requireNewPreview();
  await refreshComposer(twins,events[1]);
  requireNewPreview();
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (!button("Queue email")) throw Error("Could not preview after contact update");
  const successfulPreview = window.fetch;
  window.fetch = async () => Response.json({error:"Preview unavailable"},{status:503});
  const switchSample = document.querySelector('section[aria-label="Email preview"] option[value="Lee"]').parentElement;
  switchSample.value = "Lee";
  switchSample.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  window.fetch = successfulPreview;
  requireNewPreview();
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (!button("Queue email")) throw Error("Could not retry failed sample preview");
  await refreshComposer(twins,{...events[1],room:"Auditorium",endTime:"12:00"});
  requireNewPreview();
  const remainingStaff = {...events[1], positions:events[1].positions.filter(slot => slot.contactId !== "Pat")};
  await refreshComposer(twins,remainingStaff);
  requireNewPreview();
  const removedWarning = document.querySelector(".staff-email-removed");
  if (!removedWarning?.textContent.includes("(1)") || !document.querySelector('button[type="submit"]').disabled)
    throw Error("Roster removal silently reduced email audience");
  await refreshComposer(twins,events[1]);
  if (recipientList.querySelector("input").checked) throw Error("Restored duty automatically selected a removed recipient");
  removedWarning.querySelector("button").click();
  await tick();
  if (document.querySelector('button[type="submit"]').disabled) throw Error("Cannot preview remaining staff");
  reviewContents=false;
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (requests.at(-1).personIds.join() !== "Lee" || !button("Queue email"))
    throw Error("Review did not preserve the remaining hidden recipient");
  const lastPreviewCount = requests.length;
  document.querySelector(".staff-preview-remove-date").click();
  await tick();
  if (button("Queue email") || requests.length !== lastPreviewCount ||
      !document.querySelector('button[type="submit"]').disabled || document.querySelector(".event-staff-email-recipients input:checked"))
    throw Error("Removing the final delivery left a sendable draft");
  async function refreshDates(schedule) {
    root.render(<ServiceStaffEmail key="lostDate" event={events[1]} events={schedule} contacts={contacts}
      initialEventIds={["Second","First"]} departmentId="site" csrfToken="" />);
    await tick();
  }
  await refreshDates([{...events[0], positions:[]},events[1]]);
  document.querySelector(".event-staff-email-recipients input").click();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Keep draft");
  await tick();
  const firstDuty = () => document.querySelector('.event-staff-email-review input[aria-label*="First"]');
  await refreshDates(events);
  if (firstDuty()?.checked !== false || !button("Selection reviewed") ||
      !document.querySelector('button[type="submit"]').disabled) throw Error("Additional date silently joined the draft");
  const changedLinks = document.querySelectorAll(".staff-email-changed-dates button");
  if (changedLinks.length !== 1 || !changedLinks[0].textContent.includes("Lee") || !changedLinks[0].textContent.includes("First"))
    throw Error("Wrong link for newly assigned date");
  changedLinks[0].click();
  if (document.activeElement !== firstDuty() || firstDuty().checked) throw Error("Date review changed the draft or missed the date");
  button("Selection reviewed").click();
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const retainedDates = requests.at(-1)?.eventStaff.recipientEvents;
  if (retainedDates?.length !== 1 || retainedDates[0].eventIds.join() !== "Second")
    throw Error("Additional date appeared in preview " + JSON.stringify(retainedDates));
  firstDuty().click();
  await tick();
  if (!firstDuty()?.checked || button("Queue email")) throw Error("Could not add the new date explicitly");
  await refreshDates([{...events[0], positions:[]},events[1]]);
  if (!document.querySelector(".staff-email-removed") || !document.querySelector('button[type="submit"]').disabled)
    throw Error("Partial assignment loss skipped review");
  await refreshDates(events);
  if (firstDuty()?.checked !== false) throw Error("Restored assignment silently rejoined email");
  document.querySelector(".staff-email-removed button").click();
  await tick();
  firstDuty().click();
  await tick();
  await refreshDates([{...events[0], cancelledAt:"2026-11-20"},events[1]]);
  if (!document.querySelector(".staff-email-removed") || !document.querySelector('button[type="submit"]').disabled)
    throw Error("Cancelled date skipped review");
  await refreshDates(events);
  document.querySelector(".staff-email-removed button").click();
  await tick();
  const beforeRetry = requests.length;
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (requests.length !== beforeRetry + 1 || requests.at(-1).eventStaff.eventIds.join() !== "Second" ||
      document.querySelector("textarea[required]").value !== "Keep draft")
    throw Error("Restored event rejoined email or draft lost");
  const team = Array.from({ length: 101 }, (_, i) => ({ id: String(i), firstName: "Person" + i, lastName: "Example" }));
  const series = [[0, 40], [40, 80], [80, 100], [100, 101], [0, 1]].map(([from, to], index) => ({
    ...events[0], id: "event" + index, eventDate: "2027-02-0" + (index + 1),
    positions: team.slice(from, to).map(person => ({ contactId: person.id, name: "Band" }))
  }));
  root.render(<ServiceStaffEmail key="limit" event={series[0]} events={series} contacts={team}
    initialEventIds={series.map(event => event.id)} departmentId="site" csrfToken="" />);
  await tick();
  for (const index of [0, 1, 2, 4]) {
    if (actions()[index][0].disabled) throw Error("Existing recipients may receive another date at the limit");
    actions()[index][0].click();
    await tick();
  }
  if (!actions()[3][2].disabled) throw Error("Individual selection exceeded recipient limit");
  if (!actions()[3][0].disabled || actions()[4][1].disabled) throw Error("100-person limit failed");
  actions()[2][1].click();
  await tick();
  if (actions()[3][0].disabled) throw Error("Limit must update after removing recipients");
  root.render(<ServiceStaffEmail key="filtered" event={events[0]} events={events} contacts={contacts}
    initialEventIds={["First", "Second"]} departmentId="site" csrfToken="" />);
  await tick();
  document.querySelector(".event-staff-email-recipients input").click();
  const response = document.querySelector('option[value="pending"]').parentElement;
  response.value = "pending";
  response.dispatchEvent(new Event("change", { bubbles: true }));
  input(document.querySelector('input[type="search"]'), "Band");
  await tick();
  const start = requests.length;
  button("Prepare reminders for matching duties (1)").click();
  await tick();
  if (requests.length !== start || !document.body.innerText.includes("Only selected pending duties") ||
      /Video|Pat Example/.test(document.body.innerText)) throw Error("Unexpected reminder scope");
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Reminder draft");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const scoped = requests[start]?.eventStaff;
  if (scoped?.pendingDuties?.length !== 1 || scoped.pendingDuties[0].index !== 1 ||
      scoped.pendingDuties[0].eventId !== "Second" || scoped.recipientEvents[0].eventIds.join() !== "Second" ||
      !scoped.includeDuties) throw Error("Incorrect filtered preview " + JSON.stringify(scoped));
  const accepted = [events[0], { ...events[1], positions: events[1].positions.map((role, i) =>
    i === 1 ? { ...role, sourceResponseStatus: "accepted" } : role) }];
  root.render(<ServiceStaffEmail key="filtered" event={accepted[0]} events={accepted} contacts={contacts}
    initialEventIds={["First", "Second"]} departmentId="site" csrfToken="" />);
  await tick();
  if (document.querySelector(".event-staff-email-recipients input") ||
      document.querySelector('button[type="submit"]:not(:disabled)') || requests.length !== start + 1)
    throw Error("Accepted duty remained eligible for a reminder");
  button("Restore previous selection").click();
  await tick();
  if (document.querySelector(".event-staff-email-recipients input")) throw Error("Accepted duty matched pending filter");
  input(document.querySelector('input[type="search"]'), "");
  await tick();
  if (document.body.innerText.includes("Only selected pending duties") ||
      !document.querySelector(".event-staff-email-recipients input").checked ||
      document.querySelector("textarea").value !== "Reminder draft") throw Error("Lost original draft");
  root.render(<ServiceStaffEmail key="pending" event={events[1]} events={events} contacts={contacts}
    pendingOnly initialEventIds={["Second"]} rosterMatches={(position, event, index) => event.id === "Second" && index === 1}
    departmentId="site" csrfToken="" />);
  await tick();
  if (!document.body.innerText.includes("Only selected pending duties") || document.body.innerText.includes("Add another event")
    || !document.body.innerText.includes("Lee Example · Band") || document.body.innerText.includes("Pat Example") || document.body.innerText.includes("Video")) throw Error("Pending scope " + document.body.innerText.slice(0, 300));
  const before = requests.length;
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Follow up");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const slots = requests[before]?.eventStaff.pendingDuties;
  if (!requests[before]?.eventStaff.includeDuties || slots?.length !== 1 || slots[0].eventId !== "Second" || slots[0].contactId !== "Lee" ||
    slots[0].index !== 1 || slots[0].name !== "Band" || requests[0].eventStaff.pendingDuties) throw Error("Wrong pending guard");
  const confirmed = { ...events[1], positions: [
    { name: "Audio", contactId: "Lee", sourceResponseStatus: "accepted", category:"Tech", staffingRoleId:"sound" },
    { name: "Band", contactId: "Lee", responseStatus: "pending" },
    { name: "Video", contactId: "Lee", responseStatus: "accepted" }
  ] };
  root.render(<ServiceStaffEmail key="combine" event={events[0]} events={events} contacts={contacts}
    dutyScope="mixed" initialEventIds={["First","Second"]} rosterMatches={() => true}
    departmentId="site" csrfToken="" />);
  await tick();
  const combineSearch = document.querySelector('input[type="search"]');
  input(combineSearch,"First");
  await tick();
  button("Select matching dates only").click();
  await tick();
  input(combineSearch,"Band");
  await tick();
  button("Add matching duties to selection").click();
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field,"Combined roles");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const combined = requests.at(-1).eventStaff;
  if (combined.recipientEvents.length !== 1 || combined.recipientEvents[0].contactId !== "Lee" ||
      combined.recipientEvents[0].eventIds.slice().sort().join() !== "First,Second" ||
      combined.pendingDuties.map(item => item.eventId + "/" + item.name).sort().join() !== "First/Audio,Second/Band")
    throw Error("Cross-date selection included unrelated people or roles " + JSON.stringify(combined));
  button("Remove matching duties (1)").click();
  await tick();
  if (button("Queue email") || button("Remove matching duties")) throw Error("Retained stale cross-date selection");
  document.querySelector('button[type="submit"]').click();
  await tick();
  const reduced = requests.at(-1).eventStaff;
  if (reduced.recipientEvents.length !== 1 || reduced.recipientEvents[0].eventIds.join() !== "First" ||
      reduced.pendingDuties.length !== 1 || reduced.pendingDuties[0].name !== "Audio")
    throw Error("Removing Band did not keep the first event's Audio duty");
  input(combineSearch,"First");
  await tick();
  button("Remove matching duties (1)").click();
  await tick();
  if (!document.querySelector('button[type="submit"]').disabled || button("Queue email"))
    throw Error("Removing final duty left a recipient selected");
  root.render(<ServiceStaffEmail key="confirmed" event={confirmed} events={[confirmed]} contacts={contacts}
    dutyScope="accepted" initialEventIds={["Second"]} rosterMatches={(_, item, index) => index < 2}
    departmentId="site" csrfToken="" />);
  await tick();
  if (!document.body.innerText.includes("Only selected confirmed duties") || !document.body.innerText.includes("Lee Example · Audio")
      || /Band|Video|Include response links/.test(document.body.innerText)) throw Error("Confirmed role scope");
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Confirmed team");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const guarded = requests.at(-1)?.eventStaff.pendingDuties;
  if (guarded?.length !== 1 || guarded[0].index !== 0 || guarded[0].expectedCategory !== "Tech" || guarded[0].expectedRoleId !== "sound" || guarded[0].expectedResponse !== "accepted")
    throw Error("Confirmed duty missing response guard");
  root.render(<ServiceStaffEmail key="mixed" event={confirmed} events={[confirmed]} contacts={contacts}
    dutyScope="mixed" initialEventIds={["Second"]} rosterMatches={(_, item, index) => index < 2}
    departmentId="site" csrfToken="" />);
  await tick();
  if (!document.body.innerText.includes("Only selected pending and confirmed duties") || document.body.innerText.includes("Video") ||
      document.querySelectorAll(".event-staff-email-recipients input").length !== 1) throw Error("Mixed recipient scope");
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Team update");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const mixedDuties = requests.at(-1)?.eventStaff.pendingDuties;
  if (mixedDuties?.length !== 2 || mixedDuties[0].expectedResponse !== "accepted" || mixedDuties[1].expectedResponse ||
      mixedDuties.map(role => role.name).join() !== "Audio,Band") throw Error("Wrong mixed duty guard");
  const dutyReport = async () => {
    document.querySelector(".staff-email-duty-export").click();
    return (await exported.text()).split("\r\n").slice(1);
  };
  const both = await dutyReport();
  if (both.length !== 2 || !both[0].includes('"1","Audio","Confirmed"') ||
      !both[1].includes('"2","Band","Awaiting response"') || /Video|@/.test(both.join()))
    throw Error("Wrong duty report " + both);
  const dutySearch = document.querySelector('input[type="search"]');
  for (const role of ["Band","Audio"]) {
    input(dutySearch,role);
    await tick();
    button("Select matching duties only").click();
    await tick();
    if (button("Queue email")) throw Error("Duty filter retained a prior preview");
    const report = await dutyReport();
    if (report.length !== 1 || !report[0].includes(role) || !report[0].includes("Preview to check eligibility"))
      throw Error("Filtered duty export included wrong selection or outdated eligibility " + report);
    document.querySelector('button[type="submit"]').click();
    await tick();
    const scoped = requests.at(-1).eventStaff.pendingDuties;
    if (scoped.length !== 1 || scoped[0].name !== role || scoped[0].index !== (role === "Audio" ? 0 : 1) ||
        scoped[0].expectedResponse !== (role === "Audio" ? "accepted" : undefined)) throw Error("Wrong same-date role selection " + role);
  }
  input(dutySearch,"Band");
  await tick();
  button("Add matching duties to selection").click();
  await tick();
  if (button("Queue email") || button("Add matching duties to selection") || (await dutyReport()).length !== 2)
    throw Error("Adding a role dropped an earlier duty or reused preview");
  document.querySelector('button[type="submit"]').click();
  await tick();
  if (requests.at(-1).eventStaff.pendingDuties.map(slot => slot.name).join() !== "Audio,Band")
    throw Error("Missing mixed response selection");
  button("Remove matching duties (1)").click();
  await tick();
  const remainingDuties = await dutyReport();
  if (button("Queue email") || remainingDuties.length !== 1 || !remainingDuties[0].includes("Audio"))
    throw Error("Removing Band also removed Audio on the same date");
  const revised = { ...confirmed, positions: confirmed.positions.map((role,index) => index === 1 ? {...role,name:"Piano"} : role) };
  root.render(<ServiceStaffEmail key="mixed" event={revised} events={[revised]} contacts={contacts}
    dutyScope="mixed" initialEventIds={["Second"]} rosterMatches={(_, item, index) => index < 2}
    departmentId="site" csrfToken="" />);
  await tick();
  const revisedSlot = document.querySelector('.event-staff-email-review input[aria-label*="Piano"]');
  if (!revisedSlot || revisedSlot.checked || !button("Selection reviewed") ||
      !document.querySelector('button[type="submit"]').disabled || button("Queue email"))
    throw Error("Changed role silently expanded the selection");
  const dutyLink = document.querySelector(".staff-email-changed-dates button");
  if (!dutyLink?.textContent.includes("Second")) throw Error("Missing link for new duty");
  dutyLink.click();
  if (document.activeElement !== revisedSlot || revisedSlot.checked) throw Error("Duty review missed the new position");
  button("Selection reviewed").click();
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const revisedDuties = requests.at(-1).eventStaff.pendingDuties;
  if (revisedDuties.length !== 1 || revisedDuties[0].name !== "Audio" || !button("Queue email"))
    throw Error("Review did not retain the unchanged duty");
  const unanswered = {...revised, positions: revised.positions.map((role,index) => index === 0
    ? {...role,responseStatus:"pending",sourceResponseStatus:"pending"} : role)};
  root.render(<ServiceStaffEmail key="mixed" event={unanswered} events={[unanswered]} contacts={contacts}
    dutyScope="mixed" initialEventIds={["Second"]} rosterMatches={(_, item, index) => index < 2}
    departmentId="site" csrfToken="" />);
  await tick();
  if (!button("Selection reviewed") || button("Queue email") ||
      !document.querySelector('.event-staff-email-review input[aria-label*="Audio"]').checked)
    throw Error("Changed response failed to require review or dropped the existing slot");
  const duplicate = { ...events[1], positions: [...events[1].positions, { name: "Band", contactId: "Lee" }] };
  root.render(<ServiceStaffEmail key="separate" event={duplicate} events={[duplicate, events[0]]} contacts={contacts}
    pendingOnly initialEventIds={["Second", "First"]} rosterMatches={position => position.contactId === "Lee"}
    departmentId="site" csrfToken="" />);
  await tick();
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Band reminder");
  document.querySelector('.event-staff-email-review input[aria-label*="First"]').click();
  await tick();
  const duty = index => document.querySelector('.event-staff-email-review input[aria-label$="#' + index + '"]');
  for (const index of [2, 3, 4]) {
    duty(index).click();
    await tick();
  }
  const submit = document.querySelector('button[type="submit"]');
  if (!submit.disabled || !document.body.textContent.includes("Choose at least one pending duty")) throw Error("Empty duties allowed");
  duty(4).click();
  await tick();
  const summary = document.querySelector(".event-staff-email-coverage").textContent;
  if (submit.disabled || !summary.includes("Band · #4") || /Video|Band · #2/.test(summary)) throw Error("Wrong duty review " + summary);
  submit.click();
  await tick();
  const exact = requests.at(-1)?.eventStaff.pendingDuties;
  if (exact?.length !== 1 || exact[0].name !== "Band" || exact[0].index !== 3) throw Error("Wrong same-name duty");
  duty(3).click();
  await tick();
  if (document.body.textContent.includes("Review planned emails")) throw Error("Old preview still available");
  const imported = { ...events[1], importedFrom: "churchtools" };
  const mixed = { ...events[1], positions: [{ ...events[1].positions[0], churchToolsManaged: true }, events[1].positions[1]] };
  if (pendingStaffIndexes(imported, contacts).size || !canEmailAssignedStaff([imported], contacts) ||
      [...pendingStaffIndexes(mixed, contacts)].join() !== "1") throw Error("Wrong imported reminder scope");
  root.render(<ServiceStaffEmail key="external" event={imported} events={[imported]} contacts={contacts}
    departmentId="site" csrfToken="" pendingOnly rosterMatches={(_, event, index) => index === 0} />);
  await tick();
  if (!document.querySelector(".event-staff-email-recipients")?.textContent.includes("Pat"))
    throw Error("Explicit external roster email unavailable");
  root.render(<ServiceStaffEmail key="unreported" event={mixed} events={[mixed]} contacts={contacts}
    departmentId="site" csrfToken="" />);
  await tick();
  const assignedFilter = document.querySelector('option[value="assigned"]')?.parentElement;
  if (!assignedFilter) throw Error("Missing assignment-only filter");
  assignedFilter.value = "assigned";
  assignedFilter.dispatchEvent(new Event("change",{bubbles:true}));
  await tick();
  const assignedText = document.querySelector(".event-staff-email-recipients")?.textContent;
  if (!assignedText?.includes("Pat") || assignedText.includes("Lee") || !assignedText.includes("Assigned"))
    throw Error("Wrong assignment-only recipients " + assignedText);
  root.render(<ServiceStaffEmail key="pending-filter" event={mixed} events={[mixed]} contacts={contacts}
    departmentId="site" csrfToken="" pendingOnly rosterMatches={()=>true} />);
  await tick();
  const pendingText = document.querySelector(".event-staff-email-recipients")?.textContent;
  if (!pendingText?.includes("Lee") || pendingText.includes("Pat")) throw Error("Unreported duties treated as pending");
  const reminderRef = React.createRef();
  root.render(<ServiceStaffEmail key="agenda" reminderRef={reminderRef} event={events[1]} events={events}
    contacts={contacts} departmentId="site" csrfToken="" />);
  await tick();
  for (const [slot, expected, excluded] of [[0, "Pat", "Lee"], [1, "Lee", "Pat"]]) {
    reminderRef.current(new Set([slot]));
    await tick();
    document.querySelector(".event-staff-email-coverage .staff-email-export").click();
    const reminderCsv = await exported.text();
    if (!reminderCsv.includes(expected) || reminderCsv.includes(excluded) || reminderCsv.includes("Video") ||
        !reminderCsv.includes("Preview to check eligibility") || !reminderCsv.includes("#" + (slot + 1)))
      throw Error("Single-event review included unrelated positions " + reminderCsv);
    const list = document.querySelector(".event-staff-email-recipients");
    if (!list?.textContent.includes(expected) || list.textContent.includes(excluded) ||
        list.querySelectorAll("input:checked").length !== 1) throw Error("Stale reminder selection " + list?.textContent);
  }
  reminderRef.current(new Set([0, 999]));
  await tick();
  if (document.querySelector(".event-staff-email-recipients input:checked")) throw Error("Partial selection after roster change");
  const simultaneous = ["Chapel", "Hall", "Hall"].map((room, i) => ({
    ...events[0], id: "internal-service-" + i, title: "Sunday", location: "Main", room, endTime: "11:15",
  }));
  const simultaneousView = rows => root.render(<ServiceStaffEmail key="parallel-services" event={simultaneous[0]}
    events={rows} contacts={contacts} initialEventIds={simultaneous.map(item=>item.id)} departmentId="site" csrfToken="" />);
  simultaneousView(simultaneous);
  await tick();
  const optionLabels = () => [...document.querySelectorAll(".staff-mail-service-filter option")].slice(1).map(option=>option.textContent);
  const services = optionLabels();
  if (new Set(services).size !== 3 || services.some(label=>!label.includes("10:00–11:15") || /internal-service/.test(label)))
    throw Error("Unclear service choices " + services);
  simultaneousView([...simultaneous].reverse());
  await tick();
  if (services.join() !== optionLabels().join()) throw Error("Unstable service labels");
  const roomSearch = document.querySelector('input[type="search"]');
  input(roomSearch, "Chapel");
  await tick();
  button("Select matching dates only").click();
  await tick();
  const reviewPanel = document.querySelector(".event-staff-email-coverage");
  reviewPanel.querySelector(".staff-email-export").click();
  const report = await exported.text();
  if (!services.every(label=>report.includes(label)) || report.includes("internal-service") ||
      !report.split("\r\n").some(line=>line.includes("Chapel") && line.includes("Lee")) ||
      report.split("\r\n").some(line=>line.includes("Hall") && line.includes("Lee"))) throw Error("Wrong room export " + report);
  document.body.textContent = "PASS staff mail dates";
}
check().catch(error => { document.body.textContent = String(error); });
