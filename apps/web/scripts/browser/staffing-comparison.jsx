import React from "react";
import { createRoot } from "react-dom/client";
import { EventStaffingRefresh } from "../../src/modules/churchtools-sync/EventStaffingRefresh";

const root = createRoot(document.getElementById("root"));
const calls = [];
window.fetch = async (url, options = {}) => {
  calls.push([url, options.method || "GET"]);
  return Response.json({
    roles: [
      { role: "Predigt", category: "Programm", source: 2, saved: 1, proposed: 2, reviewReasons: { assigneeChanged: 1 } },
      { role: "Audio", source: 1, saved: 1, proposed: 1 },
    ],
    sourcePositions: 3, savedPositions: 2, proposedPositions: 3,
    imported: 1, filled: 0, contactsLinked: 0, responsesUpdated: 0, redacted: 0, reviewRequired: 1,
  });
};

const render = id => root.render(
  <EventStaffingRefresh eventId={id} departmentId="site" csrfToken="demo" t={s => s} />
);
const tick = () => new Promise(resolve => setTimeout(resolve, 200));
async function check() {
  render("a");
  await tick();
  [...document.querySelectorAll("button")].find(b => b.textContent.includes("Compare ChurchTools")).click();
  await tick();
  const rows = () => document.querySelectorAll("tbody tr");
  if (rows().length !== 2 || !document.querySelector("tfoot")) throw Error("Missing comparison totals or roles");
  if (calls.length !== 1 || calls[0][1] !== "GET" || !calls[0][0].endsWith("/a/staffing/comparison"))
    throw Error("Expected a single read-only comparison");
  document.querySelector("input[type=checkbox]").click();
  await tick();
  if (rows().length !== 1 || document.querySelector("tfoot") ||
      rows()[0].textContent !== "Programm · PredigtDifferent assignees (1)212")
    throw Error("Review filter must show the affected role, reason and counts only");
  render("b");
  await tick();
  if (document.querySelector("table") || calls.length !== 1) throw Error("Stale event comparison");
  document.body.textContent = "PASS staffing comparison";
}
check().catch(error => { document.body.textContent = String(error); });
