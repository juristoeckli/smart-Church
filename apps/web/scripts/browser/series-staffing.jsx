import React from "react";
import { useServiceTemplateReview } from "../../src/modules/church-calendar/useServiceTemplateReview";
import { createRoot } from "react-dom/client";
import { ServicesEvents } from "../../src/ServicesEvents";
import baseStyles from "../../src/styles.css?inline";
import eventStyles from "../../src/events.css?inline";
import darkStyles from "../../src/dark-mode.css?inline";

const styles = document.createElement("style");
styles.textContent = baseStyles + eventStyles + darkStyles;
document.head.append(styles);
document.documentElement.dataset.theme = "dark";

const event = { id: "anchor", rosterRevision: "123.000001", seriesId: "series", title: "Sunday", eventDate: "2099-03-09", kind: "service",
  startTime: "10:00", endTime: "11:15", location: "Hall", isAllDay: false, assetIds: [], timePlan: [], positions: [] };
const writes = [];
let reads = 0;
window.fetch = async (url, options) => {
  if (options?.method === "PUT") {
    const { expectedSeries, eventDate, expectedRevision } = JSON.parse(options.body);
    if (String(url) === "/api/events/anchor") {
      if (expectedSeries || expectedRevision !== event.rosterRevision) throw Error("Incorrect single revision");
      return Response.json({ error: "Concurrent edit" }, { status: 409 });
    }
    if (eventDate !== "2099-03-10" || expectedSeries?.seriesId !== "series" ||
      expectedSeries.dates.map(row => row.rosterRevision).join() !== "123.000001,123.000002" ||
      expectedSeries.dates.map(row => [row.id, row.eventDate, row.startTime].join("/")).join() !==
        "anchor/2099-03-09/10:00,other/2099-03-16/10:00") throw Error("Incorrect date snapshot");
    writes.push(String(url));
    return Response.json({ error: "Test submission captured" }, { status: 409 });
  }
  const path = String(url).split("?")[0];
  if (path === "/api/events") reads++;
  if (path === "/api/events") return Response.json([{ ...event, positions: [{ name: "Ton / Bild", sourceAssigneeName: "Test", sourceResponseStatus: "accepted" }] }, { ...event, id: "other", positions: [{ name: "Sound", sourceAssigneeName: "Test", sourceResponseStatus: "accepted" }, { name: "Moderation" }], rosterRevision: "123.000002", eventDate: "2099-03-16", agendaStatus: { locked: true } }, { ...event, id: "past", positions: [{ name: "Band", guestAssigneeName: "Guest" }], eventDate: "2099-03-02" }]);
  if (path === "/api/events/anchor") return Response.json(event);
  return ["/api/resources", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps",
    "/api/events/volunteer-qualifications"].includes(path) ? Response.json([]) : Response.json({}, { status: 404 });
};
const root = createRoot(document.getElementById("root"));
root.render(<ServicesEvents accountId="manager" departmentId="site" departmentLocation="Test"
  departmentTimeZone="Europe/Zurich" contacts={[]} canManage csrfToken="test" onNotice={() => {}} />);
