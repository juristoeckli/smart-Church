import React from "react";
import { effectiveServicePlanRoles } from "../../src/service-plan-responsibility-ui";
import { WorshipPlanning } from "../../src/WorshipPlanning";
import { MissingRunSheetRoles } from "../../src/MissingRunSheetRoles";
import { updateServicePlanRoleReference } from "../../src/StaffingRoleSlotCounts";
import { createRoot } from "react-dom/client";
import { ServicesEvents } from "../../src/ServicesEvents";

const target = { id: "target", title: "Service", eventDate: "2099-05-10", kind: "service", location: "Hall",
  rosterRevision: "123.000001", startTime: "10:00", endTime: "11:00", isAllDay: false, assetIds: [],
  positions: [{ name: "Video", guestAssigneeName: "Guest" }], timePlan: [] };
const source = { ...target, id: "source", title: "Earlier", startTime: "08:00", endTime: "09:00",
  positions: [{ name: "Audio", contactId: "private" }],
  timePlan: [{ title: "Opening", durationMinutes: 5, position: "Audio", notes: "private", responsibleContactIds: ["private"] },
    { title: "Reading", position: "Bild" }, { title: "Closing", position: "BILD" }] };
const writes = [];
window.fetch = async (url, options) => {
  if (options?.method && options.method !== "GET") {
    writes.push([url, JSON.parse(options.body)]);
    return Response.json({ error: "Captured" }, { status: 400 });
  }
  if (url.includes("song-categories")) return Response.json({ categories: [] });
  if (url.includes("song-sources")) return Response.json({ sources: [] });
  if (url.includes("song-marks")) return Response.json({ songIds: [] });
  if (url === "/api/events") return Response.json([target, source]);
  if (url === "/api/events/staffing-roles") return Response.json({ roles: [{ id: "sound", category: "Tech", name: "Audio" }] });
  if (url === "/api/events/target") return Response.json(target);
  return Response.json([]);
};
const root = createRoot(document.getElementById("root"));
root.render(<ServicesEvents accountId="manager" departmentId="site" departmentLocation="Hall" departmentTimeZone="Europe/Zurich"
  contacts={[]} canManage csrfToken="test" onNotice={() => {}} />);
