import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceEventFactsPanel } from "../../src/ServiceEventFactsPanel";

window.fetch = async url => {
  if (url.includes("recorded-event-facts-summary")) return Response.json({
    periods: ["2026-11", "2025-11"],
    metrics: [{ id: "x", label: "Seats", kind: "number", unit: null, option: null,
      values: { "2026-11": "14", "2025-11": "8" } }],
  });
  if (url.includes("recorded-facts-summary")) return Response.json({ periods: [
    { period: "2025-11", visitors: "12", collections: [{ currency: "CHF", amount: "0.20" }] },
    { period: "2026-11", visitors: "0", collections: [
      { currency: "CHF", amount: "0.30" }, { currency: "EUR", amount: "20" },
    ] },
  ] });
  return Response.json({ definitions: [], facts: url.includes("imported-facts") ? [] : {}, editable: false });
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
    <ServiceEventFactsPanel departmentId="a" csrfToken="b" eventId="c" eventDate="2026-11-29" />
  );
  (await waitFor("#event-detail-facts > summary")).click();
  const cells = [...(await waitFor("tfoot")).querySelectorAll("td")].map(cell => cell.textContent);
  if (cells.join("|") !== "−12|—|CHF +0.10 · EUR —") throw Error("Unexpected local comparison " + cells);
  const imported = await waitFor(".imported-facts-comparison tbody td:last-child");
  if (imported.textContent !== "+6") throw Error("Unexpected imported difference " + imported.textContent);
  document.body.textContent = "PASS event facts";
}
check().catch(error => { document.body.textContent = String(error); });