const tick = () => new Promise(resolve => setTimeout(resolve, 100));
async function waitFor(find) {
  for (let i = 0; i < 20; i++) {
    const result = find();
    if (result) return result;
    await tick();
  }
  throw Error("Control missing " + find + " " + document.body.innerText.slice(-200));
}
const listView = await waitFor(() => [...document.querySelectorAll("button")].find(button => button.textContent === "List"));
listView.click();
let roleSelect = await waitFor(() => document.querySelector('option[value="Audio"]')?.parentElement);
const toolbar = document.querySelector('.event-toolbar');
const filters = roleSelect.closest('details');
const personal = document.querySelector('.event-workspace-tools .event-tool-panel');
const management = document.querySelectorAll('.event-workspace-tools .event-tool-panel')[1];
if (filters.open || personal.open || management.open) throw Error("Advanced controls must start collapsed");
if (!document.querySelector('.event-heading-actions .button-primary') || !document.querySelector('.event-duty-quick-filters button')) throw Error("Primary schedule actions are missing");
const quickFilters = [...document.querySelectorAll('.event-duty-quick-filters button')];
quickFilters[1].click();
await waitFor(() => quickFilters[1].getAttribute('aria-pressed') === 'true' && !document.querySelector('.event-clickable-row'));
quickFilters[0].click();
await waitFor(() => quickFilters[0].getAttribute('aria-pressed') === 'true' && document.querySelector('.event-clickable-row'));
roleSelect = await waitFor(() => document.querySelector('option[value="Audio"]')?.parentElement);
const row = await waitFor(() => document.querySelector('.event-clickable-row'));
const staffing = row.querySelector('.event-row-disclosure');
if (staffing.open || !staffing.querySelector('summary').textContent.includes('1/1 assigned')) throw Error("Staffing summary must recognize imported assignments");
const rowActions = row.querySelector('.event-row-actions-menu');
if (rowActions.open) throw Error("Secondary event actions must start collapsed");
rowActions.querySelector('summary').click();
await waitFor(() => rowActions.open);
if (!rowActions.querySelector('button[aria-label="Edit Sunday"]') || document.querySelector('.event-details-modal')) throw Error("The actions menu did not expose event management");
rowActions.querySelector('summary').click();
staffing.querySelector('summary').click();
await waitFor(() => staffing.open);
if (document.querySelector('.event-details-modal')) throw Error("Expanding staffing unexpectedly opened the event");
staffing.querySelector('summary').click();
row.querySelector('.event-details-button').click();
await waitFor(() => document.querySelector('.event-details-modal'));
document.querySelector('.event-details-modal .modal-heading .icon-button').click();
await waitFor(() => !document.querySelector('.event-details-modal'));
filters.querySelector('summary').click();
await waitFor(() => filters.open);
if (toolbar.scrollWidth > toolbar.clientWidth + 1) throw Error("Schedule toolbar overflows the viewport");
for (const [filter, count] of [["Audio", 2], ["Video", 1], ["Music", 1], ["Moderation", 1], ["sound", 1], ["", 3]]) {
  roleSelect.value = filter;
  roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => roleSelect.value === filter && document.querySelectorAll('button[aria-label="Edit Sunday"]').length === count);
}
const staffingSelect = await waitFor(() => document.querySelector('option[value="allConfirmed"]')?.parentElement);
for (const [role, status, count] of [["", "allFilled", 2], ["", "allNamed", 2], ["Audio", "allNamed", 2], ["", "allConfirmed", 1], ["Audio", "allConfirmed", 2], ["", "all", 3]]) {
  roleSelect.value = role;
  roleSelect.dispatchEvent(new Event("change", { bubbles: true }));
  staffingSelect.value = status;
  staffingSelect.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => staffingSelect.value === status && document.querySelectorAll('button[aria-label="Edit Sunday"]').length === count);
}
(await waitFor(() => document.querySelector('button[aria-label="Edit Sunday"]'))).click();
const select = await waitFor(() => document.querySelector('option[value="following"]')?.parentElement);
const toggle = () => select.form.elements.replaceSeriesStaffing;
async function choose(scope) {
  select.value = scope;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await tick();
}
await choose("following");
const preview = () => Array.from(select.form.querySelectorAll(".series-date-preview li"), li => li.textContent);
if (preview().length !== 2 || !preview()[1].includes("Plan protected")) throw Error("Following dates " + preview());
const dateField = select.form.elements.eventDate;
Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(dateField, "2099-03-10");
dateField.dispatchEvent(new Event("input", { bubbles: true }));
await tick();
if (!preview()[1].includes("2099-03-16 → 2099-03-17")) throw Error("Shifted dates " + preview());
if (toggle().checked) throw Error("Should preserve other dates");
select.form.requestSubmit();
await tick();
toggle().click();
select.form.requestSubmit();
await tick();
const agenda = () => select.form.elements.replaceSeriesAgenda;
agenda().click();
select.form.requestSubmit();
await tick();
toggle().click();
select.form.requestSubmit();
await tick();
const expected = ["selected&agenda=selected", "replace&agenda=selected", "replace&agenda=replace", "selected&agenda=replace"];
if (writes.join() !== expected.map(pair => "/api/events/anchor/series?scope=following&staffing=" + pair).join())
  throw Error("Unexpected staffing request " + writes.join());
await choose("all");
if (preview().length !== 3 || !preview()[0].includes("2099-03-02 → 2099-03-03")) throw Error("Full series " + preview());
if (toggle().checked || agenda().checked) throw Error("Scope change retained replacement");
await choose("single");
if (toggle() || agenda()) throw Error("Series option in single edit");
const before = reads;
select.form.requestSubmit();
await waitFor(() => reads > before && select.form.querySelector('[role="alert"]')?.textContent === "Concurrent edit");
if (select.form.elements.eventDate.value !== "2099-03-10") throw Error("Conflict lost the unsaved draft");
const mutations = [];
window.fetch = async (url, options) => {
  if (options?.method && options.method !== "GET") mutations.push(String(url));
  if (url === "/api/events/volunteer-qualifications") return Response.json([
    { id: "valid", name: "Valid", active: true, contactIds: ["lee"], expirations: { lee: event.eventDate } },
    { id: "expired", name: "Expired", active: true, contactIds: ["lee"], expirations: { lee: "2099-03-08" } },
    { id: "pending", name: "Pending", active: true, contactIds: ["lee"], requiresVerification: true },
  ]);
  if (url === "/api/events") return Response.json([
    { ...event, id: "before", title: "Prior service", eventDate: "2020-01-01", positions: [{ name: "Audio", contactId: "lee", responseStatus: "accepted" }] },
    { ...event, title: "Upcoming service", positions: [{ name: "Band" }, ...["valid", "expired", "pending"].map(id => ({ name: "Audio", qualificationIds: [id] }))] },
  ]);
  return ["/api/resources", "/api/service-plan-templates", "/api/worship/songs", "/api/event-position-swaps", "/api/events/volunteer-qualifications"].includes(url) ? Response.json([]) : Response.json({}, {status: 404});
};
root.render(<ServicesEvents key="workload" accountId="manager" departmentId="site" departmentLocation="Test"
  departmentTimeZone="Europe/Zurich" contacts={[{ id: "lee", firstName: "Lee", lastName: "Example", status: "member" }]}
  canManage csrfToken="test" onNotice={() => {}} />);
