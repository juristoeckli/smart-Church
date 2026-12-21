import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ServicesEvents } from "../../src/ServicesEvents";

const requests = [];
let submitted;
const dateParts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Zurich", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()).map(({ type, value }) => [type, value]));
const today = `${dateParts.year}-${dateParts.month}-${dateParts.day}`;
const yesterday = new Date(Date.parse(`${today}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
const previousMonth = new Date(`${today.slice(0, 7)}-01T12:00:00Z`);
previousMonth.setUTCMonth(previousMonth.getUTCMonth() - 1, 15);
const gathering = (id, title, eventDate) => ({ id, title, eventDate, kind: "service", location: "Hall", startTime: "10:00", endTime: "11:00", isAllDay: false, positions: [], assetIds: [], timePlan: [] });
const events = [gathering("today", "Today service", today), gathering("past", "Yesterday service", yesterday), gathering("previous", "Previous month service", previousMonth.toISOString().slice(0, 10))];
window.fetch = async (url, options) => {
  if (url === "/api/events" && options?.method === "POST") {
    submitted = JSON.parse(options.body);
    return Response.json({ error: "Test submission captured" }, { status: 400 });
  }
  requests.push(String(url));
  const path = String(url).split("?")[0];
  if (path === "/api/events") return Response.json(events);
  return ["/api/resources", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps",
    "/api/events/volunteer-qualifications"].includes(path) ? Response.json([]) : Response.json({}, { status: 404 });
};
const root = createRoot(document.getElementById("root"));
const props = { accountId: "manager", departmentLocation: "Test", departmentTimeZone: "Europe/Zurich",
  contacts: [], canManage: true, csrfToken: "", onNotice() {} };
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
setTimeout(() => {
  if (list()?.getAttribute("aria-pressed") !== "true") throw Error("Lost early List selection");
  if (dateTab("Upcoming")?.getAttribute("aria-selected") !== "true") throw Error("List must still default to upcoming events");
  flushSync(() => month().click());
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
  if (submitted?.timePlan?.[0]?.durationMinutes !== 7 || submitted?.recurrence?.interval !== "weekly" ||
      submitted.recurrence.movedDates?.[0]?.from !== from || submitted.recurrence.movedDates?.[0]?.to !== to ||
      submitted.recurrence.excludedDates?.join() !== skip.value ||
      submitted.recurrence.endDate !== form.elements.recurrenceEndDate.value)
    throw Error("Missing recurrence in event submission " + JSON.stringify(submitted) + form.querySelector(":invalid")?.name);
  root.unmount();
  document.body.textContent = "PASS schedule startup";
}, 300);
