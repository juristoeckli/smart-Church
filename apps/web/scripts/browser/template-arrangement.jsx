import React from "react";
import { createRoot } from "react-dom/client";
import { ArrangementRepair } from "../../src/ArrangementRepair";
import { PlanArrangementPicker } from "../../src/WorshipPlanning";

const song = { id: "song", title: "Fixture", active: true, defaultArrangementId: "band", arrangements: [
  { id: "band", name: "Band", active: true, durationSeconds: 181, key: "C", bpm: 90, chartUrl: "https://example.org/chart", audioUrl: "http://example.org/unsafe" },
  { id: "old", name: "Old", active: false, chartUrl: "https://example.org/old" },
] };
const root = createRoot(document.getElementById("root"));
let saved;
const render = async item => {
  saved = item;
  root.render(<PlanArrangementPicker item={item} song={song} onChange={patch => void render({ ...item, ...patch })} />);
  await new Promise(resolve => setTimeout(resolve, 70));
};
async function check() {
  for (const item of [{ arrangementId: "missing" }, { arrangementId: "old" }, { arrangementUnavailable: true }]) {
    await render(item);
    const select = document.querySelector("select");
    if (!select.selectedOptions[0]?.disabled || document.querySelector("a") ||
        document.querySelector("small").innerText.includes("Band")) throw Error("Unexpected fallback");
  }
  const select = document.querySelector("select");
  select.value = "";
  select.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (!document.querySelector("small").innerText.includes("90 BPM") || document.querySelectorAll("a").length !== 1 ||
      document.querySelector("a").href !== song.arrangements[0].chartUrl || select.querySelector("[value=unavailable]"))
    throw Error("Incorrect default selection");
  root.render(<PlanArrangementPicker item={{ songId: "missing" }} onChange={() => {}} />);
  await new Promise(resolve => setTimeout(resolve, 70));
  if (!document.querySelector("select")?.disabled || document.querySelector("a")) throw Error("Missing catalog song");
  if (saved.durationMinutes !== 4 || saved.arrangementId != null) throw Error("Wrong default timing");
  await render({ arrangementUnavailable: true, durationMinutes: 0 });
  const medley = document.querySelector("select");
  medley.value = "";
  medley.dispatchEvent(new Event("change", { bubbles: true }));
  await new Promise(resolve => setTimeout(resolve, 70));
  if (saved.durationMinutes !== 0) throw Error("Shared song slot changed");
  await render({ songRestricted: true });
  if (document.querySelector(".template-arrangement")) throw Error("Restricted arrangement exposed");
  const plan = [
    { songId: "song", title: "First", arrangementUnavailable: true, durationMinutes: 0, notes: "Preserve", agendaItemId: "one" },
    { songId: "song", title: "Second", arrangementId: "old", durationMinutes: 7 },
    { songId: "song", title: "Repeat", arrangementId: "old", durationMinutes: 2 },
    { songId: "song", title: "Third", arrangementId: "gone" },
    { songId: "song", title: "Restricted", songRestricted: true, arrangementUnavailable: true },
    { songId: "song", title: "Default" }, { songId: "missing", title: "Unknown" },
  ];
  let applied;
  const review = async items => {
    root.render(<ArrangementRepair plan={items} songs={[song]} onApply={next => { applied = next; }} />);
    await new Promise(resolve => setTimeout(resolve, 60));
  };
  await review(plan);
  document.querySelector("summary").click();
  const panel = document.querySelector(".arrangement-repair");
  if (panel.querySelectorAll("select").length !== 4 || panel.textContent.includes("Restricted") ||
      panel.textContent.includes("Default") || !panel.textContent.includes("Unknown")) throw Error("Invalid repair scope");
  async function choose(index) {
    const field = panel.querySelectorAll("select")[index];
    field.value = "band";
    field.dispatchEvent(new Event("change", { bubbles: true }));
    await new Promise(resolve => setTimeout(resolve, 30));
  }
  await choose(0);
  await review([...plan]);
  if (!panel.querySelector("button").disabled) throw Error("Stale selection carried over");
  await choose(0);
  await choose(1);
  if (panel.querySelectorAll("button").length !== 2) throw Error("Missing repeat action");
  panel.querySelector("button").click();
  await new Promise(resolve => setTimeout(resolve, 40));
  if (applied || panel.querySelectorAll("select")[2].value !== "band" || panel.querySelectorAll("select")[3].value)
    throw Error("Repeat changed the wrong rows");
  panel.querySelector("[data-apply-repairs]").click();
  if (applied[0].arrangementId !== "band" || applied[0].arrangementUnavailable || applied[0].durationMinutes !== 0 ||
      applied[0].notes !== "Preserve" || applied[0].agendaItemId !== "one" || applied[1].arrangementId !== "band" ||
      applied[1].durationMinutes !== 7 || applied[2].durationMinutes !== 2 || applied[2].arrangementId !== "band" ||
      applied.slice(3).some((item, index) => item !== plan[index + 3]))
    throw Error("Incorrect repair");
  document.body.textContent = "PASS template arrangement";
}
check().catch(error => { document.body.textContent = String(error); });
