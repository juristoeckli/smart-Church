import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceEventFactsPanel } from "../../src/ServiceEventFactsPanel";

import { HomeRecordedEventFacts } from "../../src/HomeRecordedEventFacts";

const periods = [
  { period: "2025-11", visitors: "12", firstTimeVisitors: null, collections: [{ currency: "CHF", amount: "0.20" }],
    custom: [{ id: "venue", counts: [{ value: "Hall", count: "3" }, { value: "Garden", count: "1" }] }] },
  { period: "2026-11", visitors: "0", firstTimeVisitors: null, collections: [
    { currency: "CHF", amount: "0.30" }, { currency: "EUR", amount: "20" },
  ], custom: [{ id: "venue", counts: [{ value: "Hall", count: "5" }] }] },
];

const calendarId = "11111111-1111-4111-8111-111111111111";
window.fetch = async url => {
  if (url.endsWith("/church-calendar/calendars")) return Response.json([{ id: calendarId, name: "Sunday" }]);
  if (url.includes("calendarIds=" + calendarId)) return Response.json({ periods: periods.map(row => ({ ...row, visitors: "7" })) });
  if (url.includes("recorded-event-facts-summary")) return Response.json({
    periods: ["2026-11", "2025-11"],
    metrics: [{ id: "x", label: "Seats", kind: "number", unit: null, option: null,
      values: { "2026-11": "14", "2025-11": "8" } }],
  });
  if (url.includes("recorded-facts-summary")) return Response.json({ periods });
  return Response.json({ definitions: [{ id: "venue", label: "Venue", kind: "select", options: ["Hall", "Garden"] }], facts: url.includes("imported-facts") ? [] : {}, editable: false });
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
  createRoot(document.getElementById("root")).render(
    <><HomeRecordedEventFacts departmentId="a" period="2026-11" />
    <ServiceEventFactsPanel departmentId="a" csrfToken="b" eventId="c" eventDate="2026-11-29" /></>
  );
  (await waitFor("#event-detail-facts > summary")).click();
  const cells = [...(await waitFor("tfoot")).querySelectorAll("td")].map(cell => cell.textContent);
  if (cells.join("|") !== "−12|—|CHF +0.10 · EUR —") throw Error("Unexpected local comparison " + cells);
  const rows = [...document.querySelectorAll(".event-facts-summary tbody tr")];
  const changes = rows.filter(row => row.textContent.includes("Venue")).map(row => row.lastElementChild.textContent);
  if (changes.join("|") !== "+2|—") throw Error("Option changes " + changes);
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
  picker.querySelector("button").click();
  await waitFor("#event-detail-facts .imported-facts-comparison");
  if ((await waitFor("tfoot td")).textContent !== "−12") throw Error("Calendar reset failed");
  document.body.textContent = "PASS event facts";
}
check().catch(error => { document.body.textContent = String(error); });
