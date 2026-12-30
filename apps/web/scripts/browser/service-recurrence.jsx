import React, { useState } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { ServiceRecurrence } from "../../src/ServiceRecurrence";

const draft = { location: "Hall", room: "Main", startTime: "10:00", endTime: "11:00", assetIds: ["mic"], positions: [{ contactId: "a", name: "Band", qualificationIds: ["q"] }, { contactId: "a", name: "Audio" }] };
const existing = { ...draft, id: "event", title: "Morning", eventDate: "2030-02-24" };
const review = { qualifications: [{id:"q", name:"Certificate", expirations:{a:"2030-02-24"}}], departmentId: "site", csrfToken: "demo", staffNames: new Map([["a", "Lee"]]), draft, events: [
  existing,
  { ...existing, id: "adjacent", title: "Adjacent", startTime: "11:00", endTime: "12:00" },
  { ...existing, id: "cancelled", title: "Cancelled", cancelledAt: "2030-01-01" },
  { ...existing, id: "declined", title: "Declined", room: "Other", assetIds: [], positions: [{ contactId: "a", responseStatus: "declined" }] },
  { ...existing, id: "night", title: "Overnight", eventDate: "2030-02-19", startTime: "23:00", endTime: "10:30" },
] };
const clashes = () => document.querySelector(".series-conflicts")?.textContent ?? "";
function Editor({ start }) {
  const [interval, setInterval] = useState("");
  return <form><ServiceRecurrence review={review} start={start} interval={interval} onInterval={setInterval} /></form>;
}
const root = createRoot(document.getElementById("root"));
const render = start => flushSync(() => root.render(<Editor start={start} />));
render("2030-01-20");
const form = document.querySelector("form");
const select = form.elements.recurrence;
function choose(value) {
  select.value = value;
  flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
}
choose("monthly_last");
if (form.checkValidity() || !form.querySelector('[role="alert"]')) throw Error("Invalid anchor accepted");
render("2030-01-27");
if (!form.checkValidity()) throw Error("Last Sunday rejected");
const data = new FormData(form);
if (data.get("recurrence") !== "monthly_last" || data.get("recurrenceEndDate") !== "2030-04-27") throw Error("Default dates");
const dates = () => [...form.querySelectorAll("time")].map(el => el.dateTime).join();
if (dates() !== "2030-01-27,2030-02-24,2030-03-31") throw Error("Last weekday preview " + dates());
if (!clashes().includes("Volunteer, Room, Equipment") || !clashes().includes("Morning") || /Adjacent|Cancelled|Declined|Overnight/.test(clashes()))
  throw Error("Incorrect conflict preview " + clashes());
