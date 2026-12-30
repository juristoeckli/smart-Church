import React from "react";
import { createRoot } from "react-dom/client";
import { ServiceTemplateImport } from "../../src/modules/churchtools-sync/ServiceTemplateImport";

let submitted;
window.fetch = async (_, options) => {
  const body = JSON.parse(options.body);
  const name = body.staffingRoleMappings?.[0].staffingRoleId === "audio" ? "Audio" : "Sound";
  if (body.reviewHash) {
    submitted = body;
    return Response.json({ created: 1 });
  }
  return Response.json({
    reviewHash: "review-" + name, staffingRoleChoices: [{ id: "audio", name: "Audio", category: "Tech" }],
    rows: [{ sourceId: "8", status: "create", name: "Sunday", omitted: name === "Sound" ? ["unavailable_role_teams"] : [], blocked: [],
      staffingMappings: [{ sourceStaffingRoleKey: "source", sourceName: "Sound", sourceCategory: "Hall", count: 2 },
        { sourceStaffingRoleKey: "stream", sourceName: "Sound", sourceCategory: "Stream", count: 1 }],
      positions: [{ name, category: name === "Audio" ? "Tech" : "Hall" }, { name, category: name === "Audio" ? "Tech" : "Hall" }, { name: "Sound", category: "Stream" }], items: ["Intro", "Talk"].map(title => ({ title, responsiblePositions: [name] })) }],
  });
};
const wait = () => new Promise(resolve => setTimeout(resolve, 80));
const button = prefix => [...document.querySelectorAll("button")].find(b => b.textContent.startsWith(prefix));
async function select(field, value) {
  field.value = value;
  field.dispatchEvent(new Event("change", { bubbles: true }));
  await wait();
}
async function run() {
  createRoot(document.getElementById("root")).render(<ServiceTemplateImport departmentId="test" csrfToken="" t={s => s} />);
  await wait();
  await select(document.querySelector("select"), "agenda");
  button("Review service").click();
  await wait();
  document.querySelector("summary").click();
  if (!document.body.innerText.includes("Intro · Sound")) throw Error("Missing initial role");
  if (!document.body.innerText.includes("Some team names are unavailable")) throw Error("Missing team warning");
  const labels = [...document.querySelectorAll("fieldset select")].map(select => select.closest("label").innerText);
  if (!labels[0].includes("Hall · Sound") || !labels[0].includes("Sunday × 2") || !labels[1].includes("Stream · Sound")) throw Error("Indistinguishable source teams");
  await select(document.querySelector("fieldset select"), "audio");
  if (!document.querySelector("input").matches(":disabled")) throw Error("Stale review selectable");
  button("Review service").click();
  await wait();
  if (!["Volunteer slots · Tech · Audio, Tech · Audio, Stream · Sound", "Intro · Audio", "Talk · Audio"].every(s => document.body.innerText.includes(s)))
    throw Error("Inconsistent role preview");
  document.querySelector("input").click();
  await wait();
  button("Import selected").click();
  await wait();
  if (submitted?.kind !== "agenda" || submitted.reviewHash !== "review-Audio" ||
      submitted.sourceIds.join() !== "8" || submitted.staffingRoleMappings[0].sourceStaffingRoleKey !== "source")
    throw Error("Wrong reviewed import");
  document.body.textContent = "PASS template role import";
}
run().catch(error => { document.body.textContent = String(error); });
