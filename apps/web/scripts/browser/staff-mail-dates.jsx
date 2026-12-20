import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceStaffEmail } from "../../src/ServiceStaffEmail";

const contacts = ["Lee", "Pat"].map(id => ({ id, firstName: id, lastName: "Example" }));
const events = ["First", "Second"].map((id, i) => ({
  id, title: id, eventDate: "2027-01-0" + (i + 1), startTime: "10:00",
  positions: [{ name: "Audio", contactId: contacts[i].id }],
}));
events[1].positions.push({ name: "Band", contactId: "Lee" }, { name: "Video", contactId: "Lee" });
const requests = [];
window.fetch = async (url, options) => {
  if (!url.endsWith("/preview")) throw Error("Only previews are permitted");
  requests.push(JSON.parse(options.body));
  return Response.json({ emailConfigured: true, emailEligibleCount: 1,
    staffDeliveries: [{ contactId: "Lee", eventIds: ["Second"], eventLinks: [{ eventId: "Second", agenda: true, attachments: false }], agendaLinkCount: 1, attachmentLinkCount: 0, songListCount: 0 }],
    previewToken: "example",
    sampleEmail: { subject: "Example", text: "Test" } });
};
const tick = () => new Promise(resolve => setTimeout(resolve, 120));
const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
function input(el, value) {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value").set.call(el, value);
  el.dispatchEvent(new Event("input", { bubbles: true }));
}
async function check() {
  createRoot(document.getElementById("root")).render(<ServiceStaffEmail event={events[0]} events={events}
    contacts={contacts} initialEventIds={events.map(event => event.id)} departmentId="site" csrfToken="" />);
  await tick();
  const search = document.querySelector('input[type="search"]');
  input(search, "Pat");
  await tick();
  document.querySelector(".event-staff-email-recipients input").click();
  await tick();
  input(search, "Video");
  await tick();
  button("Select matching dates only").click();
  await tick();
  const coverage = document.querySelector(".event-staff-email-coverage");
  coverage.open = true;
  if (!coverage.innerText.includes("No recipients selected") || !coverage.innerText.includes("Preview to check eligibility"))
    throw Error("Before preview, show empty events without assuming eligibility");
  for (const label of document.querySelectorAll("label")) {
    if (label.textContent.includes("Include signed-in")) label.querySelector("input").click();
  }
  await tick();
  for (const field of document.querySelectorAll("input[required],textarea[required]")) input(field, "Test");
  await tick();
  document.querySelector('button[type="submit"]').click();
  await tick();
  const choices = requests[0]?.eventStaff.recipientEvents;
  if (requests.length !== 1 || choices?.length !== 2 || choices.some(row => row.eventIds.join() !== "Second"))
    throw Error("Preview must keep hidden Pat and include only Lee's matching date");
  const rows = coverage.querySelectorAll(":scope > ul > li");
  if (rows.length !== 2 || !rows[0].innerText.includes("No recipients selected") ||
      !rows[1].innerText.includes("Selected (2) · Can receive email (1)") ||
      !rows[1].innerText.includes("Cannot receive this email") || !rows[1].innerText.includes("Video"))
    throw Error("Event coverage must count recipients once across roles and distinguish undeliverable contacts");
  if (!rows[1].innerText.includes("Run sheet included · No attachment link") ||
      rows[0].innerText.includes("Run sheet included")) throw Error("Incorrect link preview for selected date");
  button("All dates for selected people shown").click();
  await tick();
  if (button("Queue email") || requests.length !== 1) throw Error("Date changes must discard the old preview");
  if (coverage.innerText.includes("Run sheet included") || coverage.innerText.includes("Cannot receive this email") || coverage.innerText.includes("No recipients selected") ||
      !coverage.innerText.includes("Preview to check eligibility")) throw Error("Stale event eligibility");
  const dates = [...document.querySelectorAll(".event-staff-email-review input")];
  if (dates.length !== 2 || !dates.every(el => el.checked)) throw Error("Expected both dates restored");
  document.body.textContent = "PASS staff mail dates";
}
check().catch(error => { document.body.textContent = String(error); });
