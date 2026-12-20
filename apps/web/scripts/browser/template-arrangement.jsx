import React from "react";
import { createRoot } from "react-dom/client";
import { TemplateArrangement } from "../../src/WorshipPlanning";

const song = { id: "song", title: "Fixture", active: true, defaultArrangementId: "band", arrangements: [
  { id: "band", name: "Band", active: true, key: "C", bpm: 90, chartUrl: "https://example.org/chart", audioUrl: "http://example.org/unsafe" },
  { id: "old", name: "Old", active: false, chartUrl: "https://example.org/old" },
] };
const root = createRoot(document.getElementById("root"));
const render = async item => {
  root.render(<TemplateArrangement item={item} song={song} onChange={patch => void render({ ...item, ...patch })} />);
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
  await render({ songRestricted: true });
  if (document.querySelector(".template-arrangement")) throw Error("Restricted arrangement exposed");
  document.body.textContent = "PASS template arrangement";
}
check().catch(error => { document.body.textContent = String(error); });
