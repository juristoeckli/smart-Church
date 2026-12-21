import React from "react";
import { createRoot } from "react-dom/client";
import { BookableResources } from "../../src/BookableResources";
import { configureRealtime } from "../../src/realtime";

const resource = { id: "room", name: "Evangelistenzimmer", category: "room", location: "Hall", description: "", active: true, requiresApproval: true, importedFrom: "churchtools" };
const imported = { id: "churchtools", resourceId: resource.id, resourceName: resource.name, requestedBy: null, requesterName: "ChurchTools", importedFrom: "churchtools", purpose: "Rehearsal", startsAt: "2099-10-04T16:00:00Z", endsAt: "2099-10-04T18:00:00Z", status: "requested", createdAt: "2099-09-01T00:00:00Z" };
const local = { ...imported, id: "local", importedFrom: undefined, requestedBy: "user", requesterName: "Local user", purpose: "Meeting" };
window.fetch = async path => path === "/api/resources" ? Response.json([resource]) : Response.json([imported, local]);

let connection;
window.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor() { connection = this; }
  close() {}
};
configureRealtime("site", true);
const root = createRoot(document.getElementById("root"));
root.render(<BookableResources departmentId="site" userId="user" canManage />);
const waitFor = async condition => {
  for (let attempt = 0; attempt < 80; attempt++) {
    const result = condition();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw new Error("Booking list did not update.");
};
try {
  const importedRow = await waitFor(() => document.querySelector('[data-booking-id="churchtools"]'));
  const localRow = document.querySelector('[data-booking-id="local"]');
  if (!importedRow.textContent.includes("Rehearsal") || !importedRow.textContent.includes("ChurchTools · read-only") || importedRow.querySelector("button")) throw new Error("Imported booking is missing or can be edited locally.");
  if (!localRow.querySelector('button[aria-label="Approve booking"]') || !localRow.querySelector('button[aria-label="Cancel booking"]')) throw new Error("Local booking actions were lost.");
  imported.purpose = "Updated rehearsal";
  connection.onmessage({ data: JSON.stringify({ topic: "core:resources:changed", departmentId: "site" }) });
  await waitFor(() => document.querySelector('[data-booking-id="churchtools"]')?.textContent.includes("Updated rehearsal"));
  root.unmount();
  configureRealtime("", false);
  document.body.textContent = "PASS ChurchTools resource bookings";
} catch (error) { document.body.textContent = `FAIL ${error.message}`; }
