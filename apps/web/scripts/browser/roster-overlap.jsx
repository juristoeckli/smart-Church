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
const root = createRoot(document.getElementById("root"));
function render(matrix, schedule) {
  root.render(<StaffingRosterMatrix matrix={matrix} schedule={schedule}
  markedEvents={new Set()} today="2026-11-20" onOpenSlot={(event, index) => { opened = [event.id, index]; }} />);
 }
render(matrix, schedule);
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
  const review = document.querySelector(".roster-overlap-review");
  review.querySelector("summary").click();
  const duties = review.querySelectorAll("li button");
  if (duties.length !== 2 || !review.textContent.includes("Lee Example")) throw Error("Missing pair");
  duties[0].click();
  if (opened.join() !== "a,0") throw Error("Wrong first duty");
  duties[1].click();
  if (opened.join() !== "b,1") throw Error("Wrong second duty");
  const both = [early, { ...late, title: "=Late" }];
  render(buildStaffingMatrix(both, [{ id: "person", firstName: "Lee", lastName: "Example" }],
    () => true, d => d, event => event.startTime), both);
  await pause();
  if (links().length !== 2 || review.querySelectorAll("li").length !== 1) throw Error("Duplicate pair");
  let csv, filename;
  URL.createObjectURL = blob => { csv = blob; return "blob:fixture"; };
  HTMLAnchorElement.prototype.click = function () { filename = this.download; };
  review.querySelector("button").click();
  const text = await csv.text();
  if (filename !== "overlapping-duties.csv" || text.split("\r\n").length !== 2 ||
      !text.includes("'=Late") || !text.includes("Video") || !text.includes("Audio") || text.includes("Band")) {
    throw Error("Incorrect overlap export " + text);
  }
  toggle.click();
  await pause();
  if (links().length || document.querySelector(".roster-overlap-review")) throw Error("Conflict remained after toggle");
  document.body.textContent = "PASS roster overlaps";
}
check().catch(error => { document.body.textContent = String(error); });
