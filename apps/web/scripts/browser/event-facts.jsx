import React from "react";
import { createRoot } from "react-dom/client";
import { MarkedFactsDownload, ServiceEventFactsPanel } from "../../src/ServiceEventFactsPanel";

import { HomeRecordedEventFacts } from "../../src/HomeRecordedEventFacts";

const periods = [
  { period: "2025-11", attendance: { events: 4, recorded: 4, adults: "10", children: "0", total: "10" }, visitors: "12", firstTimeVisitors: null, collections: [{ currency: "CHF", amount: "0.20" }],
    custom: [{ id: "venue", counts: [{ value: "Hall", count: "3" }, { value: "Garden", count: "1" }] }] },
  { period: "2026-11", attendance: { events: 3, recorded: 2, adults: "9", children: "4", total: "13" }, visitors: "0", firstTimeVisitors: null, collections: [
    { currency: "CHF", amount: "0.30" }, { currency: "EUR", amount: "20" },
  ], custom: [{ id: "venue", counts: [{ value: "Hall", count: "5" }] }] },
];

const calendarId = "11111111-1111-4111-8111-111111111111";
const exportsRequested = [], downloads = [];
HTMLAnchorElement.prototype.click = function () { downloads.push(this.download); };
window.fetch = async (url, options) => {
  if (url.includes("facts-export?")) {
    exportsRequested.push([url, options.headers["x-department-id"]]);
    return new Response("Event ID,Date", { headers: { "Content-Type": "text/csv" } });
  }
  if (url.endsWith("/church-calendar/calendars")) return Response.json([{ id: calendarId, name: "Sunday" }]);
  if (url.includes("calendarIds=" + calendarId)) return Response.json({ periods: periods.map(row => ({ ...row, visitors: "7" })) });
  if (url.includes("recorded-event-facts-summary")) return Response.json({
    periods: ["2026-11", "2025-11"],
    metrics: [{ id: "x", label: "Seats", kind: "number", unit: null, option: null,
      values: { "2026-11": "14", "2025-11": "8" } }],
  });
  if (url.includes("recorded-facts-summary")) return Response.json({ periods });
  return Response.json({ definitions: [{ id: "venue", label: "Venue", kind: "select", options: ["Hall", "Garden"] }], facts: url.includes("imported-facts") ? [] : url.includes("/saved/") ? { visitors: 0 } : {}, editable: /\/(editable|saved)\//.test(url) });
};

async function waitFor(selector) {
  for (let attempt = 0; attempt < 50; attempt++) {
    const element = document.querySelector(selector);
    if (element) return element;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw Error("Missing " + selector);
}

async function check() {
  const root = createRoot(document.getElementById("root"));
  const attendance = { attendanceRecordedAt: "2026-11-29T12:00:00Z", attendanceAdults: 24, attendanceChildren: 8 };
  root.render(
    <><HomeRecordedEventFacts departmentId="a" period="2026-11" />
    <ServiceEventFactsPanel departmentId="a" csrfToken="b" eventId="c" attendance={attendance} eventDate="2026-11-29" /></>
  );
  (await waitFor("#event-detail-facts > summary")).click();
  const cells = [...(await waitFor("tfoot")).querySelectorAll("td")].map(cell => cell.textContent);
  if (cells.join("|") !== "−12|—|CHF +0.10 · EUR —") throw Error("Unexpected local comparison " + cells);
  const rows = [...document.querySelectorAll(".event-facts-summary tbody tr")];
  const changes = rows.filter(row => row.textContent.includes("Venue")).map(row => row.lastElementChild.textContent);
  if (changes.join("|") !== "+2|—") throw Error("Option changes " + changes);
  const comparison = await waitFor(".attendance-comparison");
  const values = [...comparison.querySelectorAll("td")].map(cell => cell.textContent);
  if (values.join("|") !== "4 / 4|10|0|10|2 / 3|9|4|13|−1|+4|+3") throw Error("Attendance totals " + values);
  const dashboard = (await waitFor(".community-upcoming-list")).textContent;
  if (!dashboard.includes("(−12)") || !dashboard.includes("(+CHF") || dashboard.includes("(+EUR")) throw Error(dashboard);
  for (const selector of [".imported-facts-comparison-card", "#event-detail-facts"]) {
    const imported = await waitFor(selector + " .imported-facts-comparison tbody td:last-child");
    if (imported.textContent !== "+6") throw Error("Unexpected imported difference " + imported.textContent);
  }
  const picker = await waitFor("#event-detail-facts .event-facts-calendars");
  picker.querySelector("summary").click();
  picker.querySelector("input").click();
  for (let i = 0; i < 50 && document.querySelector("tfoot td")?.textContent !== "0"; i++) {
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  if (document.querySelector("tfoot td")?.textContent !== "0" ||
      document.querySelector("#event-detail-facts .imported-facts-comparison") ||
      document.querySelector("form[aria-label='Export event facts'] .event-facts-calendars input")?.checked) {
    throw Error("Incorrect calendar scope");
  }
  async function exportMonth(year, filter, imported = false) {
    const endpoint = imported ? "/api/modules/sync/churchtools/recorded-event-facts-export" : "/api/events/recorded-facts-export";
    const label = imported ? "ChurchTools CSV " : "CSV ";
    const month = year + "-11";
    const button = await waitFor('button[aria-label="' + label + month + '"]');
    const index = downloads.length;
    button.click();
    for (let i = 0; i < 50 && downloads.length === index; i++) await new Promise(resolve => setTimeout(resolve, 20));
    const [url, department] = exportsRequested[index] ?? [];
    if (url !== endpoint + "?from=" + month + "-01&to=" + month + "-30" + filter ||
        department !== "a" || downloads[index] !== (imported ? "churchtools-" : "") + "event-facts-" + month + "-01-to-" + month + "-30.csv") {
      throw Error("Unexpected monthly export " + JSON.stringify({ url, department, downloads }));
    }
  }
  await exportMonth(2025, "&calendarIds=" + calendarId);
  const monthlyIndex = downloads.length;
  (await waitFor('button[aria-label="Attendance CSV 2026-11"]')).click();
  for (let i = 0; i < 50 && downloads.length === monthlyIndex; i++) await new Promise(resolve => setTimeout(resolve, 20));
  const params = new URL(exportsRequested[monthlyIndex][0], location.href).searchParams;
  if (params.get("includeAttendance") !== "true" || params.get("includeEmpty") !== "true" ||
      params.get("calendarIds") !== calendarId || params.get("to") !== "2026-11-30") throw Error("Attendance scope lost");
  picker.querySelector("button").click();
  await waitFor("#event-detail-facts .imported-facts-comparison");
  if ((await waitFor("tfoot td")).textContent !== "−12") throw Error("Calendar reset failed");
  await exportMonth(2026, "");
  await exportMonth(2025, "", true);
  const attendanceToggle = await waitFor(".facts-attendance-columns");
  attendanceToggle.click();
  await waitFor(".facts-attendance-columns:checked");
  const exportIndex = downloads.length;
  attendanceToggle.form.requestSubmit();
  for (let i = 0; i < 50 && downloads.length === exportIndex; i++) await new Promise(resolve => setTimeout(resolve, 20));
  if (!exportsRequested[exportIndex]?.[0].includes("includeAttendance=true")) throw Error("Missing date range attendance");
  const summary = await waitFor(".event-facts-attendance");
  if (!summary.textContent.includes("32 (24 adults, 8 children)") || summary.querySelector("button"))
    throw Error("Read-only attendance mismatch");
  for (const count of [24, 0]) {
    root.render(<ServiceEventFactsPanel key={count} departmentId="a" csrfToken="b" eventId="editable"
      attendance={{ ...attendance, attendanceAdults: count, attendanceChildren: 0 }} eventDate="2026-11-29" />);
    (await waitFor("#event-detail-facts:not([open]) > summary")).click();
    const copy = await waitFor(".event-facts-attendance button");
    const visitors = document.querySelector('#event-detail-facts fieldset input[type="number"]');
    if (visitors.value !== "") throw Error("Attendance applied automatically");
    copy.click();
    await waitFor(".event-facts-attendance:not(:has(button))");
    if (visitors.value !== String(count)) throw Error("Attendance was not copied");
  }
  root.render(<ServiceEventFactsPanel key="saved" departmentId="a" csrfToken="b" eventId="saved"
    attendance={attendance} eventDate="2026-11-29" />);
  (await waitFor("#event-detail-facts:not([open]) > summary")).click();
  const saved = await waitFor(".event-facts-attendance");
  if (saved.querySelector("button") || document.querySelector('#event-detail-facts fieldset input[type="number"]').value !== "0")
    throw Error("Recorded visitors must take priority over attendance");
  const standardFetch = window.fetch;
  const reads = { facts:0, definitions:0, summary:0 };
  window.fetch = async (url, options) => {
    const part = url.endsWith("/recorded-facts") ? "facts" : url.endsWith("/recorded-fact-definitions") ? "definitions"
      : url.includes("/recorded-facts-summary?") ? "summary" : null;
    if (part && ++reads[part] === 1) return part === "summary"
      ? Response.json({ periods:[{period:"2026-11"}] }) : Response.json({error:"Unavailable"}, {status:503});
    return standardFetch(url, options);
  };
  root.render(<ServiceEventFactsPanel key="retry" departmentId="a" csrfToken="b" eventId="editable" eventDate="2026-11-29" />);
  (await waitFor("#event-detail-facts:not([open]) > summary")).click();
  (await waitFor('[data-retry="facts"]')).click();
  const visitor = await waitFor('#event-detail-facts > form > fieldset input[type="number"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(visitor,"42");
  visitor.dispatchEvent(new Event("input",{bubbles:true}));
  (await waitFor('[data-retry="definitions"]')).click();
  await waitFor('#event-detail-facts > form > fieldset select');
  (await waitFor('[data-retry="summary"]')).click();
  await waitFor(".event-facts-summary tbody tr");
  if (document.querySelector('[data-retry]') || document.querySelector('#event-detail-facts > form > fieldset input[type="number"]').value !== "42"
      || Object.values(reads).some(count => count !== 2)) throw Error("Retry changed draft or reloaded other data " + JSON.stringify(reads));
  const writes = [];
  let entryReads = 0;
  const latest = {revision:"b".repeat(64),editable:true,facts:{visitors:48,custom:{venue:"Garden"},collection:{amount:"100.50",currency:"CHF"}}};
  window.fetch = async (url, options) => {
    if (!url.endsWith("/recorded-facts")) return standardFetch(url, options);
    if (options.method !== "PUT") entryReads++;
    if (options.method !== "PUT") return Response.json({revision:"a".repeat(64),editable:true,facts:{visitors:40}});
    writes.push(JSON.parse(options.body));
    if (writes.length === 1) return Response.json({code:"facts_changed",current:latest},{status:409});
    return Response.json({...latest,revision:"c".repeat(64),facts:{...latest.facts,visitors:42,firstTimeVisitors:4}});
  };
  root.render(<ServiceEventFactsPanel key="conflict" departmentId="a" csrfToken="b" eventId="editable" eventDate="2026-11-29" />);
  (await waitFor("#event-detail-facts:not([open]) > summary")).click();
  const countInput = await waitFor('#event-detail-facts > form > fieldset input[type="number"]');
  const editCount = (el,value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(el,value);
    el.dispatchEvent(new Event("input",{bubbles:true}));
  };
  const venue = await waitFor("#event-detail-facts > form > fieldset select");
  venue.value = "Hall";
  venue.dispatchEvent(new Event("change",{bubbles:true}));
  async function collapseAndReturn(label) {
    const panel = document.querySelector("#event-detail-facts");
    panel.open = false;
    await new Promise(resolve => setTimeout(resolve,60));
    if (!panel.querySelector("summary").textContent.includes(label)) throw Error("Missing collapsed status " + label);
    panel.open = true;
    await new Promise(resolve => setTimeout(resolve,60));
    if (entryReads !== 1 || !countInput.isConnected) throw Error("Reopening replaced the draft");
  }
  await collapseAndReturn("Unsaved changes");
  if (venue.value !== "Hall") throw Error("Lost custom field");
  editCount(countInput,"42");
  await new Promise(resolve => setTimeout(resolve,30));
  editCount(countInput.form.querySelectorAll('input[type="number"]')[1],"4");
  await new Promise(resolve => setTimeout(resolve,30));
  countInput.form.requestSubmit();
  const review = await waitFor(".facts-conflict");
  if (!review.textContent.includes("48") || !review.textContent.includes("100.50 CHF") || !review.querySelector("button").disabled ||
      writes[0].expectedRevision !== "a".repeat(64)) throw Error("Missing conflict details");
  countInput.form.requestSubmit();
  review.querySelector('input[name="fact-choice-visitors"][value="draft"]').click();
  await new Promise(resolve => setTimeout(resolve,30));
  await collapseAndReturn("Review changes");
  if (!review.querySelector('input[name="fact-choice-visitors"][value="draft"]').checked) throw Error("Lost choice");
  if (!review.querySelector("button").disabled || !review.textContent.includes("Garden")) throw Error("Skipped custom conflict");
  review.querySelector('input[name="fact-choice-venue"][value="saved"]').click();
  (await waitFor(".facts-conflict button:enabled")).click();
  await waitFor('#event-detail-facts > form > button[type="submit"]:enabled');
  await collapseAndReturn("Unsaved changes");
  if (!countInput.form.checkValidity()) throw Error("Invalid "+countInput.form.querySelector("input:invalid")?.outerHTML);
  countInput.form.requestSubmit();
  await new Promise(resolve => setTimeout(resolve,80));
  if (writes.length !== 2 || writes[1].expectedRevision !== latest.revision || writes[1].visitors !== 42 ||
      writes[1].custom.venue !== undefined || writes[1].firstTimeVisitors !== 4 || writes[1].collection?.amount !== "100.50" || writes[1].collection?.currency !== "CHF")
    throw Error("Incorrect merged facts " + JSON.stringify(writes));
  if (document.querySelector(".facts-draft-status")) throw Error("Saved form still marked unsaved");
  const panel = document.querySelector("#event-detail-facts");
  panel.open = false;
  await waitFor("#event-detail-facts:not(:has(form))");
  panel.open = true;
  await waitFor("#event-detail-facts > form > fieldset");
  if (entryReads !== 2 || writes.length !== 2) throw Error("Clean panel did not refresh independently");
  let edits = [];
  window.fetch = async () => Response.json({events:[
    {id:"local", visitors:0, attendance:null, adults:null, children:null},
    {id:"import", visitors:1, attendance:1, adults:1, children:0},
    {id:"zero", visitors:0, attendance:0, adults:0, children:0},
  ]});
  root.render(<MarkedFactsDownload departmentId="site" events={["local","import","zero"].map(id => ({
    id, eventDate:"2027-01-01", title:id, importedFrom:id === "import" ? "churchtools" : undefined,
  }))} editCounts={(event, counts) => edits.push([event.id,counts])} openEvent={() => {}} />);
  (await waitFor(".marked-count-review")).open = true;
  await waitFor(".review-edit-attendance");
  for (const action of document.querySelectorAll(".review-edit-attendance")) action.click();
  if (JSON.stringify(edits) !== JSON.stringify([["local",null],["zero",{adults:0,children:0}]]))
    throw Error("Imported attendance editable or first entry indistinguishable from zero");
  document.body.textContent = "PASS event facts";
}
check().catch(error => { document.body.textContent = String(error); });
