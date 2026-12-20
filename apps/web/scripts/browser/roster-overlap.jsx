import React from "react";
import { createRoot } from "react-dom/client";
import { StaffingRosterMatrix, buildStaffingMatrix } from "../../src/StaffingRosterMatrix";

const role = { contactId: "person", name: "Audio", category: "Tech" };
const early = { id: "a", title: "Early", eventDate: "2026-11-29", startTime: "09:00", endTime: "10:30",
  positions: [role, { ...role, name: "Declined", responseStatus: "declined" }] };
const late = { ...early, id: "b", title: "Late", startTime: "10:00", endTime: "11:00",
  positions: [{ name: "Open" }, { ...role, name: "Video" }, { ...role, name: "Band", sourceResponseStatus: "declined" }] };
const schedule = [early, late, { ...late, id: "c", cancelledAt: "2026-10-01" }, { ...late, id: "d", startTime: "10:30" }];
const matrix = buildStaffingMatrix([early], [{ id: "person", firstName: "Lee", lastName: "Example" }],
  () => true, d => d, event => event.startTime);
let opened;
createRoot(document.getElementById("root")).render(<StaffingRosterMatrix matrix={matrix} schedule={schedule}
  markedEvents={new Set()} today="2026-11-20" onOpenSlot={(event, index) => { opened = [event.id, index]; }} />);
const pause = () => new Promise(resolve => setTimeout(resolve, 80));
async function check() {
  await pause();
  const toggle = document.querySelector(".staffing-roster-tools input");
  const links = () => document.querySelectorAll(".staffing-roster-table .user-access-feedback button");
  if (!toggle || links().length) throw Error("Unexpected initial conflict state");
  toggle.click();
  await pause();
  if (links().length !== 1 || !links()[0].textContent.includes("Video")) throw Error("Wrong conflicts " + links().length);
  links()[0].click();
  if (opened?.join() !== "b,1") throw Error("Opened wrong duty");
  toggle.click();
  await pause();
  if (links().length) throw Error("Conflict remained after toggle");
  document.body.textContent = "PASS roster overlaps";
}
check().catch(error => { document.body.textContent = String(error); });
