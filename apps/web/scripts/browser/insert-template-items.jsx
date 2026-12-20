import React from "react";
import { createRoot } from "react-dom/client";
import { InsertTemplateItems } from "../../src/CopyEventAgenda";

const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
async function waitFor(condition) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for the selected agenda");
}
async function check() {
  const root = createRoot(document.getElementById("root"));
  const original = [{ title: "Intro", timing: "before-service", agendaItemId: "original" }, { title: "Talk", timing: "service" }];
  const roster = [{ name: "Audio", contactId: "one" }];
  const template = { id: "t", name: "Sunday", active: true, positions: [{ name: "Audio" }, { name: "Band" }, { name: "Lights" }],
    items: [{ title: "Music", notes: "Piano", position: "Band", agendaItemId: "source", responsibleContactIds: ["other"] },
      { title: "Sound", position: "Audio" }, { title: "Lights", position: "Lights" }, { title: "Secret", songRestricted: true }] };
  let result;
  function insertView(draft, positions) {
    root.render(<InsertTemplateItems templates={[template]} draft={draft} positions={positions}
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
  const after = document.querySelectorAll("select")[1];
  after.value = "1";
  after.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => button("Insert selected").textContent.includes("(2)"));
  button("Insert selected").click();
  await waitFor(() => button("Undo insertion"));
  const [plan, slots] = result;
  if (plan.map(i => i.title).join() !== "Intro,Music,Sound,Talk" || plan[1].timing !== "before-service" ||
      plan[1].agendaItemId || plan[1].responsibleContactIds || plan[1].notes !== "Piano" || plan[0].agendaItemId !== "original" ||
      slots.length !== 2 || slots[0] !== roster[0] || slots[1].name !== "Band") throw Error("Invalid template merge");
  button("Undo insertion").click();
  await waitFor(() => result[0] === original && result[1] === roster);
}
check().then(() => { document.body.textContent = "PASS template insertion"; })
  .catch(error => { document.body.textContent = "FAIL " + error; });