(await waitFor(() => [...document.querySelectorAll("button")].find(el => el.textContent === "Workload"))).click();
(await waitFor(() => [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Previous volunteers")))).click();
const matches = await waitFor(() => [...document.querySelectorAll("summary")].find(el => el.textContent.includes("Review matching open roles")));
matches.click();
const roles = () => [...matches.parentElement.querySelectorAll("button")].filter(button => button.textContent.includes("Upcoming service"));
await waitFor(() => roles().length === 3 && roles().filter(button => button.textContent.includes("Qualification unconfirmed")).length === 2);
const qualified = [...matches.parentElement.querySelectorAll("label")].find(label => label.textContent.includes("requirements met"));
qualified.querySelector("input").click();
await waitFor(() => roles().length === 1 && roles()[0].textContent.includes("Audio #2"));
(await waitFor(() => matches.parentElement.querySelector("button"))).click();
await waitFor(() => [...document.querySelectorAll("#event-role-row-1 .event-role-editor select")].some(el => el.value === "lee"));
if (mutations.some(url => url.includes("assign"))) throw Error("Assignment sent without review");
const renderLocation = (departmentId, canManage = true) => root.render(<ServicesEvents key="qualification-scope"
  accountId="manager" departmentId={departmentId} departmentLocation={departmentId} departmentTimeZone="Europe/Zurich"
  contacts={[]} canManage={canManage} csrfToken="test" onNotice={() => {}} />);
const savedFetch = window.fetch;
let finishLate;
const qualificationCalls = [];
const record = id => Response.json([{ id, name: id, active: true, category: "Training", contactIds: [] }]);
window.fetch = async (url, options) => {
  if (url !== "/api/events/volunteer-qualifications") return savedFetch(url, options);
  const site = options.headers["x-department-id"];
  qualificationCalls.push(site);
  if (site === "slow") return new Promise(resolve => { finishLate = () => resolve(record("late")); });
  if (site === "second" && qualificationCalls.filter(id => id === site).length === 1) return Response.json({}, {status: 503});
  return record(site);
};
renderLocation("first");
await waitFor(() => qualificationCalls.includes("first"));
(await waitFor(() => [...document.querySelectorAll("button")].find(button => button.textContent.includes("Volunteer qualifications")))).click();
await waitFor(() => document.querySelector("#qualification-settings-first"));
renderLocation("slow");
await waitFor(() => finishLate);
if (document.querySelector("#qualification-settings-first")) throw Error("Previous qualifications still visible");
renderLocation("second");
await waitFor(() => qualificationCalls.includes("second") && !document.querySelector(".qualification-manager-modal"));
[...document.querySelectorAll("button")].find(button => button.textContent.includes("Volunteer qualifications")).click();
const retry = await waitFor(() => document.querySelector(".qualification-manager-modal [role=alert] button"));
retry.click();
await waitFor(() => document.querySelector("#qualification-settings-second"));
finishLate();
await tick();
if (document.querySelector("#qualification-settings-late") || !document.querySelector("#qualification-settings-second"))
  throw Error("Stale qualification response replaced retry");
renderLocation("second", false);
await tick();
if (document.querySelector(".qualification-manager-modal") || qualificationCalls.join() !== "first,slow,second,second")
  throw Error("Unexpected qualification access after permission change");
let review;
function Probe({form, calendar, template}) {
  review = useServiceTemplateReview(form, calendar, true, template);
  return <button onClick={review.reset}>Review</button>;
}
const form = {};
async function verifyReview(template, expected, calendar="hall", current=form) {
  root.render(<Probe form={current} calendar={calendar} template={template}/>);
  await tick();
  if (review.changed !== expected) throw Error("Unexpected template review state " + JSON.stringify(template));
}
await verifyReview({id:"s",revision:"original"},false);
await verifyReview({id:"s",revision:"original"},false);
await verifyReview({id:"s",revision:"new"},true);
await verifyReview({id:"s",revision:"new"},true);
document.querySelector("#root button").click();
await tick();
await verifyReview({id:"s",revision:"new"},false);
await verifyReview(undefined,true);
await verifyReview({id:"other",revision:"new"},true);
await verifyReview({id:"other",revision:"new"},false,"chapel");
await verifyReview({id:"next",revision:"new"},false,"chapel",{});
root.unmount();
document.body.textContent = "PASS series staffing";
