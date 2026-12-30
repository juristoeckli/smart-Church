import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { fitFixedSlots, missingCueTimes } from "../../src/RunSheetTimingReview";
import { MarkedEventCancellation } from "../../src/MarkedEventCancellation";
import { ServicesEvents } from "../../src/ServicesEvents";

const timeline = { startTime: "23:45", endTime: "00:45", timePlan: [
  { durationMinutes: 15 }, { isSectionHeading: true }, { songId: "song", durationMinutes: 0 },
  {}, { durationMinutes: 5 }, { startTime: "00:20", durationMinutes: 10 }, { durationMinutes: 20 }, {},
] };
const filled = [...missingCueTimes(timeline)];
if (JSON.stringify(filled) !== JSON.stringify([[0,"23:45"],[2,"00:00"],[3,"00:00"],[6,"00:30"]])) throw Error("Overnight schedule " + JSON.stringify(filled));
if (missingCueTimes({ ...timeline, isAllDay: true }).size ||
    missingCueTimes({ ...timeline, timePlan: [{ timing: "service" }] }).size ||
    missingCueTimes({ ...timeline, timePlan: [{ songRestricted: true }, {}] }).size) throw Error("Ineligible plan");
const fixedPlan = { ...timeline, timePlan: [
  { startTime: "23:58", durationMinutes: 10 },
  { startTime: "23:59", durationMinutes: 0, songId: "reprise" },
  { startTime: "00:02", durationMinutes: 8 },
  { startTime: "00:02", durationMinutes: 7 },
  { startTime: "00:40", durationMinutes: 12 },
  { startTime: "00:45", durationMinutes: 3 },
] };
if (JSON.stringify([...fitFixedSlots(fixedPlan)]) !== "[[0,4],[4,5]]" ||
    fitFixedSlots({ ...fixedPlan, isAllDay: true }).size ||
    fitFixedSlots({ ...fixedPlan, timePlan: [...fixedPlan.timePlan, { songRestricted: true }] }).size ||
    fitFixedSlots({ ...fixedPlan, timePlan: [...fixedPlan.timePlan, { timing: "service" }] }).size)
  throw Error("Unsafe fixed-slot correction");
const requests = [];
let submitted;
const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
const today = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
const previousMonth = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1, 15);
const gathering = (id, title, eventDate) => ({ id, title, eventDate, kind: "service", location: "Hall", startTime: "10:00", endTime: "11:00", isAllDay: false, positions: [], assetIds: [], timePlan: [] });
const events = [gathering("today", "Today service", today), gathering("past", "Yesterday service", yesterday), gathering("previous", "Previous month service", previousMonth.toISOString().slice(0, 10))];
events.push({ ...gathering("imported", "Imported service", today), timePlan: [
  { title: "Opening", songId: "known" }, { title: "Unknown", songId: "missing" },
  { title: "Private", songId: "restricted", songRestricted: true },
], importedFrom: "churchtools", pastorNames: ["Pastor Example"], positions: [
  { name: "Audio", category: "Sound", sourceAssigneeName: "Guest Example", sourceResponseStatus: "accepted" },
  { name: "Pastor", sourcePastorName: "Pastor Example" },
  { name: "Audio", category: "Stream", sourceAssigneeName: "Guest Example", sourceResponseStatus: "pending" },
  { name: "Pfarrer", contactId: "second-pastor" },
] });
window.fetch = async (url, options) => {
  if (url === "/api/events" && options?.method === "POST") {
    submitted = JSON.parse(options.body);
    return Response.json({ error: "Test submission captured" }, { status: 400 });
  }
  requests.push(String(url));
  const path = String(url).split("?")[0];
  if (path === "/api/events") return Response.json(events);
  if (path === "/api/service-plan-templates") throw Error("Template server unavailable");
  if (path === "/api/worship/songs" && options.headers["x-department-id"] === "restricted-site")
    return Response.json({ error: "Forbidden" }, { status: 403 });
  if (path === "/api/worship/songs" && requests.filter(url => url === path).length <= 2)
    return Response.json({ error: "Unavailable" }, { status: 503 });
  if (path === "/api/worship/songs") return Response.json([{ id: "known", title: "Catalog song", active: true, arrangements: [] }]);
  return ["/api/resources", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps",
    "/api/events/volunteer-qualifications"].includes(path) ? Response.json([]) : Response.json({}, { status: 404 });
};
const root = createRoot(document.getElementById("root"));
const props = { accountId: "manager", departmentLocation: "Test", departmentTimeZone: "Europe/Zurich",
  contacts: [{id:"second-pastor", firstName:"Second", lastName:"Example"}], canManage: true, csrfToken: "", onNotice() {} };