const checkboxes = () => [...form.querySelectorAll('input[name="recurrenceExcludedDate"]')];
const omitted = () => new FormData(form).getAll("recurrenceExcludedDate").join();
if (checkboxes().length !== 2 || checkboxes()[0].value !== "2030-02-24") throw Error("Protected first date");
flushSync(() => checkboxes()[0].click());
if (omitted() !== "2030-02-24" || clashes().includes("Morning") || !form.querySelector("summary").textContent.includes("2 / 3")) throw Error("Missing exception");
flushSync(() => form.querySelector("button").click());
if (omitted() || form.querySelector("s")) throw Error("Restore dates");
flushSync(() => checkboxes()[1].click());
choose("monthly_weekday");
if (omitted()) throw Error("Exception leaked across intervals");
if (dates() !== "2030-01-27,2030-02-24,2030-03-24") throw Error("Fourth Sunday preview");
function mode(value) {
  const field = form.elements.recurrenceMode;
  field.value = value;
  flushSync(() => field.dispatchEvent(new Event("change", { bubbles: true })));
}
function quantity(value) {
  const field = form.elements.recurrenceCount;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
  flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
}
flushSync(() => form.querySelector("li button").click());
function replace(value) {
  const field = form.querySelector('[name^="recurrenceMove:"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
  flushSync(() => field.dispatchEvent(new Event("input", { bubbles: true })));
}
replace("2030-03-24");
if (form.checkValidity() || !form.querySelector('[role="alert"]')) throw Error("Duplicate move allowed");
const exportDraft = () => form.querySelector(".series-date-export");
if (exportDraft()) throw Error("Invalid date changes allowed an export");
let draftBlob;
URL.createObjectURL = blob => { draftBlob = blob; return "blob:draft"; };
HTMLAnchorElement.prototype.click = () => {};
replace("2030-02-20");
exportDraft().click();
const movedCsv = await draftBlob.text();
if (!movedCsv.includes('"2030-02-24","2030-02-20","10:00","2030-02-20","11:00"') || movedCsv.includes("Lee")) throw Error("Wrong moved dates " + movedCsv);
if (!clashes().includes("Overnight") || clashes().includes("Morning")) throw Error("Move not reflected in conflicts");
if (!form.checkValidity() || !form.querySelector('[role="status"]') ||
  new FormData(form).get("recurrenceMove:2030-02-24") !== "2030-02-20") throw Error("Move missing");
flushSync(() => form.querySelector("li button").click());
if (form.querySelector('[name^="recurrenceMove:"]')) throw Error("Undo move");
mode("count");
if (form.elements.recurrenceCount.value !== "3") throw Error("Initial count");
quantity("4");
const end = () => new FormData(form).get("recurrenceEndDate");
if (!form.checkValidity() || end() !== "2030-04-28") throw Error("Count end date");
flushSync(() => checkboxes()[2].click());
if (end() !== "2030-05-26" || omitted() !== "2030-04-28" ||
    !form.querySelector("summary").textContent.includes("4 / 5")) throw Error("Did not compensate for skipped date");
flushSync(() => form.querySelector("button").click());
if (end() !== "2030-04-28" || omitted()) throw Error("Restore failed");
quantity("14");
if (form.checkValidity() || end() || !form.querySelector('[role="alert"]')) throw Error("Exceeded year");
quantity("3");
flushSync(() => checkboxes()[0].click());
render("2030-02-24");
if (end() !== "2030-04-28" || omitted() || form.elements.recurrenceCount.value !== "3") throw Error("Moving start");
choose("weekly");
if (end() !== "2030-03-10") throw Error("Count lost on pattern change");
choose("monthly_weekday");
render("2030-01-27");
mode("date");
if (end() !== "2030-03-24" || !form.checkValidity()) throw Error("Round trip to date");
const warning = () => form.querySelector(".series-expiring");
if (!warning()?.textContent.includes("Certificate") || !warning().textContent.includes("open (1)")) throw Error("Expiry date must be inclusive");
flushSync(() => warning().querySelector("button").click());
if (warning() || new FormData(form).getAll("recurrenceOpenDuty").join() !== "2030-03-24:0:a") throw Error("Wrong expiry vacancies");
flushSync(() => form.querySelector(".series-open-duties button").click());
if (!warning()) throw Error("Restored duty not checked");
const absence = () => form.querySelector(".series-absence-review");
async function waitForAbsence(text) {
  for (let attempt = 0; attempt < 60; attempt++) {
    if (absence().textContent.includes(text)) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error("Timed out waiting for " + text + " in " + absence().textContent);
}
let request;
window.fetch = async (url, options) => {
  if (url !== "/api/events/series-availability" || options.headers["x-department-id"] !== "site") throw Error("Wrong endpoint");
  request = JSON.parse(options.body);
  return Response.json({ incomplete: false, conflicts: [{ date: "2030-02-24", contactId: "a" }] });
};
absence().querySelector("button").click();
await waitForAbsence("Lee · Band · Audio");
if (request.contactIds.join() !== "a" || request.dates.join() !== dates() ||
  !absence().textContent.includes("Lee · Band · Audio")) throw Error("Missing linked roles");
const open = form.querySelector(".series-open-duties");
flushSync(() => absence().querySelector("li button").click());
if (!open.open || open.querySelector("select").value !== "2030-02-24") throw Error("Wrong duty date");
const options = open.querySelectorAll('input[type="checkbox"]');
flushSync(() => options[0].click());
const vacancies = () => new FormData(form).getAll("recurrenceOpenDuty").join();
if (vacancies() !== "2030-02-24:0:a" || !clashes().includes("Volunteer,")) throw Error("Other duty dropped");
flushSync(() => options[1].click());
if (clashes().includes("Volunteer,") || !clashes().includes("Room, Equipment")) throw Error("Stale overlap");
flushSync(() => open.querySelector("button").click());
if (vacancies() !== "2030-02-24:1:a") throw Error("Incorrect assignment restored");
flushSync(() => checkboxes()[0].click());
if (vacancies()) throw Error("Skipped date submitted");
if (absence().querySelector('[role="status"]')) throw Error("Stale absence result");
window.fetch = async () => Response.json({ incomplete: true, conflicts: [] });
absence().querySelector("button").click();
await waitForAbsence("could not be checked");
if (!absence().textContent.includes("could not be checked") || absence().textContent.includes("No recorded")) throw Error("Incomplete check");
choose("");
if (form.elements.recurrenceEndDate || dates()) throw Error("Stale recurrence");
draft.startTime="23:30";
draft.endTime="01:00";
render("2030-02-01");
choose("weekly");
if (end() !== "2030-03-24") throw Error("Valid explicit end date lost");
render("2030-12-31");
choose("weekly");
if (end() !== "2031-03-31" || !form.textContent.includes("Review the suggested end date")) throw Error("Stale series end");
flushSync(()=>checkboxes()[0].click());
exportDraft().click();
const nightCsv = await draftBlob.text();
if (!nightCsv.includes('"2030-12-31","23:30","2031-01-01","01:00"') || nightCsv.includes("2031-01-07") ||
    form.querySelectorAll(".series-overnight").length !== checkboxes().length) throw Error("Overnight series export " + nightCsv);
root.unmount();
document.body.textContent = "PASS service recurrence";
