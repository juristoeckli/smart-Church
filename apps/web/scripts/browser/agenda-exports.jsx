import React from "react";
import { createRoot } from "react-dom/client";
import { EventAgendaGroupNotes } from "../../src/EventAgendaGroupNotes";
import { servicePlanPrintHtml } from "../../src/service-plan-print";
import { agendaPdfRows } from "../../src/print-agenda-view";

const rows = ["Intro", "Solo", "Finale"].map((title, index) => ({
  title, item: title, itemId: "item" + index, section: index === 0 ? "Opening" : undefined,
  time: "10:0" + index, duration: "1", responsibility: "Pat",
}));
const columns = [{ key: "audio", label: "Audio" }];
window.fetch = async () => Response.json({
  ownerId: "service", canManage: true, columnOptions: columns, columns, columnSelection: null,
  notes: [{ itemId: "item1", category: "Audio", categoryKey: "audio", note: "Local mic" }],
  importedNotes: [{ itemId: "item2", category: "Audio", note: "Imported mic" }],
});

// Capture the download and the popup document before Chrome opens a print dialog.
let blob, printed;
URL.createObjectURL = value => { blob = value; return "blob:test"; };
HTMLAnchorElement.prototype.click = () => {};
window.open = () => {
  const doc = document.implementation.createHTMLDocument("");
  return { document: doc, focus() {}, print() { printed = doc.body.textContent; } };
};
function Fixture() {
  const [focus, setFocus] = React.useState("import:Audio");
  return <EventAgendaGroupNotes eventId="service" departmentId="demo" title="Sunday" context="Church"
    csrfToken="" t={text => text} rows={rows} noteView={{ focus, setFocus }} />;
}
const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
async function waitFor(condition) {
  for (let i = 0; i < 100; i++) {
    if (condition()) return;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for the selected agenda");
}
async function check() {
  const song = { id: "hymn", title: "Hymn", defaultKey: "F", bpm: 119, timeSignature: "7/8",
    defaultArrangementId: "band", arrangements: [{ id: "band", active: true, name: "Band version" }] };
  const printSong = fields => servicePlanPrintHtml({ title: "Sunday", songs: [song],
    plan: [{ title: "Opening", songId: song.id, ...fields }] });
  const defaults = printSong({});
  if (!["Band version", "Key: F", "119 BPM", "7/8"].every(value => defaults.includes(value)))
    throw Error("Missing default arrangement details");
  for (const fields of [{ arrangementUnavailable: true }, { arrangementId: "missing" },
    { arrangementUnavailable: true, arrangementId: "band" }]) {
    const html = printSong(fields);
    if (!html.includes("Selected arrangement unavailable") || /Band version|Key: F|119 BPM|7\/8/.test(html))
      throw Error("Unavailable selection inherited song defaults in the printed plan");
  }
  if (/Hymn|Band version|119 BPM/.test(printSong({ songRestricted: true })))
    throw Error("Restricted song appeared in printed plan");
  createRoot(document.getElementById("root")).render(<Fixture />);
  await waitFor(() => button("Export my view"));
  const filter = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Only items with notes"));
  filter.querySelector("input").click();
  for (const [id, yes, no, item, hidden] of [
    ["import:Audio", "Imported mic", "Local mic", "Finale", "Solo"],
    ["local:audio", "Local mic", "Imported mic", "Solo", "Finale"],
  ]) {
    const select = [...document.querySelectorAll("select")].find(el => [...el.options].some(option => option.value === id));
    select.value = id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
    const table = document.querySelector("table");
    await waitFor(() => table.innerText.includes(yes) && !table.innerText.includes("Intro"));
    blob = printed = undefined;
    button("Export my view").click();
    button("Print my view").click();
    const outputs = { table: table.innerText, csv: await blob.text(), printed, pdf: JSON.stringify(agendaPdfRows(table, "Notes")) };
    for (const [format, value] of Object.entries(outputs)) {
      if (![yes, item, "Opening"].every(word => value.includes(word)) || [no, hidden, "Intro"].some(word => value.includes(word))) {
        throw new Error(id + " mismatch in " + format + " output");
      }
    }
  }
}
check().then(() => { document.body.textContent = "PASS agenda exports"; })
  .catch(error => { document.body.textContent = "FAIL " + error; });