const month = () => [...document.querySelectorAll("button")].find(button => button.textContent === "Month");
const list = () => [...document.querySelectorAll("button")].find(button => button.textContent === "List");
const dateTab = label => [...document.querySelectorAll('.event-toolbar-dates [role="tab"]')].find(button => button.textContent.startsWith(label));
const calendarHas = title => [...document.querySelectorAll(".schedule-calendar-event")].some(button => button.textContent.includes(title));
flushSync(() => root.render(<ServicesEvents {...props} departmentId="" />));
if (month() || requests.length || !document.querySelector('[role="status"]')) throw Error("Schedule mounted before location");
flushSync(() => root.render(<ServicesEvents {...props} departmentId="site" />));
if (month()?.getAttribute("aria-pressed") !== "true") throw Error("Month is not the default schedule view");
if (dateTab("All")?.getAttribute("aria-selected") !== "true") throw Error("Month must include past events by default");
list().click();
async function checkSchedule() {
  if (list()?.getAttribute("aria-pressed") !== "true") throw Error("Lost early List selection");
  if (dateTab("Upcoming")?.getAttribute("aria-selected") !== "true") throw Error("List must still default to upcoming events");
  flushSync(() => [...document.querySelectorAll("button")].find(button => button.textContent === "Workload").click());
  for (const [role, index, name] of [["Stream", 2, "Guest Example"], ["Pastor", 1, "Pastor Example"], ["Sound", 0, "Guest Example"]]) {
    const duty = [...document.querySelectorAll(".event-workload li")].find(row => row.textContent.includes(role));
    if (!duty) throw Error("Missing imported workload duty " + role);
    duty.closest("details").open = true;
    flushSync(() => duty.querySelector("button").click());
    await new Promise(resolve => setTimeout(resolve, 80));
    const row = document.activeElement;
    if (row.id !== "event-role-row-" + index || !row.textContent.includes(name))
      throw Error("Imported duty focus " + role + " " + row.outerHTML.slice(0, 240));
    const speakers = row.closest(".event-details-modal").querySelectorAll(".event-speakers dd button");
    if (speakers.length !== 2 || !speakers[0].textContent.startsWith("Pastor Example") ||
        !speakers[1].textContent.startsWith("Second Example") || speakers[0].title !== "Pastor #2" ||
        speakers[1].title !== "Pfarrer #4") throw Error("Incomplete pastor summary in event details");
    if (role === "Stream") {
      const audioLinks = row.closest(".event-details-modal").querySelectorAll(".event-team-highlight button");
      if (audioLinks.length !== 2 || !audioLinks[0].innerText.includes("Sound · Audio #1") ||
          !audioLinks[1].innerText.includes("Stream · Audio #3")) throw Error("Indistinguishable audio assignments");
      for (const [i, link] of [...audioLinks].entries()) {
        link.click();
        if (document.activeElement.id !== "event-role-row-" + (i * 2)) throw Error("Wrong duplicate audio shortcut");
      }
      const retry = document.querySelector(".song-catalog-notice button");
      if (!retry || document.querySelector(".unavailable-song-cues")) throw Error("Catalog outage mistaken for missing songs");
      retry.click();
      await new Promise(resolve => setTimeout(resolve, 80));
      const repeatRetry = document.querySelector(".song-catalog-notice button");
      if (!repeatRetry || document.activeElement !== repeatRetry) throw Error("Retry focus lost after another outage");
      repeatRetry.click();
      await new Promise(resolve => setTimeout(resolve, 80));
      if (document.querySelector(".song-catalog-notice") || requests.filter(url => url === "/api/worship/songs").length !== 3 ||
          requests.filter(url => url === "/api/service-plan-templates").length !== 1) throw Error("Catalog retry scope");
    }
    const songs = document.querySelector("#event-detail-songs");
    if (!songs?.querySelector("summary").textContent.includes("Songs unavailable in this catalog (1)"))
      throw Error("Missing catalog warning or restricted item counted");
    if (role !== "Stream") songs.open = true;
    await new Promise(resolve => setTimeout(resolve, 50));
    if (!songs.textContent.includes("Catalog song") || !songs.querySelector(".unavailable-song-cues")?.textContent.includes("#2") ||
        songs.textContent.includes("Private")) throw Error("Song catalog failed independently " + songs.textContent.slice(0,180));
    if (role === "Stream" && (!songs.open || document.activeElement !== songs.querySelector("summary")))
      throw Error("Catalog retry lost keyboard focus");
    flushSync(() => [...row.closest(".event-details-modal").querySelectorAll("button")].find(button => button.textContent === "Close").click());
    if (document.querySelector(".event-details-modal")) throw Error("Event did not close");
    if (document.activeElement !== duty.querySelector("button")) throw Error("Lost workload focus " + role);
  }
  flushSync(() => month().click());
  const toggle = document.querySelector(".calendar-roster-toggle input");
  flushSync(() => toggle.click());
  const team = name => [...document.querySelectorAll(".calendar-roster-team")].find(row => row.querySelector("bdi").textContent === name);
  if (!team("Sound")?.innerText.includes("Audio #1") || !team("Stream")?.innerText.includes("Audio #3"))
    throw Error("Month did not distinguish the two Audio teams");
  team("Sound").querySelector("summary").click();
  if (team("Sound").open || !team("Stream").open) throw Error("Calendar teams did not collapse independently");
  flushSync(() => team("Stream").querySelector("button").click());
  await new Promise(resolve => setTimeout(resolve, 80));
  if (document.activeElement.id !== "event-role-row-2") throw Error("Month opened the wrong Audio duty");
  flushSync(() => [...document.querySelector(".event-details-modal").querySelectorAll("button")].find(button => button.textContent === "Close").click());
  flushSync(() => toggle.click());
  if (!calendarHas("Today service") || (yesterday.startsWith(today.slice(0, 7)) && !calendarHas("Yesterday service"))) throw Error("Month omitted gatherings earlier this month");
  flushSync(() => document.querySelector('.schedule-calendar-toolbar button[aria-label="Previous month"]').click());
  if (!calendarHas("Previous month service")) throw Error("Previous month omitted past gatherings");
  flushSync(() => dateTab("Upcoming").click());
  if (calendarHas("Previous month service")) throw Error("Explicit upcoming filter was ignored");
  flushSync(() => dateTab("All").click());
  if (!calendarHas("Previous month service")) throw Error("All filter did not restore past gatherings");
  flushSync(() => list().click());
  if (dateTab("Upcoming")?.getAttribute("aria-selected") !== "true") throw Error("Calendar filter incorrectly changed the list filter");
  flushSync(() => document.querySelector(".event-heading-actions .button-primary").click());
  const repeat = document.querySelector('select[name="recurrence"]');
  const form = repeat.form;
  form.elements.title.value = "Sunday";
  const add = [...form.querySelectorAll("button")].find(el => el.textContent.trim() === "Add item");
  const fill = (field, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
    flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
  };
  for (const [title, time] of [["Welcome", "10:00"], ["Message", "10:07"]]) {
    flushSync(() => add.click());
    const row = [...form.querySelectorAll(".service-timeplan-row")].at(-1);
    fill(row.querySelector('[aria-label="Time plan item"]'), title);
    fill(row.querySelector('[type="time"]'), time);
    fill(row.querySelector("[data-plan-duration]"), "10");
  }
  const start = form.querySelector(".service-timeplan-row input[type=time]");
  fill(start, "");
  const preview = form.querySelector(".run-sheet-fill-times");
  const changes = preview?.querySelector(":scope > ul");
  if (!changes?.textContent.includes("10:00 · Welcome") || changes.textContent.includes("Message") || start.value)
    throw Error("Incorrect draft preview");
  const warning = preview.querySelector(".draft-timing-impact");
  if (!warning?.textContent.includes("Overlap · 3 min") || !warning.textContent.includes("#2 Message"))
    throw Error("Missing preview of fixed start conflict");
  preview.open = true;
  flushSync(() => preview.querySelector("button").click());
  if (start.value !== "10:00" || form.querySelectorAll(".service-timeplan-row input[type=time]")[1].value !== "10:07" || submitted || form.querySelector(".run-sheet-fill-times")) throw Error("Failed draft fill");
  const timing = form.querySelector(".run-sheet-timing");
  if (!timing?.textContent.includes("Overlap · 3 min")) throw Error("Missing draft overlap");
  timing.open = true;
  timing.querySelector("button").click();
  const duration = form.querySelector('[data-plan-duration="0"]');
  if (document.activeElement !== duration) throw Error("Wrong duration target");
  flushSync(() => timing.querySelector(".button-secondary").click());
  if (duration.value !== "7" || form.querySelector(".run-sheet-timing") || submitted) throw Error("Draft correction");
  fill(form.elements.endTime, "10:15");
  if (!form.querySelector(".run-sheet-timing")?.textContent.includes("Past event end · 2 min")) throw Error("End change ignored");
  fill(form.elements.endTime, "10:17");
  if (form.querySelector(".run-sheet-timing")) throw Error("Stale overrun");
  fill(duration, "10");
  fill(form.elements.endTime, "10:15");
  const bulk = form.querySelector(".fit-fixed-slots");
  if (!bulk?.textContent.includes("10 → 7 min") || !bulk.textContent.includes("10 → 8 min") || duration.value !== "10")
    throw Error("Missing overlap and event end preview");
  flushSync(() => bulk.querySelector("button").click());
  const secondDuration = form.querySelector('[data-plan-duration="1"]');
  if (duration.value !== "7" || secondDuration.value !== "8" || form.querySelector(".run-sheet-timing") ||
      start.value !== "10:00" || form.querySelectorAll(".service-timeplan-row input[type=time]")[1].value !== "10:07" || submitted)
    throw Error("Bulk timing correction moved starts or saved the draft");
  fill(secondDuration, "10");
  fill(form.elements.endTime, "10:17");
  repeat.value = "weekly";
  flushSync(() => repeat.dispatchEvent(new Event("change", { bubbles: true })));
  const skip = form.querySelector('[name="recurrenceExcludedDate"]');
  flushSync(() => skip.click());
  flushSync(() => form.querySelector(".event-recurrence-controls li button").click());
  const moved = form.querySelector('[name^="recurrenceMove:"]');
  const from = moved.value;
  const to = new Date(Date.parse(from) - 86400000).toISOString().slice(0, 10);
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(moved, to);
  flushSync(() => moved.dispatchEvent(new Event("input", { bubbles: true })));
  form.requestSubmit();
  if (submitted?.timePlan?.[0]?.startTime !== "10:00" || submitted.timePlan[1].startTime !== "10:07" || submitted.timePlan[0].durationMinutes !== 7 || submitted?.recurrence?.interval !== "weekly" ||
      submitted.recurrence.movedDates?.[0]?.from !== from || submitted.recurrence.movedDates?.[0]?.to !== to ||
      submitted.recurrence.excludedDates?.join() !== skip.value ||
      submitted.recurrence.endDate !== form.elements.recurrenceEndDate.value)
    throw Error("Missing recurrence in event submission " + JSON.stringify(submitted) + form.querySelector(":invalid")?.name);
  flushSync(() => root.render(<ServicesEvents {...props} departmentId="restricted-site" />));
  await new Promise(resolve => setTimeout(resolve, 150));
  flushSync(() => [...document.querySelectorAll("button")].find(button => button.textContent === "Workload").click());
  const restrictedDuty = [...document.querySelectorAll(".event-workload li")].find(row => row.textContent.includes("Stream"));
  if (!restrictedDuty) throw Error("Missing workload after department change");
  flushSync(() => restrictedDuty.querySelector("button").click());
  await new Promise(resolve => setTimeout(resolve, 80));
  const restrictedEvent = document.querySelector(".event-details-modal");
  if (!restrictedEvent?.textContent.includes("Imported service") || restrictedEvent.textContent.includes("Catalog song") ||
      restrictedEvent.querySelector("#event-detail-songs, .song-catalog-notice, .unavailable-song-cues"))
    throw Error("Catalog denial leaked previous department songs or offered a retry");
  const importedIndex = events.findIndex(event => event.id === "imported");
  const refreshSchedule = async canManage => {
    const count = requests.filter(url => url === "/api/events").length;
    flushSync(() => root.render(<ServicesEvents {...props} departmentId="restricted-site" canManage={canManage} />));
    await new Promise(resolve => setTimeout(resolve, 100));
    if (requests.filter(url => url === "/api/events").length <= count) throw Error("Schedule did not reload");
  };
  events[importedIndex] = {...events[importedIndex], pastorNames:["Updated Leader"],
    positions:[{name:"Pastor", assigneeName:"Updated Leader"}, {name:"Video", assigneeName:"New Operator"}]};
  await refreshSchedule(false);
  const refreshed = document.querySelector(".event-details-modal");
  if (!refreshed?.textContent.includes("Updated Leader") || !refreshed.textContent.includes("New Operator") ||
      /Pastor Example|Guest Example|Second Example/.test(refreshed.textContent))
    throw Error("Open event retained previous pastor after refresh");
  const normalFetch = window.fetch;
  async function holdRetry(canManage, response) {
    window.fetch = async (url, options) => {
      if (url !== "/api/events") return normalFetch(url, options);
      requests.push(url);
      return Response.json({error:"Offline"}, {status:503});
    };
    await refreshSchedule(canManage);
    if (!document.querySelector(".event-details-modal")?.textContent.includes("Updated Leader"))
      throw Error("Failed request dismissed the last successful roster");
    let release;
    window.fetch = (url, options) => url === "/api/events"
      ? new Promise(resolve => { release = () => resolve(response); })
      : normalFetch(url, options);
    flushSync(() => document.querySelector(".event-retry").click());
    window.fetch = normalFetch;
    return release;
  }
  const releaseRetry = await holdRetry(true, Response.json(events));
  const failRetry = await holdRetry(false, Response.json({error:"Stale error"}, {status:503}));
  events[importedIndex] = {...events[importedIndex], pastorNames:["Latest Leader"],
    positions:[{name:"Pastor", assigneeName:"Latest Leader"}]};
  await refreshSchedule(true);
  releaseRetry();
  failRetry();
  await new Promise(resolve => setTimeout(resolve, 80));
  const latest = document.querySelector(".event-details-modal");
  if (!latest?.textContent.includes("Latest Leader") || latest.textContent.includes("New Operator"))
    throw Error("Slow retry overwrote newer staffing");
  if (document.querySelector(".event-retry")) throw Error("Slow failure replaced successful schedule");
  events.splice(importedIndex, 1);
  await refreshSchedule(false);
  if (document.querySelector(".event-details-modal")) throw Error("Removed event retained stale staffing");
  const marked = ["a", "b", "c", "d", "outside", "imported"].map((id, i) => ({
    ...gathering(id, id, today), rosterRevision: "100." + i, registrationCount: [2,3,0,0,20,30][i], registrationWaitlistCount: [0,0,0,4,20,30][i], importedFrom: i === 5 ? "churchtools" : undefined,
    positions: [{ name: "Audio", contactId: "lee", responseStatus: "accepted" },
      { name: "Declined", contactId: "pat", responseStatus: "declined" },
      { name: "", contactId: "pat" }, { name: "Vacant" }],
  }));
  flushSync(() => root.render(<MarkedEventCancellation reload={async onLoaded => onLoaded([
      ...marked.map(item => item.id === "b" ? {...item,registrationCount:5,rosterRevision:"101.1"} : item),
      {...marked[0],id:"added"},
    ])} directory={new Map([["lee","Lee"],["pat","Pat"]])}
    swaps={[{ id:"one", event_id:"a", target_event_id:"c", status:"pending" },
      { id:"old", event_id:"b", target_event_id:"d", status:"accepted" }]}
    events={marked} visibleIds={["a","b","c","d","imported"]} departmentId="site" csrfToken="test" onCancelled={() => {}} />));
  flushSync(() => document.querySelector("#root button").click());
  const dialog = document.querySelector("dialog[open]");
  const impact = dialog.querySelector(".cancellation-impact");
  if (!impact.textContent.includes("Visible assignments (4) · Linked volunteers (1) · Visible pending swaps (1)") ||
      /Pat|Vacant|outside|imported/.test(impact.textContent)) throw Error("Wrong cancellation impact");
  const waiting = dialog.querySelector(".cancellation-waiting");
  if (!waiting.textContent.includes("Waiting list (4)")) throw Error("Waiting count includes unselected dates");
  flushSync(() => waiting.querySelector("button").click());
  if (dialog.querySelector(".cancellation-waiting") || dialog.querySelectorAll("input:checked").length !== 3)
    throw Error("Waiting-only date still selected");
  flushSync(() => dialog.querySelectorAll("input[type=checkbox]")[3].click());
  const registrations = dialog.querySelector(".cancellation-registrations");
  if (!registrations.textContent.includes("Active registrations (5)") ||
      !registrations.textContent.includes("Uncheck dates with registrations (2)")) throw Error("Incorrect registration scope");
  flushSync(() => registrations.querySelector("button").click());
  const checks = [...dialog.querySelectorAll("input[type=checkbox]")];
  if (checks.map(input => Number(input.checked)).join("") !== "00110" ||
      dialog.querySelector(".cancellation-registrations")) throw Error("Did not leave registered dates out");
  flushSync(() => checks[0].click());
  flushSync(() => checks[1].click());
  const omit = [...dialog.querySelectorAll("button")].find(el => el.textContent.includes("Uncheck dates with pending swaps (2)"));
  flushSync(() => omit.click());
  if (impact.querySelectorAll("li").length !== 2 || impact.textContent.includes("pending swaps") ||
      [...dialog.querySelectorAll("input[type=checkbox]")].map(input => Number(input.checked)).join("") !== "01010" ||
      requests.some(path => path.endsWith("/cancel"))) throw Error("Unsafe cancellation selection");
  let cancellation, cancellationWrites = 0;
  window.fetch = async (url, options) => {
    cancellationWrites++;
    cancellation = JSON.parse(options.body);
    return Response.json({ error: "Review again" }, { status: 409 });
  };
  fillReason();
  function fillReason() {
    const reason = dialog.querySelector("textarea");
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(reason, "Weather");
    flushSync(() => reason.dispatchEvent(new Event("input", { bubbles: true })));
  }
  dialog.querySelector("form").requestSubmit();
  if (cancellation?.selectedEvents.map(item => item.id + ":" + item.rosterRevision).join() !== "b:100.1,d:100.3" ||
      cancellation.selectedEvents.map(item => item.registrationWaitlistCount).join() !== "0,4" ||
      cancellation.selectedEvents.map(item => item.registrationCount).join() !== "3,0" || JSON.stringify(cancellation).includes("Lee")) throw Error("Incorrect cancellation snapshot");
  await new Promise(resolve => setTimeout(resolve, 80));
  const reload = dialog.querySelector(".cancel-review-refresh");
  if (!reload || !dialog.querySelector("button[type=submit]").disabled) throw Error("Stale review still actionable");
  dialog.querySelector("form").requestSubmit();
  flushSync(() => reload.click());
  await new Promise(resolve => setTimeout(resolve, 80));
  if (cancellationWrites !== 1 || dialog.querySelector("textarea").value !== "Weather" ||
      checks.map(input => Number(input.checked)).join("") !== "00010" ||
      !dialog.querySelector(".cancel-date-changed") || !dialog.textContent.includes("Active registrations (5)") ||
      dialog.textContent.includes("added") || dialog.querySelector(".cancel-review-refresh")) throw Error("Incorrect updated selection");
  flushSync(() => checks[1].click());
  dialog.querySelector("form").requestSubmit();
  if (cancellationWrites !== 2 || cancellation.reason !== "Weather" ||
      cancellation.selectedEvents.map(item => item.id+":"+item.registrationCount+":"+item.rosterRevision).join() !== "b:5:101.1,d:0:100.3")
    throw Error("Did not submit the fresh review");
  root.unmount();
  document.body.textContent = "PASS schedule startup";
}
setTimeout(() => checkSchedule().catch(error => { document.body.textContent = String(error); }), 300);
