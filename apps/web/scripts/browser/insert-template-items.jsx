import React from "react";
import { createRoot } from "react-dom/client";
import { PlanTemplatePicker, shiftedAgendaTimes, CopyEventAgenda, InsertTemplateItems, changedSongSlots, insertAgendaItems } from "../../src/CopyEventAgenda";

const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
async function waitFor(condition) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for " + condition + " " + document.body.innerText.slice(-180));
}
async function check() {
  const root = createRoot(document.getElementById("root"));
  const original = [{ title: "Intro", timing: "before-service", agendaItemId: "original" }, { title: "Talk", timing: "service" }];
  const roster = [{ name: "Audio", contactId: "one" }];
  const template = { id: "t", name: "Sunday", active: true, positions: [{ name: "Audio" }, { name: "Band", category: "Music", swapAllowed: false, qualificationIds: ["keys"] }, { name: "Lights" }],
    items: [{ title: "Music", notes: "Piano", position: "Band", agendaItemId: "source", responsibleContactIds: ["other"] },
      { title: "Sound", position: "Audio" }, { title: "Lights", position: "Lights" }, { title: "Secret", songRestricted: true }] };
  const qualifications = [{ id: "keys", name: "Keyboard", category: "Worship", active: true }];
  const applied = [];
  const showPicker = (positions, locked = false, source = template) => root.render(<form><PlanTemplatePicker
    qualifications={qualifications} templates={[source]} positions={positions} editing itemCount={2} locked={locked} applied=""
    onApply={(id, form) => applied.push([id, form])} /></form>);
  showPicker(roster);
  await waitFor(() => document.querySelector("select"));
  function choose() {
    const picker = document.querySelector("select");
    picker.value = "t";
    picker.dispatchEvent(new Event("change", { bubbles: true }));
  }
  choose();
  await waitFor(() => button("Apply template"));
  const preview = document.querySelector('[role="status"]').textContent;
  if (applied.length || !preview.includes("3 / 40") || !preview.includes("2 → 4") ||
      !preview.includes("Music · Band · Required qualifications (1) Worship / Keyboard · Swaps disabled") || preview.includes("Audio")) throw Error("Wrong template preview " + preview);
  button("Cancel").click();
  await waitFor(() => !button("Apply template"));
  if (applied.length) throw Error("Cancel applied template");
  showPicker(roster, false, { ...template, name: "Missing qualification", positions: [{ name: "Band", qualificationIds: ["hidden-id"] }] });
  await waitFor(() => document.querySelector("select").textContent.includes("Missing qualification"));
  choose();
  await waitFor(() => button("Apply template"));
  const missing = document.querySelector('[role="status"]').textContent;
  if (!missing.includes("Required qualifications (1) Unavailable") || missing.includes("hidden-id")) throw Error(missing);
  button("Cancel").click();
  await waitFor(() => !button("Apply template"));
  showPicker(roster);
  await waitFor(() => document.querySelector("select").textContent.includes("Sunday"));
  const revised = { ...template, revision:"v2", items:[
    {title:"Welcome", startTime:"09:55", durationMinutes:5, position:"Audio"},
    {title:"Private song", songRestricted:true}
  ] };
  choose();
  await waitFor(() => button("Apply template"));
  showPicker(roster, false, revised);
  await waitFor(() => button("Use this revision"));
  const details = document.querySelector(".event-plan-template-select details");
  if (!button("Apply template").disabled || !details.open || details.textContent.includes("Private song") ||
      !details.innerText.includes("09:55 · Welcome · 5 min · Audio")) throw Error("Stale template review");
  button("Apply template").click();
  if (applied.length) throw Error("Stale template was applied");
  button("Use this revision").click();
  await waitFor(() => !button("Apply template").disabled);
  showPicker(roster, false, {...revised});
  await waitFor(() => !button("Use this revision"));
  button("Cancel").click();
  showPicker(roster);
  await waitFor(() => !button("Apply template"));
  choose();
  await waitFor(() => button("Apply template"));
  showPicker(Array.from({ length: 39 }, () => ({ name: "Volunteer" })));
  await waitFor(() => button("Apply template").disabled);
  button("Apply template").click();
  if (applied.length) throw Error("Excess duties applied");
  document.querySelector(".template-use-positions").click();
  await waitFor(() => button("Leave remaining roles unassigned"));
  if (!button("Apply template").disabled) throw Error("Unresolved roles allowed");
  button("Leave remaining roles unassigned").click();
  await waitFor(() => !button("Apply template").disabled && document.querySelector('[role="status"]').textContent.includes("39 / 40"));
  document.querySelector(".template-use-positions").click();
  await waitFor(() => button("Apply template").disabled);
  showPicker(roster);
  await waitFor(() => !button("Apply template").disabled);
  button("Apply template").click();
  if (applied.length !== 1 || applied[0][0] !== "t" || applied[0][1] !== document.querySelector("form")) throw Error("Wrong template target");
  showPicker(roster, true);
  await waitFor(() => document.querySelector("select").disabled && !button("Apply template"));
  const showDefaults = (allDay, roleName = "Welcome") => root.render(<form><PlanTemplatePicker allDay={allDay}
    templates={[{...template, eventDefaults: {location: "Hall", startTime:"10:15", endTime:"11:30", description:"Doors open early"}}]}
    positions={[{ name: roleName, category: "Hosts" }]} editing={false} itemCount={0} locked={false} applied=""
    onApply={(...args) => applied.push(args)} /></form>);
  showDefaults(false);
  await waitFor(() => !document.querySelector("select").disabled);
  choose();
  await waitFor(() => document.querySelector(".template-keep-positions"));
  const review = () => document.querySelector('[role="status"]').textContent;
  if (!["Hall","10:15","11:30","Doors open early"].every(value => review().includes(value))) throw Error("Missing default preview");
  showDefaults(true);
  await waitFor(() => !review().includes("10:15"));
  if (!review().includes("Hall") || review().includes("11:30")) throw Error("Incorrect all-day preview");
  if (!review().includes("− #1 Hosts · Welcome") || !review().includes("3 / 40")) throw Error("Missing replacement warning");
  document.querySelector(".template-keep-positions").click();
  document.querySelector(".template-use-defaults").click();
  await waitFor(() => review().includes("4 / 40") && !review().includes("Positions to remove"));
  if (review().includes("defaults will") || !review().includes("+ #2 Audio")) throw Error("Incorrect preservation preview");
  button("Apply template").click();
  if (!applied[1][2].keepPositions || applied[1][2].useDefaults || !applied[1][2].usePlan || !applied[1][2].usePositions) throw Error("Template application ignored choices");
  await waitFor(() => !button("Apply template"));
  choose();
  await waitFor(() => button("Apply template"));
  document.querySelector(".template-use-plan").click();
  document.querySelector(".template-use-defaults").click();
  await waitFor(() => review().includes("Keep run sheet"));
  button("Apply template").click();
  if (applied[2][2].usePlan || !applied[2][2].usePositions) throw Error("Roster-only selection lost");
  await waitFor(() => !button("Apply template"));
  choose();
  await waitFor(() => button("Apply template"));
  document.querySelector(".template-use-positions").click();
  document.querySelector(".template-use-defaults").click();
  document.querySelector(".template-use-plan").click();
  await waitFor(() => button("Apply template").disabled && review().includes("1 / 40"));
  if (review().includes("Welcome") || review().includes("Band")) throw Error("Unselected roster in preview");
  document.querySelector(".template-use-plan").click();
  await waitFor(() => document.querySelector(".template-role-links select"));
  const roleLink = document.querySelector(".template-role-links select");
  if (!button("Apply template").disabled || !roleLink.closest("label").textContent.includes("Band")) throw Error("Missing role review");
  roleLink.value = ":Welcome";
  roleLink.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(() => roleLink.value === ":Welcome");
  button("Leave remaining roles unassigned").click();
  await waitFor(() => !button("Apply template").disabled);
  showDefaults(true, "Hosts");
  await waitFor(() => button("Apply template").disabled && roleLink.value === "?");
  showDefaults(true);
  await waitFor(() => !button("Apply template").disabled && roleLink.value === ":Welcome");
  button("Apply template").click();
  const mappedCues = applied[3][2].mappedPlan;
  if (mappedCues[0].position !== "Welcome" || mappedCues[0].responsibleContactIds[0] !== "other" ||
      mappedCues[1].position || mappedCues[2].responsiblePositions || template.items[0].position !== "Band")
    throw Error("Plan-only mapping lost a person or retained unmatched roles");
  if (!applied[3][2].usePlan || applied[3][2].usePositions || applied[3][2].useDefaults) throw Error("Plan-only selection lost");
  let result;
  function insertView(draft, positions) {
    root.render(<InsertTemplateItems qualifications={qualifications} templates={[template]} draft={draft} positions={positions}
      onApply={(plan, slots) => { result = [plan, slots]; insertView(plan, slots); }} />);
  }
  insertView(original, roster);
  await waitFor(() => document.querySelector(".insert-template-items"));
  document.querySelector("summary").click();
  const picker = document.querySelector("select");
  picker.value = "t";
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Insert selected"));
  if (document.body.textContent.includes("Secret")) throw Error("Restricted template song");
  document.querySelector("details details summary").click();
  document.querySelectorAll("li input")[2].click();
  await waitFor(() => document.body.textContent.includes("Worship / Keyboard"));
  const after = document.querySelectorAll("select")[1];
  after.value = "1";
  after.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Insert selected").textContent.includes("(2)"));
  await waitFor(() => document.querySelectorAll("select").length === 3);
  const phase = document.querySelectorAll("select")[2];
  if (phase.selectedOptions[0].textContent !== "All before the service") throw Error("Default timing changed");
  phase.value = "1";
  phase.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => phase.selectedOptions[0].textContent.includes("Sound"));
  button("Insert selected").click();
  await waitFor(() => button("Undo insertion"));
  const [plan, slots] = result;
  if (plan.map(i => i.title).join() !== "Intro,Music,Sound,Talk" || plan[1].timing !== "before-service" || plan[2].timing !== "service" ||
      plan[1].agendaItemId || plan[1].responsibleContactIds || plan[1].notes !== "Piano" || plan[0].agendaItemId !== "original" ||
      slots.length !== 2 || slots[0] !== roster[0] || slots[1].name !== "Band" || slots[1].swapAllowed !== false || slots[1].qualificationIds?.[0] !== "keys") throw Error("Invalid template merge");
  button("Undo insertion").click();
  await waitFor(() => result[0] === original && result[1] === roster);
  const fullRoster = [...roster, ...Array.from({length:39}, (_,i) => ({name:"Volunteer " + i}))];
  insertView(original, fullRoster);
  await waitFor(() => picker.value === "");
  picker.value = "t";
  picker.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(() => button("Insert selected")?.disabled && document.body.textContent.includes("42/40"));
  document.querySelector(".template-existing-roster").click();
  await waitFor(() => document.querySelectorAll(".template-role-links select").length === 2);
  const bandLink = document.querySelector(".template-role-links select");
  bandLink.value = ":Audio";
  bandLink.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(() => bandLink.value === ":Audio");
  if (!button("Insert selected").disabled) throw Error("Unresolved Lights role");
  button("Leave remaining roles unassigned").click();
  await waitFor(() => !button("Insert selected").disabled);
  button("Insert selected").click();
  await waitFor(() => button("Undo insertion"));
  const [remapped, preserved] = result;
  if (preserved !== fullRoster || remapped.length !== 5 || remapped[2].position !== "Audio" ||
      remapped[2].notes !== "Piano" || remapped[2].responsibleContactIds || remapped[3].position !== "Audio" ||
      remapped[4].position || remapped[4].responsiblePositions) throw Error("Invalid mapped insertion");
  button("Undo insertion").click();
  await waitFor(() => result[0] === original && result[1] === fullRoster);
  const anchor = { title: "Opening", durationMinutes: 5 };
  const song = { title: "Reprise", durationMinutes: 0, songId: "s" };
  const block = [anchor, song];
  const split = insertAgendaItems(block, [{title: "Reading"}], 1);
  if (changedSongSlots(block, [{title: "Reading"}], new Set(), split, 1)[0] !== "#3 Reprise → #2 Reading")
    throw Error("Missed changed draft slot");
  const replacement = [{ title: "Talk" }, anchor, song];
  if (changedSongSlots([], replacement, new Set([1]), [replacement[0], song], 0)[0] !== "#2 Reprise → #1 Talk")
    throw Error("Missed changed replacement slot");
  const restricted = [{ ...anchor, songRestricted: true }, song];
  const join = insertAgendaItems(restricted, [song], 2);
  if (changedSongSlots(restricted, [song], new Set(), join, 2)[0] !== "#3 Reprise → #1 —")
    throw Error("Restricted slot leaked");
  template.items = [{ title: "Music", isSectionHeading: true }, ...block,
    { title: "Words", isSectionHeading: true }, { title: "Reading" }];
  insertView(original, roster);
  await waitFor(() => !button("Undo insertion"));
  picker.value = "t";
  picker.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Clear section"));
  document.querySelector("details details summary").click();
  button("Clear section").click();
  await waitFor(() => button("Insert selected").textContent.includes("(2)"));
  button("Select section").click();
  await waitFor(() => button("Insert selected").textContent.includes("(5)"));
  button("Clear shared slot").click();
  await waitFor(() => button("Insert selected").textContent.includes("(3)"));
  button("Select shared slot").click();
  await waitFor(() => button("Insert selected").textContent.includes("(5)"));
  document.querySelectorAll("li input")[1].click();
  await waitFor(() => document.body.textContent.includes("Reprise → #2 Talk"));
  document.querySelectorAll("li input")[1].click();
  await waitFor(() => !document.body.textContent.includes("Songs changing time slots"));
  const source = { id: "previous", eventDate: "2026-12-20", title: "Sunday", timePlan: [
    { title: "Start", isSectionHeading: true },
    { title: "Hidden", songRestricted: true, position: "Private" },
    { title: "Music", position: "Ton", responsiblePositions: ["Band"], responsibleContactIds: ["old"], notes: "Private" },
    { title: "Talk", position: "Ton", responsibilityText: "Private" },
  ] };
  let copied;
  root.render(<CopyEventAgenda positions={[{ name: "Audio", contactId: "new" }, { name: "Band" }]}
    draft={original} events={[source]} today={source.eventDate} date={source.eventDate}
    formatTime={() => "10:00"} onCopy={next => { copied = next; }} />);
  await waitFor(() => document.querySelector(".service-agenda-copy select"));
  const previous = document.querySelector(".service-agenda-copy select");
  previous.value = "previous";
  previous.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Match identical names"));
  if (document.body.textContent.includes("Private")) throw Error("Restricted source role");
  document.querySelector(".agenda-role-mapping summary").click();
  const link = document.querySelector(".agenda-role-mapping select");
  link.value = "Audio";
  link.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("1/2"));
  button("Match identical names").click();
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("2/2"));
  button("Replace draft agenda").click();
  if (copied.length !== 3 || copied[1].responsiblePositions.join() !== "Audio,Band" ||
      copied[2].position !== "Audio" || copied.some(row => row.notes || row.responsibleContactIds || row.responsibilityText))
    throw Error("Unsafe role copy");
  button("Clear role links").click();
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("0/2"));
  button("Insert selected").click();
  if (copied.length !== 5 || copied.some(row => row.position || row.responsiblePositions)) throw Error("Stale role link");
  const overnight = shiftedAgendaTimes([{ title: "Intro", startTime: "23:55" }, { title: "Next", startTime: "00:15" }],
    { startTime: "23:45", endTime: "00:30" }, { startTime: "09:00" });
  if (overnight.invalid.size || overnight.shifted.map(i => i.startTime).join() !== "09:10,09:30") throw Error("Overnight shift");
  const early = shiftedAgendaTimes([{ title: "Warmup", startTime: "09:30" }], { startTime: "10:00" }, { startTime: "00:10" });
  if (!early.invalid.has(0)) throw Error("Missed previous day");
  const archive = { ...source, id: "old", eventDate: "2024-12-24", title: "Christmas", agendaTitle: "Carols" };
  const future = { ...source, id: "future", eventDate: "2027-12-24", title: "Christmas" };
  const history = Array.from({ length: 24 }, (_, i) => ({ ...source, id: String(i), eventDate: "2025-12-24" }));
  root.render(<CopyEventAgenda key="search" events={[archive, future, ...history, { ...archive, id: "target" },
    { ...archive, id: "cancel", cancelledAt: "2024-01-01" }, { ...archive, id: "hidden", timePlan: [source.timePlan[1]] }]}
    targetId="target" today="2026-01-01" date="2026-02-01" formatTime={() => "10:00"} onCopy={() => {}} />);
  await waitFor(() => document.querySelector("select")?.options.length === 21);
  button("Search all run sheets").click();
  await waitFor(() => document.querySelector("select").options.length === 27);
  const search = document.querySelector("input[type=search]");
  const [from, until] = document.querySelectorAll("input[type=date]");
  const input = (field, value) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  };
  input(search, "Christmas MUSIC ton");
  await waitFor(() => document.querySelector("select").options.length === 3);
  input(from, "2024-12-24");
  input(until, "2024-12-24");
  await waitFor(() => document.querySelector("select").options.length === 2);
  const chosen = document.querySelector("select");
  if (chosen.options[1].value !== "old") throw Error("Missing archived run sheet");
  chosen.value = "old";
  chosen.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Replace draft agenda"));
  input(search, "Private");
  await waitFor(() => chosen.disabled && !button("Replace draft agenda"));
  input(from, "2027-12-24");
  await waitFor(() => document.body.textContent.includes("End date must"));
  input(search, "Christmas");
  input(until, "2027-12-24");
  await waitFor(() => chosen.options[1]?.value === "future");
  button("Show recent services").click();
  await waitFor(() => chosen.options.length === 21 && !chosen.value);
  const timed = { ...source, startTime: "10:00", timePlan: [
    { title: "Talk", startTime: "10:05", durationMinutes: 10 }, { title: "Prayer", startTime: "10:45" }] };
  root.render(<CopyEventAgenda key="times" events={[timed]} destination={{ startTime: "23:30" }} draft={original}
    today={source.eventDate} date={source.eventDate} formatTime={e => e.startTime} onCopy={plan => { copied = plan; }} />);
  await waitFor(() => document.querySelector("select").options.length === 2);
  const timeSource = document.querySelector("select");
  timeSource.value = "previous";
  timeSource.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.body.textContent.includes("Shift fixed times"));
  document.querySelector(".stack > label input").click();
  await waitFor(() => button("Replace draft agenda").disabled);
  if (button("Insert selected").disabled || !document.body.textContent.includes("ignores fixed times")) throw Error("Relative insertion");
  if (!document.body.textContent.includes("10:05 → 23:35")) throw Error("Missing shift preview");
  document.querySelectorAll("li input")[1].click();
  await waitFor(() => !button("Replace draft agenda").disabled);
  button("Replace draft agenda").click();
  if (copied.length !== 1 || copied[0].startTime !== "23:35" || copied[0].durationMinutes !== 10 ||
      timed.timePlan[0].startTime !== "10:05") throw Error("Shift changed source or duration");
}
check().then(() => { document.body.textContent = "PASS template insertion"; })
  .catch(error => { document.body.textContent = "FAIL " + error; });
