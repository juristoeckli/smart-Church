import React from "react";
import { createRoot } from "react-dom/client";
import { CalendarStaffing } from "../../src/modules/church-calendar/ChurchCalendarModule";

async function waitFor(check) {
  for (let i = 0; i < 80; i++) {
    if (check()) return;
    await new Promise(resolve => setTimeout(resolve, 25));
  }
  throw Error("Missing team update " + document.body.innerText);
}

async function test() {
  const calls = [];
  window.fetch = async (url, options) => {
    calls.push(url);
    if (url !== "/api/events?eventId=linked" || options.headers["x-department-id"] !== "site")
      return Response.json({}, { status: 404 });
    return Response.json([{ id: "linked", importedFrom: "churchtools", positions: [
      { name: "Predigt", sourcePastorName: "Alex Example", sourceResponseStatus: "accepted" },
      { name: "Band", sourceAssigneeName: "Sam Example", sourceResponseStatus: calls.length === 1 ? "pending" : "accepted" },
      { name: "Audio", sourceAssigneeName: "Name hidden in ChurchTools", assigneeName: "Private person" },
      { name: "Video" },
      { name: "Moderation", sourceAssigneeName: "Jo Example", responseStatus: "declined", sourceResponseStatus: "accepted" },
    ] }]);
  };
  const root = createRoot(document.getElementById("root"));
  root.render(<CalendarStaffing eventId="linked" headers={{ "x-department-id": "site" }} csrfToken="" onSaved={() => {}} />);
  await waitFor(() => document.querySelector("summary"));
  if (calls.length) throw Error("Loaded before opening");
  document.querySelector("summary").click();
  const team = () => document.body.textContent;
  await waitFor(() => team().includes("Alex Example · accepted"));
  if (team().includes("Private person") || !team().includes("Name hidden in ChurchTools") ||
      !team().includes("Jo Example · declined") || !team().includes("Sam Example · pending")) throw Error("Wrong staffing " + team());
  document.querySelector("button[aria-pressed]").click();
  await waitFor(() => !team().includes("Predigt"));
  if (!team().includes("Video") || !team().includes("Moderation") || !team().includes("Band") || team().includes("Audio"))
    throw Error("Incorrect outstanding positions");
  [...document.querySelectorAll("button")].find(b => b.textContent === "Refresh team").click();
  await waitFor(() => !team().includes("Band"));
  root.unmount();
  document.body.textContent = "PASS calendar service team";
}
test().catch(error => { document.body.textContent = String(error); });