async function waitFor(find) {
  for (let attempt = 0; attempt < 60; attempt++) {
    const result = find();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  throw Error("Missing " + find + " " + document.body.innerText.slice(-240));
}
const button = label => [...document.querySelectorAll("button")].find(el => el.textContent.includes(label));
function choose(input, value) {
  input.value = value;
  input.dispatchEvent(new Event("change", { bubbles: true }));
}
async function test() {
  (await waitFor(() => [...document.querySelectorAll("button")].find(el => el.textContent === "List"))).click();
  (await waitFor(() => document.querySelector('button[aria-label="Edit Service"]'))).click();
  choose(await waitFor(() => document.querySelector(".service-agenda-copy select")), "source");
  choose(await waitFor(() => document.querySelector(".agenda-role-mapping select")), "Audio");
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("1/2"));
  (await waitFor(() => button("Keep unmatched roles for review (1)"))).click();
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("2/2"));
  const links = [...document.querySelectorAll(".agenda-role-mapping select")];
  if (links.map(el => el.value).join() !== "Audio,BILD" || button("Keep unmatched roles for review")) {
    throw new Error("Bulk review must preserve manual links and deduplicate missing names");
  }
  choose(links[1], "");
  await waitFor(() => button("Keep unmatched roles for review (1)"));
  choose(links[1], "BILD");
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("2/2"));
  (await waitFor(() => button("Replace draft agenda"))).click();
  const includeSimilar = await waitFor(() => document.querySelector(".include-similar-vacancies"));
  if (includeSimilar.checked || button("Add vacant positions (2)")) throw Error("Similar position included by default");
  includeSimilar.click();
  const many = await waitFor(() => button("Add vacant positions (2)"));
  const editor = many.form;
  many.click();
  await waitFor(() => editor.querySelectorAll(".service-position-row").length === 3);
  if (editor.textContent.includes("Run-sheet roles without positions")) throw new Error("Added roles still flagged as missing");
  (await waitFor(() => button("Undo added positions"))).click();
  await waitFor(() => editor.querySelectorAll(".service-position-row").length === 1);
  const add = await waitFor(() => button("Add vacant position · Tech"));
  const form = add.form;
  add.click();
  await waitFor(() => form.querySelectorAll(".service-position-row").length === 2);
  const mapVideo = async () => {
    choose(await waitFor(() => document.querySelector('select[aria-label="Choose existing position · BILD"]')), "video");
    (await waitFor(() => button("Link all listed items (2)")?.disabled === false && button("Link all listed items (2)"))).click();
    return waitFor(() => button("Undo role link"));
  };
  (await mapVideo()).click();
  await mapVideo();
  if (writes.length) throw Error("Draft sent a request before save");
  form.requestSubmit();
  await waitFor(() => writes.length);
  const [url, payload] = writes[0];
  if (writes.length !== 1 || url !== "/api/events/target" || payload.positions.length !== 2 ||
    payload.positions[0].guestAssigneeName !== "Guest" || payload.positions[1].staffingRoleId !== "sound" ||
    payload.positions[1].category !== "Tech" || payload.positions[1].contactId || payload.timePlan[0].position !== "Audio" ||
    payload.timePlan.length !== 3 || payload.timePlan.slice(1).some(item => item.position !== "Video") ||
    JSON.stringify(payload).includes("private")) throw Error("Incorrect draft " + JSON.stringify(payload));
  const [updated] = updateServicePlanRoleReference([{ title: "Read", responsiblePositions: ["Bild", "VIDEO", "Audio"],
    responsibilityText: "Bild [BILD]? [Audio]", responsibleContactIds: ["person"] }], target.positions, "Bild", "Video");
  if (updated.responsibilityText !== "Bild [Video]? [Audio]" || updated.responsiblePositions.join() !== "Video,Audio" ||
      updated.responsibleContactIds.join() !== "person") throw Error("Incorrect responsibility references");
  const catalog = { roles: [
    { name: "Audio", id: "audio", onlyAssignFromGroups: true },
    { name: "Band", id: "band1" }, { name: "BAND", id: "band2" },
  ] };
  const plan = [...source.timePlan, { title: "Song", position: "Band" },
    { title: "Hidden", position: "Private", songRestricted: true }];
  let result;
  const render = count => root.render(<MissingRunSheetRoles catalog={catalog} plan={plan}
    positions={Array.from({ length: count }, (_, i) => ({ name: "Role " + i }))}
    onChange={next => { result = next; }} />);
  render(39);
  await waitFor(() => button("Add vacant positions (2)")?.disabled);
  button("Add vacant positions (2)").click();
  if (result) throw Error("Exceeded capacity");
  render(38);
  await waitFor(() => button("Add vacant positions (2)")?.disabled === false);
  button("Add vacant positions (2)").click();
  if (result?.length !== 40 || !result[38].onlyAssignFromGroups || result[38].staffingRoleId !== "audio" ||
      result[39].name !== "Bild" || result[39].staffingRoleId) throw Error("Incorrect batch draft");
  root.render(<WorshipPlanning departmentId="test" csrfToken="" contacts={[]} canManage today="2099-05-10"
    staffingRoleCatalog={catalog} onClose={() => {}} onChanged={() => {}} onNotice={() => {}}
    initialTemplate={{ name: "Weekly", active: true, positions: [], items: source.timePlan.map(({ title, position }) =>
      ({ title, position, durationMinutes: 5 })) }} />);
  const addTemplate = await waitFor(() => button("Add vacant positions (2)")?.form && button("Add vacant positions (2)"));
  const templateForm = addTemplate.form;
  addTemplate.click();
  await waitFor(() => templateForm.querySelectorAll(".worship-position").length === 2);
  templateForm.requestSubmit();
  await waitFor(() => writes.length === 2);
  const [endpoint, template] = writes[1];
  if (endpoint !== "/api/service-plan-templates" || template.positions[0].staffingRoleId !== "audio" ||
      "onlyAssignFromGroups" in template.positions[0] || template.positions[1].name !== "Bild" ||
      template.items.length !== 3) throw Error("Incorrect template " + JSON.stringify(template));
  const roster = [{ name: "Audio" }, { name: "Video" }];
  const originalPlan = [
    { title: "Welcome", responsiblePositions: ["Ton", "Bild", "Audio"], responsibilityText: "[TON] [Bild]", responsibleContactIds: ["person"] },
    { title: "Later", position: "Bild" }, { title: "Private", position: "Ton", songRestricted: true },
    { title: "Part", position: "Bild", isSectionHeading: true }, { title: "Other", position: "Band" },
  ];
  let linkedPlan = originalPlan;
  const renderLinks = (items, positions = roster) => root.render(<MissingRunSheetRoles plan={items} positions={positions}
    catalog={catalog} onChange={() => { throw Error("Roster changed"); }}
    onRelink={next => { linkedPlan = next; renderLinks(next); }} />);
  renderLinks(originalPlan);
  const chooseLink = async (name, target) => {
    const field = await waitFor(() => document.querySelector('select[aria-label="Choose existing position · ' + name + '"]'));
    field.value = target;
    field.dispatchEvent(new Event("change", { bubbles: true }));
  };
  (await waitFor(() => button("Select suggested links (2)"))).click();
  await waitFor(() => button("Link selected roles (2)"));
  if (linkedPlan !== originalPlan || document.querySelector('select[aria-label$="· Ton"]').value !== "audio" ||
      document.querySelector('select[aria-label$="· Bild"]').value !== "video") throw Error("Unreviewed suggestions changed plan");
  (await waitFor(() => button("Link selected roles (2)"))).click();
  const undoLinks = await waitFor(() => button("Undo role link"));
  if (linkedPlan[0].responsiblePositions.join() !== "Audio,Video" || linkedPlan[0].responsibilityText !== "[Audio] [Video]" ||
      linkedPlan[0].responsibleContactIds.join() !== "person" || linkedPlan[1].position !== "Video" ||
      linkedPlan.slice(2).some((item, index) => item !== originalPlan[index+2]) || !undoLinks.textContent.includes("Bild → Video"))
    throw Error("Incorrect batch links");
  undoLinks.click();
  await waitFor(() => linkedPlan === originalPlan && button("Link selected roles (2)"));
  button("Link selected roles (2)").click();
  await waitFor(() => button("Undo role link"));
  renderLinks(linkedPlan, [...roster, {name:"Stage"}]);
  await waitFor(() => !button("Undo role link"));
  root.render(<MissingRunSheetRoles key="aliases" plan={[
    {title:"Start", responsiblePositions:["Ton", "Bild", "Piano", "Ton 2", "Kamera", "Predigt"]},
  ]} positions={["Audio","Sound","Video","Drums","Camera","Pastor"].map(name => ({name}))}
    catalog={catalog} onChange={()=>{}} onRelink={()=>{throw Error("Unexpected automatic link");}} />);
  await waitFor(() => button("Select suggested links (2)"));
  await chooseLink("Bild", "sound");
  (await waitFor(() => button("Select suggested links (1)"))).click();
  await waitFor(() => button("Link selected roles (2)"));
  for (const [name, expected] of [["Ton",""], ["Bild","sound"], ["Kamera","camera"], ["Piano",""], ["Ton 2",""], ["Predigt",""]]) {
    if (document.querySelector('select[aria-label$="· ' + name + '"]').value !== expected) throw Error("Wrong role suggestion " + name);
  }
  root.unmount();
  const names = effectiveServicePlanRoles({position:"Prédication", responsiblePositions:["PRE\u0301DICATION", "Predication"]});
  if (names.join("|") !== "Prédication|Predication") throw Error("Role normalization lost distinct accents or duplicated roles");
  document.body.textContent = "PASS agenda role copy";
}
test().catch(error => { document.body.textContent = String(error); });
