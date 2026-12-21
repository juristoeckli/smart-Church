import React from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ServicesEvents } from "../../src/ServicesEvents";

const requests = [];
let submitted;
window.fetch = async (url, options) => {
  if (url === "/api/events" && options?.method === "POST") {
    submitted = JSON.parse(options.body);
    return Response.json({ error: "Test submission captured" }, { status: 400 });
  }
  requests.push(String(url));
  const path = String(url).split("?")[0];
  return ["/api/events", "/api/resources", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps",
    "/api/events/volunteer-qualifications"].includes(path) ? Response.json([]) : Response.json({}, { status: 404 });
};
const root = createRoot(document.getElementById("root"));
const props = { accountId: "manager", departmentLocation: "Test", departmentTimeZone: "Europe/Zurich",
  contacts: [], canManage: true, csrfToken: "", onNotice() {} };
const month = () => [...document.querySelectorAll("button")].find(button => button.textContent === "Month");
const list = () => [...document.querySelectorAll("button")].find(button => button.textContent === "List");
flushSync(() => root.render(<ServicesEvents {...props} departmentId="" />));
if (month() || requests.length || !document.querySelector('[role="status"]')) throw Error("Schedule mounted before location");
flushSync(() => root.render(<ServicesEvents {...props} departmentId="site" />));
if (month()?.getAttribute("aria-pressed") !== "true") throw Error("Month is not the default schedule view");
list().click();
setTimeout(() => {
  if (list()?.getAttribute("aria-pressed") !== "true") throw Error("Lost early List selection");
  flushSync(() => document.querySelector(".event-heading-actions .button-primary").click());
  const repeat = document.querySelector('select[name="recurrence"]');
  const form = repeat.form;
  form.elements.title.value = "Sunday";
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
  if (submitted?.recurrence?.interval !== "weekly" ||
      submitted.recurrence.movedDates?.[0]?.from !== from || submitted.recurrence.movedDates?.[0]?.to !== to ||
      submitted.recurrence.excludedDates?.join() !== skip.value ||
      submitted.recurrence.endDate !== form.elements.recurrenceEndDate.value)
    throw Error("Missing recurrence in event submission " + JSON.stringify(submitted) + form.querySelector(":invalid")?.name);
  root.unmount();
  document.body.textContent = "PASS schedule startup";
}, 300);
