import "./text-download.mjs";
import React from "react";
import { createRoot } from "react-dom/client";
import { CueRoleAssignments, cueTeamLines } from "../../src/ServicePlanPeople";
import { MissingRunSheetRoles } from "../../src/MissingRunSheetRoles";
import { buildOwnDutyRows, ownDutyCsv, ownDutyPrintHtml } from "../../src/OwnDutyExports";
import { EventAgendaGroupNotes, TeamRunSheetCsv } from "../../src/EventAgendaGroupNotes";
import { FillCueTimes, RunSheetTimingReview } from "../../src/RunSheetTimingReview";
import { FillSongDurations, fillMissingSongDurations, SongTimingReview, servicePlanArrangementPatch, servicePlanSongPatch } from "../../src/WorshipArrangementDuration";
import { configureRealtime } from "../../src/realtime";
import { PersonalRunSheets, LiveRunSheet } from "../../src/LiveRunSheet";
import { returningSongIndex } from "../../src/service-plan-song-details";
import { SongArrangementDetails } from "../../src/WorshipPlanning";
import { EventSongSequence } from "../../src/EventSongSequence";
import { sectionItemTotals, ServicePlanHeadingEditor } from "../../src/ServicePlanHeadingEditor";
import { CopyEventAgenda, insertAgendaItems } from "../../src/CopyEventAgenda";
import { teamPlanTables, servicePlanCsvRows, servicePlanPrintHtml, servicePlanPdfTable } from "../../src/service-plan-print";
import { agendaPdfRows } from "../../src/print-agenda-view";

const rows = ["Intro", "Solo", "Finale"].map((title, index) => ({
  people: [{ id: index === 1 ? "pat-solo" : "pat-other", name: "Pat" }],
  title, item: title, song: index === 1, mine: index === 1, roles: [index === 2 ? "Video" : "Audio"], itemId: "item" + index, section: index === 0 ? "Opening" : undefined,
  time: "10:0" + index, duration: "1", responsibility: "Pat",
}));
const columns = [{ key: "audio", label: "Audio" }];
window.fetch = async () => Response.json({
  ownerId: "service", canManage: true, columnOptions: columns, columns, columnSelection: null,
  notes: [{ itemId: "item1", category: "Audio", categoryKey: "audio", note: "Local mic" }],
  importedNotes: [{ itemId: "item2", category: "Audio", note: "Imported mic" }],
});

// Capture the download and the popup document before Chrome opens a print dialog.
let blob, printed, printedTime;
URL.createObjectURL = value => { blob = value; return "blob:test"; };
HTMLAnchorElement.prototype.click = () => {};
window.open = () => {
  const doc = document.implementation.createHTMLDocument("");
  return { document: doc, focus() {}, print() { printed = doc.body.textContent; printedTime = doc.querySelector("tbody td:nth-child(2)"); } };
};
function Fixture() {
  const [focus, setFocus] = React.useState("import:Audio");
  const navigator = React.useRef(null);
  return <><EventSongSequence songs={[{ id: "repeat", title: "Reprise", arrangements: [] }]}
    plan={rows.map((row, index) => ({ title: "Reprise", songId: "repeat", songRestricted: index === 1 }))}
    departmentId="demo" title="Sunday" context="Church" timeAt={() => "10:00"} openSong={() => {}}
    onShowCue={(index, trigger) => navigator.current.show(index, trigger)} />
    <EventAgendaGroupNotes navigatorRef={navigator} eventId="service" departmentId="demo" title="Sunday" context="Church"
    csrfToken="" t={text => text} rows={rows} noteView={{ focus, setFocus }} /></>;
}
const button = text => [...document.querySelectorAll("button")].find(el => el.textContent.includes(text));
async function waitFor(condition) {
  for (let i = 0; i < 100; i++) {
    const result = condition();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  throw new Error("Timed out waiting for the selected agenda: " + condition);
}
async function check() {
  const song = { id: "hymn", title: "Hymn", defaultKey: "F", bpm: 119, timeSignature: "7/8",
    defaultArrangementId: "band", arrangements: [{ id: "band", active: true, name: "Band version" }] };
  const printSong = fields => servicePlanPrintHtml({ title: "Sunday", songs: [song],
    plan: [{ title: "Opening", songId: song.id, ...fields }] });
  const sheetRows = servicePlanCsvRows([{ title:"Sunday", eventDate:"2026-11-29", songs:[song], plan:[
    { title:"Music", isSectionHeading:true },
    { title:"Opening", songId:song.id, notes:"Line one\nLine two" },
    { title:"Private cue", songId:song.id, notes:"Private note", songRestricted:true },
    { title:"Closing", songId:song.id, arrangementUnavailable:true },
  ] }]);
  if (sheetRows.length !== 5 || sheetRows.some(row => row.length !== sheetRows[0].length) ||
      sheetRows[2].slice(14,19).join("|") !== "Hymn|Band version|F|119|7/8" ||
      !sheetRows[2][5].includes("Music") || sheetRows[2][10] !== "Line one\nLine two" ||
      /Private|Hymn|Band version|119/.test(sheetRows[3].join("|")) ||
      sheetRows[4].slice(16,19).some(Boolean)) throw Error("Run sheet CSV lost metadata or exposed restricted music");
  const paired = { title:"Sunday", eventDate:"2026-11-29", songs:[],
    plan:[{title:"Welcome", position:"Audio", responsiblePositions:["Video","Band","Pastor"]}],
    assigneesForRole: role => ({ Audio:[], Video:["Taylor"], Band:["Jo","Kim"], Pastor:["Name hidden in ChurchTools"] })[role],
    responsiblesForItem: () => ["Sam"] };
  const pairedText = "Audio —\nVideo · Taylor\nBand · Jo, Kim\nPastor · Name hidden in ChurchTools\nResponsible · Sam";
  if (servicePlanCsvRows([paired])[1][21] !== pairedText || servicePlanPdfTable(paired).rows[0].cells[4] !== pairedText ||
      !servicePlanPrintHtml(paired).includes(pairedText)) throw Error("Run sheets must pair each team with its own staff");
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
  const timedSong = { ...song, active: true, arrangements: [{ ...song.arrangements[0], durationSeconds: 165 }] };
  const medley = (extra = {}) => servicePlanPrintHtml({ title: "Medley", songs: [timedSong], plan: [
    { title: "First", durationMinutes: 5, songId: song.id },
    { title: "Reprise", durationMinutes: 0, songId: song.id, ...extra }
  ] });
  const pdfCue = notes => servicePlanPdfTable({ title: "Sunday", songs: [timedSong], plan: [
    { title: "Reprise", durationMinutes: 2, songId: song.id, notes }
  ] });
  const pdfTable = pdfCue("Follow the leader");
  if (!pdfTable.keepRows || !pdfTable.rows[0].cells[5].includes("Slot overrun: 0 min 45 sec") ||
      !pdfCue("Line\n".repeat(60)).keepRows || pdfCue("Long text ".repeat(100)).rows.length < 2 ||
      pdfCue("Line\n".repeat(60)).rows.slice(1).some(row => row.cells[5] || !row.cells[3].main.includes("continued")))
    throw Error("Run-sheet PDF pagination");
  const names = Array.from({length: 60}, (_, i) => "Member" + (i + 1));
  const credits = Array.from({length: 45}, (_, i) => "Credit" + (i + 1));
  const longCue = servicePlanPdfTable({ title: "Concert", songs: [{ ...timedSong, authors: credits.join(", ") }],
    plan: [{ title: "Finale", position: "Band", durationMinutes: 2, songId: song.id }],
    assigneesForRole: () => names });
  const column = i => longCue.rows.map(row => row.cells[i]).join(" ");
  if (!longCue.keepRows || longCue.rows.length < 2 ||
      longCue.rows.slice(1).some(row => row.cells[3].main !== "Finale (continued)" || row.cells[2] !== "") ||
      !longCue.rows[0].cells[5].includes("Slot overrun") ||
      column(4).match(/Member\d+/g)?.join() !== names.join() ||
      column(5).match(/Credit\d+/g)?.join() !== credits.join())
    throw Error("Run-sheet PDF dropped or duplicated staff or credits");
  const medleyHtml = medley();
  if (medleyHtml.split("Playing time: 2 min 45 sec").length !== 3 || medleyHtml.split("Slot overrun: 0 min 30 sec").length !== 2 ||
      medleyHtml.indexOf("Slot overrun") < medleyHtml.indexOf("Reprise")) throw Error("Incorrect printed medley timing");
  for (const hidden of [{ songRestricted: true }, { arrangementUnavailable: true }, { arrangementId: "gone" }]) {
    const output = medley(hidden);
    if (output.includes("Slot overrun") || output.split("Playing time:").length !== 2) throw Error("Hidden timing in print");
  }
  timedSong.arrangements.push({...timedSong.arrangements[0], id:"alternate", key:"F#", bpm:120, timeSignature:"4/4"});
  const cue = { title: "Reprise", durationMinutes: 0, songId: song.id };
  if ("durationMinutes" in servicePlanArrangementPatch(cue, timedSong, "band") ||
      "durationMinutes" in servicePlanSongPatch(cue, timedSong) ||
      servicePlanArrangementPatch({ title: "New" }, timedSong, "band").durationMinutes !== 3)
    throw Error("Arrangement edits must preserve shared time slots");
  const root = createRoot(document.getElementById("root"));
  const visits = [];
  root.render(<CueRoleAssignments item={{title:"Welcome",position:"Audio",responsiblePositions:["Pastor","Video"],responsibleContactIds:["d"]}}
    positions={[{name:"Pastor",sourcePastorName:"Pat"}, {name:"Audio",responseStatus:"declined",guestAssigneeName:"Former"},
      {name:"Video",contactId:"v"}]} contacts={[{id:"v",firstName:"Taylor"},{id:"d",firstName:"Sam"}]}
    openPerson={id => visits.push(id)} linkRoles={([role]) => <button onClick={() => visits.push(role)}>{role}</button>} />);
  await waitFor(() => document.querySelector(".cue-direct-assignment"));
  const roleLines = [...document.querySelectorAll(".cue-role-assignment")];
  if (roleLines.map(line => line.textContent.trim()).join("|") !== "Audio —|Pastor · Pat|Video · Taylor")
    throw Error("Incorrect cue role links " + roleLines.map(line => line.textContent));
  roleLines[1].querySelector("button").click();
  roleLines[2].querySelectorAll("button")[1].click();
  document.querySelector(".cue-direct-assignment button").click();
  if (visits.join() !== "Pastor,v,d") throw Error("Incorrect cue navigation");
  root.render(<CueRoleAssignments selectedRole="video"
    item={{title:"Welcome",position:"Audio",responsiblePositions:["Video"],responsibleContactIds:["d"]}}
    positions={[{name:"Audio",sourceAssigneeName:"Private"}, {name:"Video",contactId:"v"}]}
    contacts={[{id:"v",firstName:"Taylor"},{id:"d",firstName:"Direct"}]} />);
  await waitFor(() => !document.querySelector(".cue-direct-assignment"));
  if (document.querySelector("#root").textContent.trim() !== "Video · Taylor") throw Error("Role filter leaked unrelated names");
  const lead = {title:"Cue", position:"Lead"};
  const teams = [
    {name:"Lead",category:"Band",sourceAssigneeName:"Pat"},
    {name:" LEAD",category:" band ",guestAssigneeName:"Kim"},
    {name:"Lead",category:"Video",sourceAssigneeName:"Former",responseStatus:"declined"},
    {name:"Lead",category:"Audio",sourceAssigneeName:"Name hidden in ChurchTools",contactId:"secret"}
  ];
  const privateDirectory = [{id:"secret",firstName:"Secret"}];
  const lines = cueTeamLines(lead, teams, privateDirectory);
  if (lines.join("|") !== "Lead (Band) · Pat, Kim|Lead (Video) —|Lead (Audio) · Name hidden in ChurchTools")
    throw Error("Ambiguous team attribution " + lines.join("|"));
  root.render(<CueRoleAssignments item={lead} positions={teams} contacts={privateDirectory} />);
  await waitFor(() => document.querySelector(".cue-role-assignment bdi"));
  if (document.querySelector(".cue-role-assignment").textContent !== "LeadBand · Pat, KimVideo —Audio · Name hidden in ChurchTools")
    throw Error("Incorrect role attribution in cue");
  const savedNotesFetch = window.fetch;
  let wrongOwner = true;
  window.fetch = async (url, options) => {
    if (options.headers["x-department-id"] !== "site" || options.cache !== "no-store") throw Error("Wrong export scope");
    const first = url === "/api/events/a/agenda-group-notes";
    return Response.json({ ownerId: first ? "a" : wrongOwner ? "different" : "shared",
      columns: [{ key: "audio", label: "Audio" }],
      notes: [{ itemId: "cue", category: "Audio", note: first ? "=Test" : "Unmute" },
        { itemId: "cue", category: "Hidden", note: "Private" }, { itemId: "hidden", category: "Audio", note: "Private" }],
      importedNotes: first ? [{ itemId: "cue", category: "Audio", note: "Monitor" },
        { itemId: "hidden", category: "Private", note: "Private" }] : [] });
  };
  root.render(<TeamRunSheetCsv departmentId="site" scope="test" sheets={() => ["a","b"].map(id => ({
    id, owner: id === "a" ? id : "shared", eventDate:"2026-11-29", title:id, songs:[song],
    plan:[{ title:"Song", agendaItemId:"cue", songId:song.id }, { title:"Private", agendaItemId:"hidden", songRestricted:true }]
  }))} />);
  await waitFor(() => document.querySelector(".team-run-sheet-csv"));
  document.querySelector(".team-run-sheet-csv").click();
  await waitFor(() => document.querySelector('[role="alert"]'));
  if (blob) throw Error("Exported partial or changed agenda");
  wrongOwner = false;
  async function selectTeams() {
    document.querySelector(".team-run-sheet-csv").click();
    await waitFor(() => document.querySelector(".team-run-sheet-columns"));
    const panel = document.querySelector(".team-run-sheet-columns");
    if (blob || !panel.querySelector("button").disabled || !panel.textContent.includes("Team · Audio (2)")
        || !panel.textContent.includes("ChurchTools · Audio (1)") || panel.querySelectorAll("input").length !== 2)
      throw Error("Incorrect team choices");
    return panel;
  }
  const allTeams = await selectTeams();
  for (const box of allTeams.querySelectorAll("input")) box.click();
  await waitFor(() => !allTeams.querySelector("button").disabled);
  allTeams.querySelector("button").click();
  await waitFor(() => blob);
  const teamRows = (await blob.text()).split("\r\n");
  if (!teamRows[0].endsWith('"Team · Audio","ChurchTools · Audio"') || !teamRows[1].endsWith("\"'=Test\",\"Monitor\"")
      || !teamRows[3].endsWith('"Unmute",""') || /Private|Hidden/.test(teamRows.join())) throw Error("Team export scope");
  blob = undefined;
  await waitFor(() => document.querySelector(".team-run-sheet-csv"));
  const oneTeam = await selectTeams();
  oneTeam.querySelector("input").click();
  await waitFor(() => !oneTeam.querySelector("button").disabled);
  oneTeam.querySelector("button").click();
  await waitFor(() => blob);
  const selectedCsv = await blob.text();
  if (/Monitor|ChurchTools · Audio/.test(selectedCsv) || !selectedCsv.includes("Unmute"))
    throw Error("Unselected team notes in CSV");
  blob = undefined;
  await waitFor(() => document.querySelector(".team-run-sheet-csv"));
  const longInstruction = "Keep the monitor muted. ".repeat(60) + "End of instruction";
  const teamPages = teamPlanTables([{title:"Sunday", songs:[song], plan:[
    {title:"Opening", songId:song.id, agendaItemId:"cue", notes:"General"},
    {title:"Secret", songRestricted:true, agendaItemId:"secret"},
  ]}], [new Map(["Audio","Band","Video"].map(label => [label, {label, notes:new Map([
    ["cue", [label === "Audio" ? longInstruction : label + " instruction"]], ["secret", ["Secret"]]
  ])}]))]);
  if (teamPages.length !== 2 || teamPages[0].headings.slice(6).join() !== "Audio,Band"
      || teamPages[1].headings.slice(6).join() !== "Video" || teamPages[1].rows[0].cells[6] !== "Video instruction"
      || teamPages[0].rows.length < 4 || !teamPages[0].rows.some(row => row.cells[6].includes("End of instruction"))
      || teamPages.some(page => !page.repeatService || !page.keepRows || page.widths.length !== page.headings.length || !page.rows[0].cells[5].includes("119 BPM")
        || page.rows.some(row => row.cells.length !== page.headings.length))
      || JSON.stringify(teamPages).includes("Secret")) throw Error("Team PDF columns, continuation or restricted cue");
  const printable = await selectTeams();
  printable.querySelectorAll("input")[1].click();
  await waitFor(() => !printable.querySelector(".team-run-sheet-pdf").disabled);
  printable.querySelector(".team-run-sheet-pdf").click();
  await waitFor(() => blob);
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw Error("Expected team PDF");
  blob = undefined;
  await waitFor(() => document.querySelector(".team-run-sheet-csv"));
  const revoked = await selectTeams();
  revoked.querySelector("input").click();
  await waitFor(() => !revoked.querySelector("button").disabled);
  window.fetch = async () => Response.json({}, { status: 403 });
  revoked.querySelector("button").click();
  await waitFor(() => document.querySelector('[role="alert"]'));
  if (blob) throw Error("Downloaded after note access changed");
  window.fetch = savedNotesFetch;
  root.render(<EventSongSequence plan={[{ ...cue, title: "Opening", position: "Audio", durationMinutes: 5 },
    { ...cue, arrangementId:"alternate", responsiblePositions: ["Band", "band", "Video"] }, { ...cue, position: "Private", songRestricted: true }]}
    positions={[{ name: "  BAND ", canRespond: true, responseStatus: "pending", sourceAssigneeName:"Taylor" },
      { name: "Audio", canRespond: true, sourceResponseStatus: "declined" },
      { name: "Audio", canRespond: false, responseStatus: "accepted" }]}
    songs={[timedSong]} title="Sunday" context="Church" departmentId="demo"
    timeAt={() => "10:00"} openSong={() => {}} />);
  await waitFor(() => document.querySelector("summary"));
  document.querySelector("summary").click();
  await waitFor(() => button("Export songs"));
  button("Export songs").click();
  const medleyCsv = await blob.text();
  if (!medleyCsv.includes("Band · Taylor") || !medleyCsv.includes("Video —") ||
      ![...document.querySelectorAll(".cue-role-assignment")].some(row => row.textContent === "Band · Taylor"))
    throw Error("Song sequence mixed role assignments");
  const songTiming = () => document.querySelector("#event-detail-songs .rehearsal-timing")?.textContent;
  if (songTiming() !== "Song cues (2) · Known playing time 5:30") throw Error("Wrong medley total " + songTiming());
  if (!document.body.innerText.includes("Over scheduled time by 0:30") ||
      (medleyCsv.match(/0:30/g) ?? []).length !== 1 || (medleyCsv.match(/2:45/g) ?? []).length !== 2)
    throw Error("Medley must show one combined overrun in the song list and CSV");
  function chooseField(field, value) {
    const select = document.querySelector('[data-song-field="' + field + '"]');
    select.value = value;
    select.dispatchEvent(new Event("change", {bubbles:true}));
  }
  chooseField("key","F");
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  button("Export songs").click();
  if ((await blob.text()).includes("Reprise") || document.querySelector("ol li").value !== 1) throw Error("Inexact song key");
  chooseField("bpm","120");
  await waitFor(() => document.body.innerText.includes("No matching songs"));
  chooseField("key","");
  await waitFor(() => document.querySelector("ol li")?.value === 2);
  chooseField("meter","4/4");
  button("Print song list").click();
  if (songTiming() !== "Song cues (1) · Known playing time 2:45" || !printed.includes("Known playing time 2:45"))
    throw Error("Wrong filtered playing time " + printed);
  if (!printed.includes("120 BPM") || !printed.includes("4/4") || printed.includes("Opening")) throw Error("Wrong rehearsal subset");
  chooseField("bpm","");
  chooseField("meter","7/8");
  await waitFor(() => document.querySelector("ol li")?.value === 1 && document.querySelectorAll("ol li").length === 1);
  chooseField("meter","");
  await waitFor(() => document.querySelectorAll("ol li").length === 2);
  chooseField("bpm","range");
  await waitFor(() => document.querySelector('[data-song-field="bpm-min"]'));
  chooseField("bpm-min","120");
  await waitFor(() => document.querySelectorAll("ol li").length === 1 && document.querySelector("ol li").value === 2);
  if (!document.querySelector('[data-song-field="bpm-max"] option[value="119"]').disabled) throw Error("Inverted tempo range allowed");
  button("Print song list").click();
  if (!printed.includes("≥ 120 BPM") || printed.includes("Opening")) throw Error("Missing printed tempo scope");
  chooseField("bpm-max","120");
  button("Export songs").click();
  if ((await blob.text()).includes("Opening")) throw Error("Wrong tempo range export");
  chooseField("bpm","");
  await waitFor(() => document.querySelectorAll("ol li").length === 2);
  const search = document.querySelector("#event-detail-songs input[type=search]");
  function filterSongs(value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, value);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  }
  const role = document.querySelector("#event-detail-songs select");
  function chooseRole(value) {
    role.value = value;
    role.dispatchEvent(new Event("change", { bubbles: true }));
  }
  if (role.options.length !== 5 || role.textContent.includes("Private")) throw Error("Invalid song roles");
  chooseRole("mine");
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  if (document.querySelector("ol li").value !== 2) throw Error("Declined song duty matched");
  chooseRole("role:audio");
  await waitFor(() => document.querySelector("ol li")?.value === 1);
  filterSongs("REPRISE band");
  await waitFor(() => document.body.innerText.includes("No matching songs"));
  chooseRole("role:video");
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  button("Export songs").click();
  const filtered = await blob.text();
  if (document.querySelector("ol li").value !== 2 || filtered.includes("Opening") || !filtered.includes("Reprise"))
    throw Error("Filtered export lost the song position or included a hidden item");
  button("Print song list").click();
  if (!printed.includes("1 / 2") || !printed.includes("Reprise") || printed.includes("Opening"))
    throw Error("Incorrect printed subset");
  if (printedTime.textContent !== "10:00" || printedTime.style.whiteSpace !== "nowrap")
    throw Error("Song time must print without wrapping");
  blob = undefined;
  button("Download song list").click();
  await waitFor(() => blob?.type === "application/pdf");
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw Error("Invalid song PDF");
  filterSongs("missing song");
  await waitFor(() => document.body.innerText.includes("No matching songs"));
  if (button("Export songs")) throw Error("Empty song export");
  filterSongs("");
  chooseRole("");
  await waitFor(() => document.querySelectorAll("ol li").length === 2);
  button("Any warning (1)").click();
  await waitFor(()=>document.querySelectorAll("ol li").length===1);
  button("Export songs").click();
  const flaggedCsv = await blob.text();
  if (!flaggedCsv.includes("Reprise") || /Opening|Private/.test(flaggedCsv)) throw Error("Overrun missing from combined song review");
  button("No warnings (1)").click();
  await waitFor(()=>document.querySelector("ol").textContent.includes("Opening"));
  button("Print song list").click();
  if (!printed.includes("No warnings") || !printed.includes("Opening") || printed.includes("Reprise")) throw Error("Incorrect clear song print");
  button("Over scheduled time (1)").click();
  await waitFor(()=>document.querySelectorAll("ol li").length===1);
  const reprise = {...cue,agendaItemId:"reprise"};
  if (returningSongIndex([cue,{...reprise}],reprise)!==1 || returningSongIndex([{...reprise},cue],reprise)!==0 ||
      returningSongIndex([cue],reprise)!==-1 || returningSongIndex([{...reprise,songRestricted:true}],reprise)!==-1 ||
      returningSongIndex([{...cue},{...cue}],cue)!==-1 || returningSongIndex([{...cue},cue],cue)!==1)
    throw Error("Song catalog return lost the exact cue");
  let catalogTarget;
  root.render(<EventSongSequence key="review" title="Sunday" context="Church" departmentId="demo"
    timeAt={()=>"10:00"} openSong={(id,version,item)=>{catalogTarget={id,version,item};}} songs={[timedSong,{id:"new",title:"New song",active:true,arrangements:[]}]}
    plan={[{...cue,durationMinutes:5},{...cue,arrangementUnavailable:true},{title:"New",songId:"new"},{title:"Hidden",songId:"new",songRestricted:true}]} />);
  await waitFor(()=>!button("Export songs") && document.querySelector("summary"));
  document.querySelector("summary").click();
  await waitFor(()=>button("Missing key (1)"));
  if (songTiming() !== "Song cues (3) · Known playing time 2:45 · Duration unknown (2)")
    throw Error("Incorrect partial playing time " + songTiming());
  if (!button("Missing tempo (1)") || !button("Missing time signature (1)") || !button("Unavailable arrangement (1)"))
    throw Error("Wrong arrangement and default field counts");
  button("No scheduled minutes (1)").click();
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  if (!document.querySelector("ol").textContent.includes("New song")) throw Error("Shared slot reported as untimed");
  button("Missing arrangement duration (1)").click();
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  if (!document.querySelector("ol").textContent.includes("New song")) throw Error("Wrong missing duration cue");
  button("Any warning (2)").click();
  await waitFor(()=>document.querySelectorAll("ol li").length===2);
  button("Export songs").click();
  if (songTiming() !== "Song cues (2) · Duration unknown (2)") throw Error("Unknown duration misreported");
  const reviewCsv = await blob.text();
  if (reviewCsv.includes("Hidden") || !reviewCsv.includes("Selected arrangement unavailable") ||
      reviewCsv.split("New song").length !== 2) throw Error("Duplicate warnings or restricted cue in combined review");
  button("Missing key (1)").click();
  await waitFor(()=>document.querySelectorAll("ol li").length===1);
  button("Export songs").click();
  const filteredSongs = await blob.text();
  if (!filteredSongs.includes("New song") || /Hymn|Hidden/.test(filteredSongs)) throw Error("Wrong filtered song export");
  button("Print song list").click();
  for (const warning of ["Missing key","Missing tempo","Missing time signature","Missing arrangement duration","No scheduled minutes"]) {
    if (![printed,filteredSongs,document.querySelector("ol").textContent].every(text=>text.includes(warning)))
      throw Error("Missing song warning " + warning);
  }
  button("Unavailable arrangement (1)").click();
  await waitFor(()=>document.querySelector("ol").textContent.includes("Selected arrangement unavailable"));
  button("Selected arrangement unavailable").click();
  if (catalogTarget?.id !== song.id || catalogTarget.version !== null || !catalogTarget.item.arrangementUnavailable) throw Error("Missing arrangement opened the default");
  button("Unavailable arrangement (1)").click();
  await waitFor(()=>document.querySelectorAll("ol li").length===3);
  let unresolvedIndex;
  root.render(<EventSongSequence key="missing" reviewMissing title="Sunday" context="Church" departmentId="demo"
    timeAt={() => "10:05"} onShowCue={index => { unresolvedIndex = index; }} songs={[]}
    plan={[{ title:"Private",songId:"secret",songRestricted:true }, {title:"Heading",isSectionHeading:true,songId:"skip"},
      {title:"Unknown",songId:"unavailable"}]} />);
  await waitFor(()=>document.querySelector("summary")?.textContent.includes("Songs unavailable in this catalog (1)"));
  document.querySelector("summary").click();
  await waitFor(()=>button("Show in run sheet"));
  button("Show in run sheet").click();
  if (unresolvedIndex !== 2 || button("Export songs") || /Private|Heading|Unknown|No matching songs/.test(document.body.textContent))
    throw Error("Unresolved cue leaked metadata or lost position");
  const alternate = {...timedSong.arrangements[0],chartUrl:"https://example.test/alternate"};
  root.render(<SongArrangementDetails song={timedSong} initialArrangementId={catalogTarget.version}
    planned={new Set(["band"])} arrangements={[alternate]} showAll={false} />);
  await waitFor(()=>document.querySelector("details select"));
  const versionPicker = document.querySelector("details select");
  if (versionPicker.value || document.querySelector('a[href*="alternate"]') || document.body.innerText.includes("119 BPM"))
    throw Error("An unavailable cue must require an explicit arrangement choice");
  versionPicker.value="band";
  versionPicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelector('a[href*="alternate"]'));
  const openedPeople = [];
  const direct = viewerContactId => <EventSongSequence key={viewerContactId} viewerContactId={viewerContactId}
    plan={[{ ...cue, title: "Other", responsibleContactIds: ["other"] },
      { ...cue, position: "Audio", responsibleContactIds: ["other", "self", "archived"] },
      { ...cue, songRestricted: true, responsibleContactIds: ["self"] }]}
    songs={[timedSong]} title="Sunday" context="Church" departmentId="demo"
    contacts={["other", "self", "hidden", "declined", "archived"].map(id => ({ id, firstName: "Same", lastName: "Name", archivedAt: id === "archived" ? "2026-01-01" : undefined }))}
    positions={[{ name: "Audio", contactId: "hidden", sourceAssigneeName: "Name hidden in ChurchTools" },
      { name: "Audio", contactId: "declined", responseStatus: "declined" }, { name: "Audio", contactId: "self" }]}
    openPerson={viewerContactId ? id => openedPeople.push(id) : undefined} timeAt={() => "10:00"} openSong={() => {}} />;
  root.render(direct("self"));
  await waitFor(() => !document.querySelector("details").open);
  document.querySelector("summary").click();
  await waitFor(() => document.querySelector("#event-detail-songs select"));
  const personal = document.querySelector("#event-detail-songs select");
  personal.value = "mine";
  personal.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  if (document.querySelector("ol li").value !== 2) throw Error("Direct responsibility matched a name instead of ID");
  const profileButtons = [...document.querySelectorAll("ol li div button")];
  profileButtons.forEach(button => button.click());
  if (openedPeople.join() !== "self,other" || !document.querySelector("ol li").textContent.includes("Name hidden in ChurchTools"))
    throw Error("Incorrect song profile links " + openedPeople);
  personal.value = "";
  personal.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelectorAll("ol li").length === 2);
  const personPicker = document.querySelectorAll("#event-detail-songs select")[1];
  if (personPicker.options.length !== 3 || personPicker.querySelector('[value="other"]').textContent !== "Same Name · #1, #2" ||
    personPicker.querySelector('[value="self"]').textContent !== "Same Name · #2") throw Error("Incorrect person choices");
  personPicker.value = "self";
  personPicker.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => document.querySelectorAll("ol li").length === 1);
  if (document.querySelector("ol li").value !== 2) throw Error("Mixed same-name song duties");
  root.render(direct(undefined));
  await waitFor(() => !document.querySelector("details").open);
  document.querySelector("summary").click();
  await waitFor(() => document.querySelectorAll("ol li").length === 2);
  if (document.querySelector("ol li div button") || document.querySelectorAll("#event-detail-songs select").length > 1) throw Error("Unexpected profile link without navigation access");
  if (document.querySelector('#event-detail-songs option[value="mine"]')) throw Error("Unlinked viewer has personal duties");
  const personalEvent = { title: "Sunday", eventDate: "2099-01-01", startTime: "00:05",
    positions: [{ name: "Audio", canRespond: true, contactId: "self" },
      { name: "Band", canRespond: true, contactId: "self", responseStatus: "declined" }],
    timePlan: [
      { timing: "before-service", title: "Line <check>", durationMinutes: 10, responsiblePositions: ["Audio", "audio"] },
      { timing: "service", title: "Hidden track", position: "Audio", songRestricted: true, durationMinutes: 3 },
      { timing: "service", title: "Talk", position: "Audio", durationMinutes: 5, notes: "Private text" },
      { timing: "service", title: "Practice", position: "Band", durationMinutes: 4 },
    ] };
  const exportedDuties = buildOwnDutyRows([personalEvent], () => true, false, event => event.startTime);
  if (exportedDuties.length !== 2 || exportedDuties[0].cues.length !== 2 || exportedDuties[1].cues.length ||
      ownDutyCsv(exportedDuties).includes("Line <check>")) throw Error("Incorrect duty cue selection");
  for (const output of [ownDutyCsv(exportedDuties, true), ownDutyPrintHtml(exportedDuties, "Demo", false, true)]) {
    if (!output.includes("#1 · -1d 23:55 · Line") || !output.includes("#3 · 00:08 · Talk") ||
        /Practice|Hidden track|Private text/.test(output)) throw Error("Incorrect duty export " + output.slice(-360));
  }
  if (!ownDutyPrintHtml(exportedDuties, "Demo", false, true).includes("Line &lt;check&gt;")) throw Error("Unsafe cue title");
  const previousFetch = window.fetch;
  const nativeSocket = window.WebSocket;
  let socket, reads = 0, denied = false;
  const TestSocket = class { constructor() { socket = this; } close() {} };
  window.WebSocket = TestSocket;
  configureRealtime("demo", true);
  const notifyNotes = path => socket.onmessage({ data: JSON.stringify({
    topic: "core:data:changed", departmentId: "demo", payload: { path, method: "PUT" }
  }) });
  async function liveNotes(url) {
    reads++;
    if (denied) return new Response(null, { status: 403 });
    return Response.json({ ...await (await previousFetch(url)).json(), ownerId: "shared" });
  }
  window.fetch = async url => url.includes("agenda-group-notes") ? liveNotes(url) : Response.json({ active: { mode: "running", title: "Opening block", index: 0, remainingMs: null } });
  const liveCatalog = [{...timedSong, arrangements: timedSong.arrangements.map(version => version.id === "alternate"
    ? {...version, chartUrl:"https://example.test/chart", audioUrl:"http://example.test/unsafe", durationSeconds:undefined}
    : {...version, audioUrl:"https://example.test/audio"})}];
  let setListTarget;
  root.render(<LiveRunSheet expanded openSong={(id,version,item)=>setListTarget=[id,version,item.title]} event={{ id: "test", title: "Sunday", eventDate: "2099-01-01", startTime: "10:00",
    viewerAgendaContactId: "self", positions: [{ name: "Band", canRespond: true, sourceAssigneeName:"Jo" }, { name: "Audio", canRespond: true, responseStatus: "declined" }],
    timePlan: [
      { title: "Opening block", agendaItemId: "start", startTime: "10:00", durationMinutes: 5 },
      { ...cue, position: "Band" },
      { title: "Talk", agendaItemId: "item1", notes: "Bring water", startTime: "10:05", durationMinutes: 10, responsibleContactIds: ["self"] },
      { title: "Hidden", agendaItemId: "private", songRestricted: true, position: "Band" },
      { title: "Declined", position: "Audio" },
      { title: "Private song", startTime:"10:15", durationMinutes:2, songId:song.id, songRestricted:true },
      { title: "Closing music", responsiblePositions:["Audio","Camera"], startTime:"10:17", durationMinutes:5, songId:song.id, arrangementId:"alternate" },
      { ...cue, title:"Final reprise" },
    ] }} noteView={{ focus: "" }} songs={liveCatalog} contacts={[]} timeZone="UTC" departmentId="demo" csrfToken="" canManage={false} />);
  await waitFor(() => document.querySelector(".personal-run-sheet"));
  await waitFor(() => document.querySelector('section[aria-label="Next for me"]'));
  await waitFor(() => document.querySelector(".live-note-gaps summary"));
  if (!document.body.textContent.includes("Band · Jo")) throw Error("Missing live cue assignee");
  const teamCues = document.querySelector(".live-team-cues");
  teamCues.open = true;
  const includeTeam = await waitFor(()=>teamCues.querySelector('input[type="checkbox"]'));
  const cueCsv = [...teamCues.querySelectorAll("button")].find(el=>el.textContent==="CSV");
  cueCsv.click();
  const plainCues = await blob.text();
  if (!plainCues.includes("Talk") || /Local mic|Imported mic|Hidden|Opening block/.test(plainCues)) throw Error("Wrong team cue CSV " + plainCues);
  includeTeam.click();
  await waitFor(()=>includeTeam.checked);
  cueCsv.click();
  const notedCues = await blob.text();
  if (!notedCues.includes("Local mic") || /Hidden|Opening block/.test(notedCues)) throw Error("Wrong notes in cue CSV " + notedCues);
  const teamAction = label => [...teamCues.querySelectorAll("button")].find(el=>el.textContent===label);
  teamAction("Print team cues").click();
  if (!printed.includes("10:05") || !printed.includes("Local mic") || /Imported mic|Hidden|Opening block/.test(printed))
    throw Error("Wrong team printout " + printed);
  blob = undefined;
  teamAction("PDF").click();
  await waitFor(()=>blob?.type==="application/pdf");
  if ((await blob.slice(0,5).text()) !== "%PDF-") throw Error("Invalid team cue PDF");
  teamCues.open = false;
  await waitFor(()=>!teamCues.querySelector("button"));
  const initialReads = reads;
  notifyNotes("/api/events/other/agenda-group-notes/item1");
  await new Promise(resolve => setTimeout(resolve, 20));
  if (reads !== initialReads) throw Error("Unrelated agenda refreshed live notes");
  denied = true;
  notifyNotes("/api/events/shared/agenda-group-notes/item1");
  await waitFor(() => reads > initialReads && !document.querySelector(".live-note-gaps summary"));
  if (document.body.textContent.includes("Local mic")) throw Error("Revoked notes still visible");
  denied = false;
  notifyNotes("/api/events/test/agenda-group-notes/columns");
  await waitFor(() => document.querySelector(".live-note-gaps summary"));
  configureRealtime("demo", false);
  window.WebSocket = nativeSocket;
  document.querySelector(".live-note-gaps summary").click();
  await waitFor(() => document.querySelector(".live-note-gaps li"));
  const gapsText = document.querySelector(".live-note-gaps").textContent;
  if (!gapsText.includes("(1)") || !gapsText.includes("Opening block") || !gapsText.includes("10:00") ||
      /Hidden|Talk|Local mic/.test(gapsText)) throw Error("Wrong live note gaps " + gapsText);
  const checklist = document.querySelector(".live-note-checklist");
  checklist.open = true;
  [...checklist.querySelectorAll("button")].find(el=>el.textContent==="CSV").click();
  const missingCsv = await blob.text();
  if (!missingCsv.includes("Opening block") || !missingCsv.includes("Talk") || missingCsv.indexOf("Opening block") > missingCsv.indexOf("Talk")
      || !missingCsv.includes("Audio · ChurchTools") || /Hidden|Local mic|Imported mic|Bring water/.test(missingCsv))
    throw Error("Wrong team checklist " + missingCsv);
  const partialNotes = document.querySelector(".live-partial-notes");
  const talkGap = [...partialNotes.querySelectorAll("li")].find(row => row.textContent.includes("Talk"));
  if (talkGap?.querySelector("bdi")?.textContent !== "Audio · ChurchTools" || !talkGap.textContent.includes("10:05") ||
      /Opening block|Hidden|Local mic|Imported mic|Bring water/.test(partialNotes.textContent))
    throw Error("Wrong partial team notes " + partialNotes.textContent);
  const nextMusic = document.querySelector('section[aria-label="Next song block"]')?.textContent ?? "";
  if (!["Closing music","Final reprise","F#","120","4/4","10:17"].every(text=>nextMusic.includes(text)) ||
      /Private song|Bring water/.test(nextMusic)) throw Error("Wrong next song block " + nextMusic);
  const liveCue = document.querySelector('section[aria-label="Next for me"]').textContent;
  window.fetch = previousFetch;
  if (!liveCue.includes("Talk") || liveCue.includes("Reprise")) throw Error("Wrong live personal cue");
  const duties = document.querySelector(".personal-run-sheet");
  const items = duties.querySelectorAll("ol > li");
  if (items.length !== 2 || !items[0].textContent.includes("10:00") || !items[0].textContent.includes("Reprise") ||
      !items[1].textContent.includes("Talk") || !duties.querySelector("summary").textContent.includes("10:00"))
    throw Error("Incorrect live duties: " + duties.textContent);
  duties.open = true;
  await waitFor(() => duties.querySelector("input[type=checkbox]"));
  const exportButton = name => [...duties.querySelectorAll("button")].find(el => el.textContent === name);
  exportButton("CSV").click();
  const privateCopy = await blob.text();
  if (!privateCopy.includes("Bring water") || !privateCopy.includes("Band version") || !privateCopy.includes("Shared slot") ||
      /Local mic|Imported mic|Declined|Hidden|Opening block/.test(privateCopy)) throw Error("Wrong personal CSV: " + privateCopy);
  duties.querySelector("input").click();
  await waitFor(() => duties.querySelector("input").checked);
  exportButton("Print my duties").click();
  if (!printed.includes("Local mic") || printed.includes("Imported mic") || !printed.includes("10:05"))
    throw Error("Wrong team notes printed: " + printed);
  blob = undefined;
  exportButton("PDF").click();
  await waitFor(() => blob?.type === "application/pdf");
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw Error("Invalid personal PDF");
  const setList = document.querySelector(".live-set-list");
  setList.open = true;
  await waitFor(()=>setList.querySelectorAll("ol > li").length===3);
  const setListItems = setList.querySelectorAll("ol > li");
  setListItems[1].querySelector("button").click();
  if (setListTarget?.join()!=="hymn,alternate,Closing music") throw Error("Set list lost arrangement");
  setListItems[2].querySelector("button").click();
  if (setListTarget?.join()!=="hymn,band,Final reprise") throw Error("Set list lost reprise");
  const songExport = label => [...setList.querySelectorAll("button")].find(el=>el.textContent===label);
  songExport("CSV").click();
  const listCsv = await blob.text();
  songExport("Print set list").click();
  if (!printed.includes("Known playing time 5:30") || !printed.includes("Duration unknown (1)")) throw Error("Missing print timing");
  for (const output of [listCsv, printed]) {
    if (!["10:00", "10:17", "Closing music", "Final reprise", "F#", "120", "4/4"].every(text=>output.includes(text)) ||
        output.indexOf("Closing music") > output.indexOf("Final reprise") ||
        /Private song|Bring water|Local mic|Imported mic|Band · Jo/.test(output)) throw Error("Wrong set list " + output.slice(-300));
  }
  blob = undefined;
  songExport("PDF").click();
  await waitFor(()=>blob?.type==="application/pdf");
  if ((await blob.slice(0,5).text())!=="%PDF-") throw Error("Invalid set list PDF");
  let selected;
  if (!setList.textContent.includes("Known playing time 5:30") || !setList.textContent.includes("Duration unknown (1)"))
    throw Error("Incomplete arrangement timing was not disclosed");
  const songScope = setList.querySelector(".set-list-scope");
  for (const [scope, title] of [["mine","Reprise"],["role:camera","Closing music"],["unassigned","Final reprise"]]) {
    songScope.value = scope;
    songScope.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>setList.querySelectorAll("ol > li").length===1 &&
      setList.querySelector("ol > li strong").textContent===title);
    songExport("CSV").click();
    const scopedCsv = await blob.text();
    if (!scopedCsv.includes(title) || (scope==="mine" && /Closing music|Final reprise/.test(scopedCsv)))
      throw Error("Wrong scoped song export " + scope);
  }
  songScope.value = "";
  songScope.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>setList.querySelectorAll("ol > li").length===3);
  const musicFilter = setList.querySelector("select");
  for (const [value,count] of [["chart",2],["audio",1],["duration",1],["version",0]]) {
    musicFilter.value = value;
    musicFilter.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>setList.querySelectorAll("ol > li").length===count &&
      (value!=="duration" || setList.querySelector("select").value==="duration"));
    if (!count) {
      if (songExport("CSV")) throw Error("Empty song report offered export");
      continue;
    }
    songExport("CSV").click();
    const report = await blob.text();
    if (report.includes("Closing music") !== (value!=="chart") ||
        report.includes("Final reprise") !== (value==="chart") || report.includes("Private song"))
      throw Error("Wrong rehearsal check " + value);
  }
  let running = false;
  window.fetch = async (url, options) => {
    if (!url.endsWith("/live-run-sheet")) return Response.json({
      columns:[{key:"audio",label:"Audio"}],
      notes:["closing","again"].map(itemId=>({itemId,category:"Audio",categoryKey:"audio",note:"Local mix"})),
      importedNotes:[{itemId:"again",category:"Audio",note:"Imported mix"}]
    });
    if (options?.method === "PUT") running = JSON.parse(options.body).action === "start";
    return Response.json({canControl:true,revision:1,active:running ? {
      mode:"running",index:1,title:"Reading",remainingMs:null,nextIndex:2,nextTitle:"Closing song",
      nextSongCues:[{index:3,title:"Closing reprise"}]
    } : null});
  };
  root.render(<LiveRunSheet key="switch" expanded event={{id:"switch",viewerAgendaContactId:"self",title:"Switch",eventDate:"2099-01-02",startTime:"10:00",
    positions:[],timePlan:[
      { title:"Welcome",startTime:"10:00",durationMinutes:5 },
      { title:"Reading",startTime:"10:05",durationMinutes:5 },
      { title:"Closing song",agendaItemId:"closing",responsibleContactIds:["self"],startTime:"10:10",durationMinutes:3,songId:song.id },
      { ...cue,title:"Closing reprise",agendaItemId:"again" },
      { ...cue,title:"Withdrawn version",startTime:"10:15",durationMinutes:3,arrangementUnavailable:true },
      { title:"Incomplete", agendaItemId:"blank", songId:"incomplete", startTime:"10:18", durationMinutes:4 },
      { title:"No key", songId:"nokey", startTime:"10:22", durationMinutes:4 }
    ]}} noteView={{focus:""}} songs={[timedSong,
      {...timedSong,id:"incomplete", bpm:undefined, timeSignature:undefined},
      {...timedSong,id:"nokey",defaultKey:undefined} ]} contacts={[]} timeZone="UTC" departmentId="demo" csrfToken="" canManage />);
  const scheduledPreview = () => document.querySelector('section[aria-label="Next song block"]')?.textContent;
  await waitFor(()=>button("Start live run sheet") && !button("Start live run sheet").disabled);
  if(!scheduledPreview()?.includes("Closing reprise")) throw Error("No scheduled preview");
  const versions = document.querySelector(".live-set-list");
  versions.open = true;
  const versionSelect = await waitFor(()=>versions.querySelector("select"));
  for (const [key, count] of [["metadata",2],["key",1],["tempo",1],["meter",1]]) {
    const priorExport = versions.querySelector("button");
    versionSelect.value = key;
    versionSelect.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>!priorExport.isConnected && versions.querySelector("ol")?.children.length===count);
    const list = versions.querySelector("ol");
    if (list.children.length!==count || list.textContent.includes("Withdrawn version") ||
        list.textContent.includes("No key") !== (key==="key" || key==="metadata") ||
        list.textContent.includes("Incomplete") !== (key!=="key")) throw Error("Song metadata filter " + key);
    if (key==="metadata") {
      [...versions.querySelectorAll("button")].find(el=>el.textContent==="CSV").click();
      const output = await blob.text();
      if (!["Missing key","Missing tempo","Missing time signature"].every(value=>output.includes(value)) ||
          output.includes("Withdrawn version")) throw Error("Incomplete song CSV");
    }
  }
  await waitFor(()=>versionSelect.querySelector("option[value=notesPartial]"));
  for (const [key,title] of [["notesNone","Incomplete"],["notesPartial","Closing song"],["notesAll","Closing reprise"]]) {
    versionSelect.value = key;
    versionSelect.dispatchEvent(new Event("change",{bubbles:true}));
    await waitFor(()=>versions.querySelector("ol > li strong")?.textContent===title);
    if (versions.querySelectorAll("ol > li").length!==1) throw Error("Wrong note coverage count");
    [...versions.querySelectorAll("button")].find(el=>el.textContent==="CSV").click();
    const copy = await blob.text();
    if (/Local mix|Imported mix/.test(copy) || !copy.includes(title) ||
        (key==="notesPartial" && !copy.includes("Missing notes for · Audio · ChurchTools")))
      throw Error("Wrong team note export " + copy);
    if (key==="notesPartial") {
      versions.querySelector("input[type=checkbox]").click();
      await waitFor(()=>versions.querySelector("input[type=checkbox]").checked);
      [...versions.querySelectorAll("button")].find(el=>el.textContent==="CSV").click();
      const annotated = await blob.text();
      if (!annotated.includes("Local mix") || annotated.includes("Imported mix"))
        throw Error("Wrong opt-in notes for the filtered song");
    }
  }
  versionSelect.value = "overrun";
  versionSelect.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>versions.querySelectorAll("ol > li").length===2);
  if (!versions.textContent.includes("Known playing time 5:30") ||
      ![...versions.querySelectorAll("ol > li")].every(li=>li.textContent.includes("Slot overrun +2:30")))
    throw Error("Wrong shared song block timing");
  [...versions.querySelectorAll("button")].find(el=>el.textContent==="CSV").click();
  const timingCsv = await blob.text();
  if (timingCsv.split("Slot overrun +2:30").length!==3 || timingCsv.includes("Withdrawn version"))
    throw Error("Incorrect overrun export");
  const assignedScope = versions.querySelector(".set-list-scope");
  assignedScope.value = "mine";
  assignedScope.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>versions.querySelectorAll("ol > li").length===1);
  if (!versions.querySelector("ol").textContent.includes("Closing song") ||
      !versions.querySelector("ol").textContent.includes("Slot overrun +2:30") ||
      !versions.textContent.includes("Known playing time 2:45")) throw Error("Personal scope lost shared slot timing");
  assignedScope.value = "";
  assignedScope.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>versions.querySelectorAll("ol > li").length===2);
  versionSelect.value = "version";
  versionSelect.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>versions.querySelectorAll("ol > li").length===1);
  if (!versions.textContent.includes("Withdrawn version") || versions.textContent.includes("Band version") || versions.querySelector("a"))
    throw Error("Unavailable arrangement fell back to the default");
  button("Start live run sheet").click();
  await waitFor(()=>button("Stop live run sheet"));
  if(scheduledPreview() || !document.body.textContent.includes("Closing reprise")) throw Error("Duplicated or missing live block");
  button("Stop live run sheet").click();
  await waitFor(()=>scheduledPreview()?.includes("Closing song"));
  window.fetch = previousFetch;
  const assignment = { id: "one", title: "Direct only", eventDate: "2099-01-02", startTime: "11:00",
    viewerAgendaContactId: "self", timePlan: [{ title: "Read", startTime: "11:00", durationMinutes: 5, responsibleContactIds: ["self"] }] };
  root.render(<PersonalRunSheets timeZone="UTC" formatDate={date => date} onOpen={event => { selected = event; }}
    events={[assignment, { ...assignment, id: "two", title: "Cancelled", cancelledAt: "yesterday" },
      { ...assignment, id: "three", title: "Restricted", timePlan: [{ ...assignment.timePlan[0], songRestricted: true }] },
      { ...assignment, id: "four", title: "Imported", importedFrom: "churchtools", eventDate: "2099-01-01",
        positions: [{ name: "Band", canRespond: true }], timePlan: [{ title: "Intro", position: "band", responsiblePositions: ["Other role"], startTime: "11:00" },
          { title: "Shared duty", position: "Band", responsibleContactIds: ["self"] }] }]} />);
  await waitFor(() => document.querySelector(".personal-run-sheets summary"));
  document.querySelector(".personal-run-sheets summary").click();
  await waitFor(() => document.querySelector(".personal-run-sheets button"));
  const groups = document.querySelectorAll(".personal-run-sheets section");
  if (groups.length !== 2 || !groups[0].textContent.includes("Imported") || !groups[1].textContent.includes("Read"))
    throw Error("Incorrect personal events");
  const scheduleButton = name => [...document.querySelectorAll(".personal-run-sheets button")].find(el => el.textContent === name);
  scheduleButton("CSV").click();
  const scheduleCsv = await blob.text();
  if(!scheduleCsv.includes('"Read","5"') || !groups[1].textContent.includes("5 min"))throw Error("Missing personal duration "+scheduleCsv);
  scheduleButton("Print my duties").click();
  for (const output of [scheduleCsv, printed]) {
    if (!output.includes("Direct only") || !output.includes("Read") || !output.includes("2099-01-01") ||
        !output.includes("Imported") || output.indexOf("Imported") > output.indexOf("Direct only") ||
        !output.includes("Direct assignment") || !output.includes("band") || /Cancelled|Restricted|Local mic|Other role/.test(output)) throw Error("Incorrect personal schedule: " + output);
  }
  blob = undefined;
  scheduleButton("PDF").click();
  await waitFor(() => blob?.type === "application/pdf");
  groups[1].querySelector("button").click();
  if (selected !== assignment) throw Error("Wrong event opened");
  const assignmentScope = document.querySelector(".personal-run-sheets select");
  if (assignmentScope.options.length !== 3) throw Error("Unexpected assignment choices");
  for (const filter of ["direct", "role:band"]) {
    assignmentScope.value = filter;
    assignmentScope.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => document.querySelectorAll(".personal-run-sheets li").length === 2 &&
      document.querySelector(".personal-run-sheets").innerText.includes(filter === "direct" ? "Read" : "Intro"));
    scheduleButton("CSV").click();
    scheduleButton("Print my duties").click();
    for (const output of [await blob.text(), printed]) {
      if (output.split("Shared duty").length !== 2 || /Restricted|Other role|Cancelled/.test(output) ||
          (filter === "direct" ? /Intro|band/i : /Read|Direct assignment/).test(output)) throw Error("Incorrect filtered schedule " + output.slice(-280));
    }
  }
  const sameDay = [1,2].map(n=>({...assignment,id:"same-"+n,title:"Sunday",startTime:"11:00",room:"Hall",
    timePlan:[{...assignment.timePlan[0],title:"Cue "+n}]}));
  const showServices = events=>root.render(<PersonalRunSheets key="same-day" timeZone="UTC" formatDate={date=>date}
    events={events} onOpen={()=>{}} />);
  showServices(sameDay);
  await waitFor(()=>!assignmentScope.isConnected);
  document.querySelector(".personal-run-sheets summary").click();
  await waitFor(()=>document.querySelector(".personal-service-filter"));
  const servicePicker=document.querySelector(".personal-service-filter");
  if(!servicePicker.options[2].textContent.includes("Hall · #2"))throw Error("Missing duplicate service label");
  showServices([...sameDay].reverse());
  await waitFor(()=>servicePicker.options[1]?.value==="same-2");
  const serviceHeadings=[...document.querySelectorAll(".personal-run-sheets section > button")];
  if(!serviceHeadings[0].textContent.includes("Hall · #2") || !serviceHeadings[1].textContent.includes("Hall · #1"))
    throw Error("Service numbering changed on reorder");
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  for(const report of [await blob.text(),printed]){
    if(!report.includes("Hall · #1") || !report.includes("Hall · #2") || !report.includes("11:00") ||
       report.includes("same-1") || report.includes("same-2"))throw Error("Indistinguishable services in combined report");
  }
  servicePicker.value="same-2";
  servicePicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelectorAll(".personal-run-sheets li").length===1);
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  for(const report of [await blob.text(),printed]){
    if(!report.includes("Cue 2") || report.includes("Cue 1") || !report.includes("Hall · #2"))throw Error("Wrong service export");
  }
  showServices([sameDay[0]]);
  await waitFor(()=>!scheduleButton("CSV"));
  if(!servicePicker.selectedOptions[0].disabled)throw Error("Missing service silently broadened scope");
  servicePicker.value="";
  servicePicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelector(".personal-run-sheets li")?.textContent.includes("Cue 1"));
  let overlapTarget;
  const lateService = {...assignment,id:"late",eventDate:"2099-01-01",title:"Watch night",startTime:"23:40",endTime:"00:30",
    timePlan:[{...assignment.timePlan[0],title:"Closing",startTime:"23:55",durationMinutes:15}]};
  const earlyService = {...assignment,id:"early",eventDate:"2099-01-02",title:"Early service",startTime:"00:00",endTime:"01:00",
    timePlan:[{title:"Private",songRestricted:true,startTime:"00:00",durationMinutes:5},
      {...assignment.timePlan[0],title:"Welcome",startTime:"00:05",durationMinutes:5},
      {...assignment.timePlan[0],title:"Adjacent",startTime:"00:10",durationMinutes:5}]};
  root.render(<PersonalRunSheets key="same-day" timeZone="UTC" formatDate={date=>date} events={[earlyService,lateService]}
    onOpen={()=>{}} onCue={(service,index)=>overlapTarget=[service.id,index]} />);
  await waitFor(()=>document.querySelector(".personal-cue-conflict button")?.textContent.includes("Welcome"));
  const overlapPanel=document.querySelector(".personal-run-sheets");
  if(overlapPanel.querySelectorAll(".personal-cue-conflict").length!==2 || overlapPanel.textContent.includes("Private"))
    throw Error("Wrong overnight cue conflicts");
  overlapPanel.querySelector(".personal-cue-conflict button").click();
  if(overlapTarget?.join()!=="early,1")throw Error("Lost overlapping cue index");
  overlapPanel.querySelector(".personal-cue-overlaps").click();
  await waitFor(()=>overlapPanel.querySelectorAll("li").length===2);
  scheduleButton("CSV").click();
  const overlapCsv=await blob.text();
  if(!overlapCsv.includes("Welcome") || !overlapCsv.includes("Closing") || /Adjacent|Private/.test(overlapCsv))
    throw Error("Incorrect overlap export");
  const windowLabel="2099-01-02 · 00:05–00:10 · 5 min";
  if(!overlapPanel.querySelector(".personal-cue-conflict").textContent.includes(windowLabel) ||
      overlapCsv.split(windowLabel).length!==3)throw Error("Missing overlap interval");
  const latePicker=overlapPanel.querySelector(".personal-service-filter");
  latePicker.value="late";
  latePicker.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>overlapPanel.querySelectorAll("li").length===1);
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  for(const report of [await blob.text(),printed]){
    if(!report.includes(windowLabel) || /Early service|Welcome|Private/.test(report))throw Error("Wrong filtered overlap window");
  }
  const midnightService = {...lateService,timePlan:[...lateService.timePlan,
    {...assignment.timePlan[0],title:"After midnight",startTime:"00:15",durationMinutes:5}]};
  root.render(<PersonalRunSheets key="midnight-search" timeZone="UTC" formatDate={date=>date}
    events={[midnightService]} onOpen={()=>{}} onCue={()=>{}} />);
  await waitFor(()=>!overlapPanel.isConnected && document.querySelector(".personal-run-sheets summary"));
  document.querySelector(".personal-run-sheets summary").click();
  await waitFor(()=>document.querySelector(".personal-run-sheets")?.textContent.includes("After midnight"));
  const midnightSearch = document.querySelector(".personal-cue-search");
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(midnightSearch,"2099-01-02");
  midnightSearch.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(()=>document.querySelectorAll(".personal-run-sheets li").length===1);
  scheduleButton("CSV").click();
  const midnightCsv = await blob.text();
  if (!midnightCsv.includes("2099-01-02") || !midnightCsv.includes("00:15") || !midnightCsv.includes("After midnight") ||
      /Closing|\+1d/.test(midnightCsv)) throw Error("Wrong cue date " + midnightCsv);
  let chosenIndex;
  const repeated = { ...assignment, id: "repeated", timePlan: [assignment.timePlan[0],
    { ...assignment.timePlan[0], songRestricted: true }, assignment.timePlan[0]] };
  root.render(<PersonalRunSheets key="repeated" timeZone="UTC" formatDate={date => date} events={[repeated]}
    onOpen={() => {}} onCue={(_, index) => { chosenIndex = index; }} />);
  await waitFor(() => !document.querySelector(".personal-run-sheets")?.open);
  await waitFor(() => document.querySelector(".personal-run-sheets summary"));
  document.querySelector(".personal-run-sheets summary").click();
  await waitFor(() => document.querySelectorAll(".personal-run-sheets li button").length === 2);
  document.querySelectorAll(".personal-run-sheets li button")[1].click();
  if (chosenIndex !== 2) throw Error("Lost repeated cue index");
  let cueProfile;
  const mixedService = { ...assignment, positions: [
    { name:"Band",contactId:"private",sourceAssigneeName:"Name hidden in ChurchTools" },
    { name:"Band",sourceAssigneeName:"Declined musician",responseStatus:"declined" },
    { name:"Band",contactId:"musician",responseStatus:"accepted" },
    { name: "Audio", canRespond: true, sourceResponseStatus: "pending" },
    { name: "Band", canRespond: true, responseStatus: "accepted" },
    { name: "Camera", canRespond: true, responseStatus: "pending" },
  ], timePlan: [
    { title: "Soundcheck", position: "Audio", responsiblePositions: ["Band"], responsibleContactIds: ["self"] },
    { title: "Confirmed music", position: "Band" },
    { title: "Other team", position: "Camera" },
    assignment.timePlan[0],
  ] };
  root.render(<PersonalRunSheets key="repeated" timeZone="UTC" formatDate={date => date}
    contacts={[{id:"private",firstName:"Concealed",lastName:"Person"},{id:"musician",firstName:"Jo",lastName:"Player"}]}
    openPerson={id=>cueProfile=id} events={[mixedService]} pendingOnly matchesPosition={position => position.name !== "Camera"} onOpen={() => {}} />);
  await waitFor(() => document.querySelector(".personal-run-sheets li")?.textContent.includes("Soundcheck"));
  scheduleButton("CSV").click();
  const pendingCsv = await blob.text();
  const showCueTeam=document.querySelector(".personal-show-team");
  if(showCueTeam.checked || document.querySelector(".personal-run-sheets .cue-role-assignment"))throw Error("Team unexpectedly shown");
  showCueTeam.click();
  await waitFor(()=>document.querySelector(".personal-run-sheets .cue-role-assignment button"));
  const teamList=document.querySelector(".personal-run-sheets li");
  if(!teamList.textContent.includes("Jo Player") || /Concealed|Declined musician|Camera/.test(teamList.textContent))
    throw Error("Wrong personal team "+teamList.textContent);
  teamList.querySelector(".cue-role-assignment button").click();
  if(cueProfile!=="musician")throw Error("Wrong cue profile");
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  if((await blob.text())!==pendingCsv || /Jo Player|Concealed|Declined musician/.test(printed))throw Error("Team included in personal export");
  showCueTeam.click();
  if (!pendingCsv.includes("Audio") || /Band|Camera|Confirmed music|Other team|Read|Direct assignment/.test(pendingCsv))
    throw Error("Incorrect pending assignment CSV " + pendingCsv);
  const musicService = { ...assignment, timePlan: [
    { ...assignment.timePlan[0], title: "Opening hymn", notes: "Wait for the conductor", songId: song.id, arrangementId: "band" },
    { ...assignment.timePlan[0], title: "Unresolved version", songId: song.id, arrangementUnavailable: true },
    { ...assignment.timePlan[0], title: "Hidden music", notes: "Hidden instruction", songId: song.id, songRestricted: true },
  ] };
  root.render(<PersonalRunSheets key="repeated" timeZone="UTC" formatDate={date => date}
    events={[musicService]} catalog={new Map([[song.id, {...timedSong, arrangements:[{
      ...timedSong.arrangements[0], chartUrl:"https://example.test/live-chart", audioUrl:"http://example.test/unsafe"
    }]}]])} onOpen={() => {}} />);
  await waitFor(() => document.querySelector(".personal-run-sheets")?.innerText.includes("Opening hymn"));
  const musicLinks = document.querySelectorAll(".personal-run-sheets .event-song-links a");
  if (musicLinks.length!==1 || musicLinks[0].href!=="https://example.test/live-chart") throw Error("Restricted or unsafe rehearsal link");
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  for (const output of [await blob.text(), new DOMParser().parseFromString(printed, "text/html").body.textContent]) {
    if (!["Band version", "Key: F", "119 BPM", "7/8", "Selected arrangement unavailable"].every(value => output.split(value).length === 2)
      || /Wait for the conductor|Hidden instruction/.test(output) || output.includes("example.test") || output.includes("Hidden music")) throw Error("Wrong assignment arrangement " + output.slice(-300));
  }
  const cueSearchInput = document.querySelector(".personal-cue-search");
  const searchMyCues = value => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(cueSearchInput,value);
    cueSearchInput.dispatchEvent(new Event("input",{bubbles:true}));
  };
  searchMyCues("CONDUCTOR 119 7/8");
  await waitFor(()=>document.querySelectorAll(".personal-run-sheets li").length===1);
  scheduleButton("CSV").click();
  const foundCue = await blob.text();
  if(!foundCue.includes("Opening hymn") || /Unresolved|conductor|Hidden instruction/.test(foundCue))throw Error("Personal search export mismatch");
  searchMyCues("conductor unresolved");
  await waitFor(()=>!scheduleButton("CSV"));
  searchMyCues("#2");
  await waitFor(()=>document.querySelector(".personal-run-sheets li")?.textContent.includes("Unresolved version"));
  searchMyCues("Hidden instruction");
  await waitFor(()=>!document.querySelector(".personal-run-sheets li"));
  if(scheduleButton("CSV"))throw Error("Restricted cue searchable");
  searchMyCues("");
  await waitFor(()=>document.querySelectorAll(".personal-run-sheets li").length===2);
  const cueNotes = document.querySelector(".personal-run-sheets .include-cue-notes");
  if(cueNotes.checked || !document.querySelector(".personal-cue-notes")?.textContent.includes("Wait for the conductor") ||
      document.querySelector(".personal-run-sheets").textContent.includes("Hidden instruction")) throw Error("Incorrect personal cue notes");
  cueNotes.click();
  await waitFor(()=>cueNotes.checked);
  scheduleButton("CSV").click();
  scheduleButton("Print my duties").click();
  for(const output of [await blob.text(),printed]){
    if(!output.includes("Wait for the conductor") || output.includes("Hidden instruction"))throw Error("Wrong personal notes export");
  }
  const previousNotesFile=blob;
  scheduleButton("PDF").click();
  await waitFor(()=>blob!==previousNotesFile);
  if((await blob.slice(0,5).text())!=="%PDF-")throw Error("Invalid schedule notes PDF");
  root.render(<PersonalRunSheets key="repeated" timeZone="UTC" formatDate={date=>date}
    events={[{...musicService,timePlan:[{...musicService.timePlan[0],notes:"Updated cue"}]}]} onOpen={()=>{}} />);
  await waitFor(()=>document.querySelector(".personal-cue-notes")?.textContent==="Updated cue");
  if(document.querySelector(".include-cue-notes").checked)throw Error("Changed schedule inherited export consent");
  root.render(<PersonalRunSheets key="repeated" timeZone="UTC" formatDate={date=>date}
    events={[{...musicService,timePlan:[
      {title:"Music block",startTime:"10:00",durationMinutes:12},
      {...musicService.timePlan[0],startTime:undefined,durationMinutes:0}
    ]}]} onOpen={()=>{}} />);
  await waitFor(()=>document.querySelector(".personal-run-sheets li")?.textContent.includes("Shared slot"));
  scheduleButton("CSV").click();
  const sharedCsv=await blob.text();
  if(!sharedCsv.includes("Shared slot") || sharedCsv.includes('"12"'))throw Error("Shared song duplicated block duration");
  const shortSong = { ...timedSong, arrangements: [{ ...timedSong.arrangements[0], durationSeconds: 121 }] };
  const missing = { ...cue, title: "Medley", durationMinutes: undefined };
  const shared = [cue, { title: "Part", isSectionHeading: true }, missing, cue,
    { ...missing, title: "Next", timing: "after-service" }];
  let proposed;
  root.render(<FillSongDurations plan={shared} songs={[shortSong]}
    onFill={updated => { proposed = updated; }} />);
  await waitFor(() => button("Fill missing song durations (2)"));
  document.querySelector(".song-duration-fill summary").click();
  const previewText = document.querySelector(".song-duration-fill ul").textContent;
  if (proposed || !previewText.includes("#3 · Medley · 7 min") || !previewText.includes("#5 · Next · 3 min"))
    throw Error("Wrong shared slot preview " + previewText);
  button("Fill missing song durations").click();
  if (proposed.map(item => item.durationMinutes).join() !== "0,,7,0,3" || shared[2].durationMinutes !== undefined ||
      proposed[0] !== cue || proposed[3] !== cue) throw Error("Shared slot fill changed the wrong entries");
  const fillBox = () => document.querySelector(".song-duration-fill");
  fillBox().querySelectorAll("input")[1].click();
  await waitFor(() => button("Fill missing song durations (1)"));
  button("Fill missing song durations").click();
  if (proposed[2].durationMinutes !== 7 || proposed[4] !== shared[4]) throw Error("Unchecked phase changed");
  button("Clear selection").click();
  await waitFor(() => button("Fill missing song durations (0)")?.disabled);
  button("Select all").click();
  await waitFor(() => button("Fill missing song durations (2)"));
  const revised = [...shared, {...missing, title: "Added"}];
  root.render(<FillSongDurations plan={revised} songs={[shortSong]} onFill={updated => { proposed = updated; }} />);
  await waitFor(() => fillBox().querySelectorAll("input").length === 3);
  if (fillBox().querySelectorAll("input")[2].checked) throw Error("New slot included automatically");
  const changedSong = { ...shortSong, arrangements: [{ ...shortSong.arrangements[0], durationSeconds: 181 }] };
  root.render(<FillSongDurations plan={revised} songs={[changedSong]} onFill={updated => { proposed = updated; }} />);
  await waitFor(() => button("Fill missing song durations (0)")?.disabled);
  if (fillBox().querySelector("input:checked")) throw Error("New durations silently accepted");
  const overnight = [
    { ...missing, title: "Opening", startTime: "23:58" },
    { title: "Reading", startTime: "00:00", durationMinutes: 1 },
    { ...missing, title: "Closing", startTime: "00:03" },
  ];
  let applied;
  root.render(<FillSongDurations key="overnight" clock={{ startTime: "23:58", endTime: "00:04" }}
    plan={overnight} songs={[shortSong]} onFill={updated => { applied = updated; }} />);
  const impact = () => document.querySelector(".draft-timing-impact")?.textContent || "";
  await waitFor(() => impact().includes("Past event end · 2 min"));
  if (!impact().includes("Overlap · 1 min") || !impact().includes("#2 Reading") || impact().includes("Gap") || applied)
    throw Error("Incorrect timing impact " + impact());
  fillBox().querySelectorAll("input")[0].click();
  await waitFor(() => !impact().includes("Overlap"));
  if (!impact().includes("#3 Closing")) throw Error("Lost closing overrun");
  fillBox().querySelectorAll("input")[1].click();
  await waitFor(() => !impact());
  fillBox().querySelectorAll("input")[0].click();
  await waitFor(() => impact().includes("Overlap"));
  button("Fill missing song durations").click();
  if (applied[0].durationMinutes !== 3 || applied[1] !== overnight[1] || applied[2] !== overnight[2])
    throw Error("Applied draft did not match selected timing preview");
  const conflictPlan = [
    { ...cue, title: "Medley", startTime: "10:00", durationMinutes: 8 }, cue,
    { title: "Reading", startTime: "10:05", durationMinutes: 8 },
    { ...cue, title: "Missing", startTime: "10:10", durationMinutes: 8, arrangementUnavailable: true },
    { ...cue, title: "Final", startTime: "10:15", durationMinutes: 8 },
  ];
  let fitted;
  root.render(<RunSheetTimingReview event={{ startTime: "10:00", endTime: "10:18", timePlan: conflictPlan }}
    songs={[timedSong]} show={() => {}} onFit={() => {}} onFitAll={changes => { fitted = [...changes]; }} />);
  await waitFor(() => button("Apply only changes that fit the music (2)"));
  const bulkFits = document.querySelector(".fit-fixed-slots");
  if (!bulkFits.textContent.includes("Music needs at least 6 min") ||
      !bulkFits.textContent.includes("Song duration unknown") || fitted) throw Error("Missing music preview");
  button("Apply only changes that fit the music").click();
  if (JSON.stringify(fitted) !== "[[2,5],[4,3]]") throw Error("Unsafe duration applied " + JSON.stringify(fitted));
  button("Apply shorter durations to draft").click();
  if (fitted.length !== 4) throw Error("Explicit full correction lost slots");
  let starts;
  root.render(<FillCueTimes event={{ startTime: "23:58", endTime: "00:04",
    timePlan: [{ title: "Opening", durationMinutes: 3 }, overnight[1], { title: "Closing", durationMinutes: 4 }] }}
    apply={times => { starts = times; }} />);
  await waitFor(() => document.querySelector(".run-sheet-fill-times summary"));
  document.querySelector(".run-sheet-fill-times summary").click();
  if (starts || !impact().includes("Overlap · 1 min") || !impact().includes("Past event end · 1 min"))
    throw Error("Wrong start time warning " + impact());
  button("Apply to draft").click();
  if (starts.get(0) !== "23:58" || starts.has(1) || starts.get(2) !== "00:01")
    throw Error("Start preview moved fixed time");
  for (const extra of [{songRestricted:true}, {arrangementUnavailable:true}, {songId:"unknown"}, {arrangementId:"deleted"}]) {
    if (fillMissingSongDurations([missing, {...cue,...extra}], [shortSong])[0] !== missing)
      throw Error("Incomplete medley received a partial duration");
  }
  for (const seconds of [0, 86400]) {
    const version = { ...shortSong, arrangements: [{ ...shortSong.arrangements[0], durationSeconds: seconds }] };
    if (fillMissingSongDurations([missing, cue], [version])[0] !== missing) throw Error("Invalid medley length");
  }
  let change;
  const review = (minutes, disabled = false) => <SongTimingReview
    plan={[{ ...cue, title: "Opening", durationMinutes: minutes }, cue, { ...cue, songRestricted: true }]}
    songs={[timedSong]} disabled={disabled} onExtend={(index, next) => { change = [index, next]; }} />;
  root.render(review(5, true));
  await waitFor(() => button("Extend slot to 6 min"));
  if (change || !button("Extend slot").disabled || !document.body.innerText.includes("0:30"))
    throw Error("Timing review should ignore restricted songs and respect disabled editing");
  root.render(review(5));
  await waitFor(() => !button("Extend slot").disabled);
  button("Extend slot").click();
  if (JSON.stringify(change) !== "[0,6]") throw Error("Expected a change to the shared anchor only");
  root.render(review(6));
  await waitFor(() => !button("Extend slot"));
  const heading = { isSectionHeading: true, title: "Worship", sectionDurationSeconds: 330, timing: "before-service" };
  const totals = sectionItemTotals([heading, { ...cue, timing: "before-service", durationMinutes: 6 },
    { ...cue, timing: "before-service" }, { title: "Welcome", timing: "service", durationMinutes: 4 },
    { ...heading, timing: "service" }, { title: "Reading", timing: "service", durationMinutes: 3 }]);
  if (totals.get(0) !== 360 || totals.get(4) !== 180 || heading.sectionDurationSeconds !== 330)
    throw Error("Section totals must respect phase and heading boundaries and preserve the fixed duration");
  let patch;
  for (const [duration, label] of [[180, "Remaining 2:30"], [330, "Fits exactly"], [360, "Over by 0:30"]]) {
    root.render(<ServicePlanHeadingEditor item={heading} duration={duration} onChange={value => { patch = value; }} />);
    await waitFor(() => document.body.innerText.includes(label));
    if (!document.body.innerText.includes("Displayed duration 5:30") || patch)
      throw Error("Fixed duration changed during review");
  }
  button("Use automatic total").click();
  if (Object.keys(patch).join() !== "sectionDurationSeconds" || patch.sectionDurationSeconds !== undefined)
    throw Error("Automatic total must clear only the fixed duration");
  root.render(<ServicePlanHeadingEditor item={{ ...heading, ...patch }} duration={360} onChange={() => {}} />);
  await waitFor(() => document.body.innerText.includes("Displayed duration 6:00") && !button("Use automatic total"));
  let copied;
  const source = { id: "one", title: "Sunday", eventDate: "2026-12-20", startTime: "10:00", timePlan: [
    heading, { ...cue, title: "Repeat", durationMinutes: 5, notes: "private" },
    { ...cue, title: "Repeat", arrangementUnavailable: true, responsibleContactIds: ["private"] },
    { ...cue, title: "Hidden song", songRestricted: true },
  ] };
  const draft = [
    { title: "Check", agendaItemId: "first", timing: "before-service", sourceOffsetMinutes: -5, notes: "Keep" },
    { title: "Start", timing: "service", sourceOffsetMinutes: 0 },
  ];
  if (insertAgendaItems(Array(100).fill(cue), [cue], 0) ||
      insertAgendaItems(Array(99).fill(cue), [cue], 0)?.length !== 100 ||
      insertAgendaItems(draft, [cue], 3) ||
      insertAgendaItems([{ title: "Manual" }], [{ ...cue, startTime: "10:10" }], 0)[0].startTime !== "10:10")
    throw Error("Draft limits, insert bounds or manual timing failed");
  let copiedTemplate;
  const renderDraft = (items, templateId) => root.render(<CopyEventAgenda draft={items} templateId={templateId} events={[source, { ...source, id: "two", title: "Next" }]}
    date={source.eventDate} today={source.eventDate} formatTime={e => e.startTime} onCopy={(items, id) => { copied = items; copiedTemplate = id; }} />);
  renderDraft(draft, "template");
  await waitFor(() => document.querySelector("select"));
  const selectSource = id => {
    const select = document.querySelector("select");
    select.value = id;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  };
  selectSource("one");
  await waitFor(() => button("Replace draft agenda"));
  document.querySelector("summary").click();
  if (document.body.textContent.includes("Hidden song") || !document.body.textContent.includes("Selected arrangement unavailable"))
    throw Error("Incorrect copied arrangement preview");
  button("Clear selection").click();
  await waitFor(() => button("Replace draft agenda").disabled);
  button("Select all").click();
  await waitFor(() => !button("Replace draft agenda").disabled);
  document.querySelectorAll("input[type=checkbox]")[1].click();
  await waitFor(() => document.querySelector("summary").textContent.includes("2/3"));
  const position = document.querySelectorAll("select")[1];
  position.value = "1";
  position.dispatchEvent(new Event("change", { bubbles: true }));
  await waitFor(() => position.value === "1");
  button("Insert selected items").click();
  if (copied?.length !== 4 || copied.map(item => item.timing).join() !== "before-service,before-service,before-service,service" ||
      copied.some(item => item.sourceOffsetMinutes !== undefined) || copied[0].agendaItemId !== "first" ||
      copied[0].notes !== "Keep" || !copied[2].arrangementUnavailable || draft[0].sourceOffsetMinutes !== -5)
    throw Error("Inserted items must keep the draft and follow the chosen service phase");
  const inserted = copied;
  renderDraft(copied, copiedTemplate);
  await waitFor(() => button("Undo agenda copy"));
  button("Undo agenda copy").click();
  if (copied !== draft || copiedTemplate !== "template") throw Error("Undo lost original draft or template");
  renderDraft(copied, copiedTemplate);
  await waitFor(() => button("Redo agenda copy"));
  button("Redo agenda copy").click();
  if (copied !== inserted || copiedTemplate !== "") throw Error("Redo did not restore the insertion");
  renderDraft(copied, copiedTemplate);
  await waitFor(() => button("Undo agenda copy"));
  renderDraft([...copied, { title: "Later edit" }], "");
  await waitFor(() => !button("Undo agenda copy") && !button("Redo agenda copy"));
  button("Replace draft agenda").click();
  if (copied.length !== 2 || !copied[0].isSectionHeading || !copied[1].arrangementUnavailable ||
      JSON.stringify(copied).includes("private")) throw Error("Selected plan did not preserve order and privacy");
  renderDraft(copied, copiedTemplate);
  await waitFor(() => button("Undo agenda copy"));
  selectSource("two");
  await waitFor(() => document.querySelector("summary").textContent.includes("3/3"));
  button("Undo agenda copy").click();
  if (copied.at(-1).title !== "Later edit" || copied[0].notes !== "Keep")
    throw Error("Replacement undo must restore the latest draft even after choosing a new source");
  const roleSource = { ...source, timePlan: [
    { title: "Start", position: "audio", responsibleContactIds: ["private"], notes: "private" },
    { title: "Finish", responsiblePositions: ["Audio", "Band", "Skip"] },
    { title: "Hidden", songRestricted: true, position: "Secret" },
  ] };
  root.render(<CopyEventAgenda key="role-test" events={[roleSource]} date={source.eventDate} today={source.eventDate}
    formatTime={e => e.startTime} onCopy={items => { copied = items; }} />);
  await waitFor(() => document.querySelector("select") && !button("Undo agenda copy") && !button("Redo agenda copy"));
  selectSource("one");
  await waitFor(() => document.querySelector(".agenda-role-mapping"));
  const roleChoices = document.querySelectorAll(".agenda-role-mapping select");
  if (roleChoices.length !== 3 || [...roleChoices].some(el => el.value)) throw Error("Copy changed default role exclusions");
  for (const el of [...roleChoices].slice(0, 2)) {
    el.selectedIndex = 1;
    el.dispatchEvent(new Event("change", { bubbles: true }));
    await waitFor(() => el.value);
  }
  await waitFor(() => document.querySelector(".agenda-role-mapping summary").textContent.includes("2/3"));
  button("Replace draft agenda").click();
  if (copied.length !== 2 || copied[0].position !== "Audio" || copied[1].responsiblePositions.join() !== "Audio,Band" ||
      /private|Skip|Secret/.test(JSON.stringify(copied))) throw Error("Wrong roster carry-over " + JSON.stringify(copied));
  const existingSlot = { name: "Video", contactId: "keep" };
  const catalogRoles = [{ id: "first", name: "Audio", category: "Music" },
    { id: "second", name: "Audio", category: "Tech", onlyAssignFromGroups: true }];
  let roster = [existingSlot];
  function reviewRoles(positions) {
    root.render(<MissingRunSheetRoles plan={copied} positions={positions} catalog={{ roles: catalogRoles }}
      onChange={next => { roster = next; }} />);
  }
  reviewRoles(Array(40).fill(existingSlot));
  await waitFor(() => button("Tech")?.disabled);
  reviewRoles(roster);
  await waitFor(() => !button("Tech").disabled);
  button("Tech").click();
  if (roster.length !== 2 || roster[0] !== existingSlot || roster[1].staffingRoleId !== "second" ||
    !roster[1].onlyAssignFromGroups || roster[1].contactId || roster[1].category !== "Tech") throw Error("Incorrect role catalog link");
  reviewRoles(roster);
  await waitFor(() => !button("Tech"));
  button("Add vacant position").click();
  if (roster.length !== 3 || roster[2].name !== "Band" || roster[2].staffingRoleId) throw Error("Incorrect vacant role");
  reviewRoles(roster);
  await waitFor(() => !button("Add vacant position"));
  {
    const original = window.fetch;
    window.fetch = async () => {
      const data = await (await original()).json();
      data.importedNotes.push({itemId:"item1", category:"Audio", note:"Imported solo"});
      return Response.json(data);
    };
    root.render(<Fixture key="complete" />);
    const picker = await waitFor(() => document.querySelector('option[value="local:audio"]')?.closest("select"));
    picker.value = "";
    picker.dispatchEvent(new Event("change", {bubbles:true}));
    const complete = await waitFor(() => [...document.querySelectorAll("label")].find(el => el.textContent.includes("Notes for every selected team")));
    complete.querySelector("input").click();
    await waitFor(() => document.querySelectorAll("tr[data-cue-index]").length === 1);
    button("Export my view").click();
    button("Print my view").click();
    for (const output of [await blob.text(), printed]) {
      if (!["Solo","Local mic","Imported solo","Opening"].every(value => output.includes(value)) ||
          /Intro|Finale|Imported mic/.test(output)) throw Error("Wrong complete notes view " + output);
    }
    const completeTable = document.querySelector(".event-agenda-table");
    root.render(null);
    await waitFor(() => !completeTable.isConnected);
    window.fetch = original;
  }
  root.render(<Fixture />);
  await waitFor(() => button("Export my view") && !button("Export my view").disabled);
  {
  const search = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Search run sheet")).querySelector("input");
  const searchPlan = text => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(search, text);
    search.dispatchEvent(new Event("input", { bubbles: true }));
  };
  searchPlan("opening imported Pat video");
  await waitFor(() => document.querySelectorAll("tr[data-cue-index]").length === 1);
  if (!document.querySelector("table").innerText.includes("Finale")) throw Error("Wrong run sheet search");
  button("Print my view").click();
  if (!printed.includes("Finale") || printed.includes("Solo") || printed.includes("opening imported")) throw Error("Wrong search print");
  searchPlan("local mic");
  await waitFor(() => !document.querySelector("tr[data-cue-index]"));
  if (!button("Export my view").disabled) throw Error("Hidden team notes matched");
  search.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await waitFor(() => document.querySelectorAll("tr[data-cue-index]").length === 3);
  }
  {
    const teams = document.querySelector('option[value="local:audio"]').closest("select");
    teams.value = "";
    teams.dispatchEvent(new Event("change", {bubbles:true}));
    const partial = await waitFor(() => [...document.querySelectorAll("label")].find(el => el.textContent.includes("Some teams missing notes")));
    const complete = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Notes for every selected team"));
    complete.querySelector("input").click();
    await waitFor(() => !document.querySelector("tr[data-cue-index]"));
    if (!button("Export my view").disabled || !button("Print my view").disabled)
      throw Error("Empty complete-team view allowed an unfiltered export");
    partial.querySelector("input").click();
    await waitFor(() => document.querySelectorAll("tr[data-cue-index]").length === 2);
    button("Export my view").click();
    const report = await blob.text();
    if (!report.includes("Solo") || !report.includes("Finale") || report.includes("Intro")) throw Error("Partial note scope");
    const coverage = document.querySelector(".agenda-team-gaps");
    coverage.open = true;
    const teamsWithGaps = coverage.querySelectorAll("li");
    if (teamsWithGaps.length !== 2 || !teamsWithGaps[0].textContent.includes("Audio · 1/2") ||
        !teamsWithGaps[1].textContent.includes("ChurchTools · 1/2") || teamsWithGaps[1].querySelector("button"))
      throw Error("Incorrect filtered team coverage " + coverage.textContent);
    button("Export missing notes (CSV)").click();
    const checklist = (await blob.text()).split("\r\n");
    if (checklist.length !== 3 || !checklist[1].endsWith('"Solo","Audio","ChurchTools"') ||
        !checklist[2].endsWith('"Finale","Audio","Smart-Church"') ||
        /Intro|Local mic|Imported mic|Hidden/.test(checklist.join(""))) throw Error("Wrong gap checklist " + checklist);
    const cueList = coverage.querySelector(".agenda-missing-cues");
    cueList.open = true;
    const targets = cueList.querySelectorAll("button");
    if (targets.length !== 2 || !targets[0].innerText.includes("#2") || !targets[1].innerText.includes("#3") ||
        !checklist[1].includes(',"2",') || !checklist[2].includes(',"3",')) throw Error("Renumbered filtered cues");
    targets[0].click();
    await waitFor(() => document.activeElement.dataset.cueIndex === "1");
    if (document.querySelector(".event-agenda-cell-editor")) throw Error("Imported note editable");
    targets[1].click();
    const editor = await waitFor(()=>document.querySelector(".event-agenda-cell-editor textarea"));
    if (!editor.getAttribute("aria-label").includes("Finale") || editor.value || document.activeElement !== editor)
      throw Error("Incorrect local gap target");
    const fromCue = editor.closest("form").querySelector(".agenda-cue-note-source");
    const importedSource = [...fromCue.options].find(option => option.textContent.includes("Audio · ChurchTools"));
    if (!importedSource || fromCue.options.length !== 2) throw Error("Wrong visible cue sources");
    fromCue.value = importedSource.value;
    fromCue.dispatchEvent(new Event("change", { bubbles:true }));
    await waitFor(() => editor.value === "Imported mic");
    if (window.dispatchEvent(new Event("beforeunload", { cancelable:true }))) throw Error("Unprotected copied note");
    if (document.activeElement !== editor || fromCue.isConnected) throw Error("Cue reuse did not focus draft");
    [...editor.closest("form").querySelectorAll("button")].find(b=>b.textContent==="Cancel").click();
    await waitFor(()=>!editor.isConnected);
    if (!window.dispatchEvent(new Event("beforeunload", { cancelable:true }))) throw Error("Cancelled note still blocks unload");
    partial.querySelector("input").click();
    await waitFor(()=>document.querySelectorAll("tr[data-cue-index]").length === 3);
  }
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
    const gaps = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Only items without visible team notes"));
    gaps.querySelector("input").click();
    await waitFor(() => table.innerText.includes("Intro") && !table.innerText.includes(item));
    if (filter.querySelector("input").checked) throw Error("Conflicting note filters");
    button("Export my view").click();
    button("Print my view").click();
    for (const output of [table.innerText, await blob.text(), printed, JSON.stringify(agendaPdfRows(table, "Notes"))]) {
      if (!["Opening", "Intro", hidden].every(word => output.includes(word)) || [item, yes, no].some(word => output.includes(word)))
        throw Error("Incorrect missing notes view " + id);
    }
    filter.querySelector("input").click();
    await waitFor(() => table.innerText.includes(yes) && !table.innerText.includes("Intro"));
  }
  document.querySelector("#event-detail-songs summary").click();
  const assignmentPicker = document.querySelector('option[value="role:video"]').closest("select");
  function chooseAssignment(value) {
    assignmentPicker.value = value;
    assignmentPicker.dispatchEvent(new Event("change", { bubbles: true }));
  }
  const options = [...assignmentPicker.querySelectorAll("optgroup option")];
  if (options.length !== 2 || options[0].textContent === options[1].textContent) throw Error("Ambiguous personal run sheets");
  const songsOnly = document.querySelector(".agenda-songs-only");
  songsOnly.click();
  await waitFor(() => songsOnly.checked);
  chooseAssignment("person:pat-other");
  await waitFor(() => button("Export my view").disabled);
  chooseAssignment("person:pat-solo");
  await waitFor(() => !button("Export my view").disabled);
  button("Print my view").click();
  if (!printed.includes("Pat · 10:01 · Solo") || printed.includes("pat-solo") || /Intro|Finale/.test(printed)) throw Error("Wrong person printed " + printed);
  chooseAssignment("role:video");
  await waitFor(() => button("Export my view").disabled && document.body.textContent.includes("No matching run-sheet items."));
  chooseAssignment("mine");
  await waitFor(() => !button("Export my view").disabled);
  filter.querySelector("input").click();
  await waitFor(() => !filter.querySelector("input").checked);
  chooseAssignment("");
  await waitFor(() => !assignmentPicker.value && songsOnly.checked);
  if (document.querySelector("table").innerText.includes("Intro")) throw Error("Non-song in song cues");
  button("Export my view").click();
  button("Print my view").click();
  if (!printed.includes("Song items only") || printed.includes("My assignments") ||
      [printed, await blob.text(), JSON.stringify(agendaPdfRows(document.querySelector("table"), "Notes"))]
        .some(value => !value.includes("Solo") || /Intro|Finale/.test(value))) throw Error("Song export mismatch");
  chooseAssignment("mine");
  await waitFor(() => assignmentPicker.value === "mine");
  button("Export my view").click();
  button("Print my view").click();
  for (const output of [await blob.text(), printed, JSON.stringify(agendaPdfRows(document.querySelector("table"), "Notes"))]) {
    if (!output.includes("Solo") || !output.includes("Opening") || /Intro|Finale/.test(output)) throw Error("Incorrect assignment scope " + output);
  }
  if (!printed.includes("My assignments")) throw Error("Missing print scope");
  filter.querySelector("input").click();
  await waitFor(() => button("Show in run sheet"));
  const jumps = [...document.querySelectorAll("#event-detail-songs li button")].filter(el => el.textContent === "Show in run sheet");
  if (jumps.length !== 2) throw Error("Restricted cue linked");
  jumps[1].click();
  await waitFor(() => document.activeElement.dataset.cueIndex === "2");
  if (!document.activeElement.innerText.includes("Finale") || filter.querySelector("input").checked) throw Error("Wrong repeat cue");
  button("Back to song list").click();
  await waitFor(() => document.activeElement === jumps[1] && !document.querySelector("table").innerText.includes("Finale"));
  if (!songsOnly.checked) throw Error("Song filter lost on return");
  songsOnly.click();
  chooseAssignment("mine");
  await waitFor(() => !songsOnly.checked);
  jumps[0].click();
  await waitFor(() => document.activeElement.dataset.cueIndex === "0");
  document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  await waitFor(() => document.activeElement === jumps[0] && filter.querySelector("input").checked && assignmentPicker.value === "mine");
  chooseAssignment("");
  const without = [...document.querySelectorAll("label")].find(el => el.textContent.includes("Only items without visible team notes")).querySelector("input");
  without.click();
  await waitFor(()=>document.querySelectorAll("tr[data-cue-index]").length === 2 && button("Add first missing local note"));
  document.querySelector(".agenda-team-gaps button").click();
  const first = await waitFor(()=>document.querySelector(".event-agenda-cell-editor textarea"));
  if (!first.getAttribute("aria-label").includes("Intro")) throw Error("Wrong first missing note");
  const writes = [];
  let offline = true;
  window.fetch = async (url, options) => {
    if (options.method === "PUT") {
      if (offline) return new Response("Unavailable", {status:503});
      writes.push([url, JSON.parse(options.body)]);
      if (writes.length === 1) return Response.json({currentNote:"Open inputs"}, {status:409});
      return Response.json({});
    }
    const data = await (await previousFetch(url)).json();
    data.notes.push({itemId:"item0",category:"Audio",categoryKey:"audio",note:"Open inputs\n\nCheck levels"});
    return Response.json(data);
  };
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype,"value").set.call(first,"Check levels");
  first.dispatchEvent(new Event("input",{bubbles:true}));
  await waitFor(()=>button("Save and open next gap") && !button("Save and open next gap").disabled);
  button("Save and open next gap").click();
  await waitFor(()=>document.querySelector(".event-agenda-cell-editor [role=alert]"));
  if (!first.isConnected || first.value !== "Check levels" || button("Reload run sheet") ||
      button("Save and open next gap").disabled) throw Error("Failed save lost draft or prevented retry");
  offline = false;
  button("Save and open next gap").click();
  await waitFor(()=>button("Combine both in draft"));
  if (!first.isConnected || first.value !== "Check levels" || !button("Save note").disabled ||
      button("Save and open next gap") || writes.length !== 1) throw Error("Conflict lost draft or advanced");
  button("Combine both in draft").click();
  await waitFor(()=>first.value === "Open inputs\n\nCheck levels");
  if (writes.length !== 1 || !first.isConnected) throw Error("Combined note saved before review");
  button("Save and open next gap").click();
  const nextEditor = await waitFor(()=>!first.isConnected && document.querySelector(".event-agenda-cell-editor textarea"));
  if (!nextEditor.getAttribute("aria-label").includes("Finale") || nextEditor.value || !without.checked ||
      writes.length !== 2 || writes[1][0] !== writes[0][0] || writes[1][1].expectedNote !== "Open inputs" ||
      writes[1][1].note !== "Open inputs\n\nCheck levels" || !writes[0][0].endsWith("/item0") || writes[0][1].expectedNote !== null ||
      writes[0][1].note !== "Check levels" || writes[0][1].category !== "audio")
    throw Error("Wrong next note or write scope");
  if (document.querySelector(".agenda-note-source, .agenda-cue-note-source")) throw Error("Filtered-out notes offered for reuse");
  window.WebSocket = TestSocket;
  configureRealtime("demo", true);
  const notesFetch = window.fetch;
  let plannerReads = 0;
  window.fetch = (...args) => { plannerReads++; return notesFetch(...args); };
  notifyNotes("/api/events/service/agenda-group-notes/item1");
  notifyNotes("/api/events/service/agenda-group-notes/columns");
  await waitFor(() => document.querySelector(".agenda-update-pending"));
  if (plannerReads || !nextEditor.isConnected) throw Error("Remote update interrupted note editing");
  button("Cancel").click();
  await waitFor(() => !nextEditor.isConnected && plannerReads && !document.querySelector(".agenda-update-pending"));
  notifyNotes("/api/events/service/agenda-group-notes/item0");
  await waitFor(() => plannerReads === 2);
  configureRealtime("demo", false);
  window.WebSocket = nativeSocket;
  window.fetch = notesFetch;
  without.click();
  const emptyCell = await waitFor(() => document.querySelector('tr[data-cue-index="2"] .event-agenda-note-edit'));
  emptyCell.click();
  const reuse = await waitFor(() => document.querySelector(".agenda-note-source"));
  if (reuse.options.length !== 3 || reuse.options[2].value !== "1") throw Error("Wrong source cues");
  reuse.value = "1";
  reuse.dispatchEvent(new Event("change", {bubbles:true}));
  await waitFor(() => !reuse.isConnected);
  const reused = document.querySelector(".event-agenda-cell-editor textarea");
  if (reused.value !== "Local mic" || document.activeElement !== reused || writes.length !== 2)
    throw Error("Reused note must be a local draft only");
  window.fetch = async () => Response.json({error:"This run-sheet item is unavailable."}, {status:403});
  button("Save note").click();
  await waitFor(() => document.querySelector(".event-agenda-notes-error"));
  if (reused.isConnected || document.querySelector("table")?.innerText.includes("mic") || document.querySelector(".event-agenda-note-edit"))
    throw Error("Lost permissions retained notes or controls");
  window.fetch = previousFetch;
  root.render(<EventAgendaGroupNotes key="restricted" eventId="service" departmentId="demo" title="Sunday"
    context="Church" csrfToken="" t={text=>text} noteView={{focus:"", setFocus:()=>{}}}
    rows={rows.map((row,index) => ({...row, restricted:index !== 0}))} />);
  const onlyCell = await waitFor(() => !reused.isConnected && document.querySelector(".event-agenda-note-edit"));
  if (document.querySelectorAll(".event-agenda-note-edit").length !== 1 ||
      document.querySelector("table").innerText.includes("mic")) throw Error("Restricted cue exposed notes or edit action");
  onlyCell.click();
  await waitFor(() => document.querySelector(".event-agenda-cell-editor textarea"));
  if (document.querySelector(".agenda-note-source")) throw Error("Restricted source offered for reuse");
  button("Cancel").click();
  await waitFor(() => !document.querySelector(".event-agenda-cell-editor"));
  {
  const saves = [];
  window.fetch = async (url, opts) => {
    if (opts.method === "PUT") {
      saves.push(JSON.parse(opts.body));
      return saves.length === 1 ? Response.json({}, {status:409}) : Response.json({});
    }
    const video = {key:"video", label:"Video"};
    return Response.json({ownerId:"service", canManage:true, notes:[], columnOptions:[...columns,video],
      columnSelection:saves.length === 1 ? ["video"] : [], columns:saves.length === 1 ? [video] : []});
  };
  document.querySelector(".event-agenda-column-settings summary").click();
  document.querySelector('button[aria-label="Remove column · Audio"]').click();
  await waitFor(() => !button("Save columns").disabled);
  button("Save columns").click();
  const review = await waitFor(() => document.querySelector(".agenda-column-conflict"));
  if (!review.textContent.includes("Video") || !button("Save columns").disabled ||
      document.querySelector(".event-agenda-column-order") || saves.length !== 1) throw Error("Column conflict lost draft");
  button("Continue with my draft").click();
  await waitFor(() => !button("Save columns").disabled);
  button("Save columns").click();
  await waitFor(() => saves.length === 2 && !button("Discard column changes"));
  if (saves[0].expectedColumns !== null || JSON.stringify(saves[1].expectedColumns) !== '["video"]' ||
      saves[1].columns.length || saves[1].expectedOwnerId !== "service") throw Error("Wrong reviewed column revision");
  for (const key of ["video", "audio"]) {
    const picker = await waitFor(() => document.querySelector(".event-agenda-column-picker select"));
    picker.value = key;
    picker.dispatchEvent(new Event("change", {bubbles:true}));
    await waitFor(() => !button("Add column").disabled);
    button("Add column").click();
    await waitFor(() => document.querySelectorAll(".event-agenda-column-order li").length === (key === "video" ? 1 : 2));
  }
  window.fetch = async (url, opts) => {
    if (opts.method === "PUT") {
      saves.push(JSON.parse(opts.body));
      return saves.length === 3 ? Response.json({}, {status:409}) : Response.json({});
    }
    return Response.json({ownerId:"service", canManage:true, notes:[], columnOptions:columns,
      columnSelection:saves.length === 3 ? [] : ["audio"], columns:saves.length === 3 ? [] : columns});
  };
  button("Save columns").click();
  const unavailable = await waitFor(() => document.querySelector(".agenda-unavailable-columns"));
  if (!unavailable.textContent.includes("video")) throw Error("Missing unavailable category");
  button("Continue with my draft").click();
  await waitFor(() => !document.querySelector(".agenda-column-conflict"));
  if (!button("Save columns").disabled) throw Error("Unavailable category can still be saved");
  button("Remove unavailable columns").click();
  await waitFor(() => !button("Save columns").disabled);
  if (saves.length !== 3) throw Error("Cleanup wrote without review");
  button("Save columns").click();
  await waitFor(() => saves.length === 4 && !button("Discard column changes"));
  if (JSON.stringify(saves[3].columns) !== '["audio"]') throw Error("Cleanup lost a valid category");
  }
  return root;
}
async function checkSections(root) {
  window.fetch = async () => Response.json({ownerId:"service",canManage:true,columnOptions:columns,columns,columnSelection:null,
    notes:[{itemId:"item1",category:"Audio",categoryKey:"audio",note:"Local mic"}],importedNotes:[]});
  const heading = {title:"Music",isHeading:true};
  const sectionNavigator = React.createRef();
  root.render(<EventAgendaGroupNotes navigatorRef={sectionNavigator} key="sections" eventId="service" departmentId="demo" title="Sunday"
    csrfToken="" t={text=>text} rows={[rows[0],heading,rows[1],heading,rows[2],{...heading,title:"Private",restricted:true}]}
    noteView={{focus:"",setFocus:()=>{}}} />);
  const picker = await waitFor(()=>document.querySelector(".agenda-section-filter"));
  await waitFor(()=>document.querySelector(".event-agenda-table")?.innerText.includes("Local mic"));
  if (picker.options.length !== 4 || picker.textContent.includes("Private")) throw Error("Incorrect section options");
  for (const [choice, expected, excluded] of [[2,"Solo",/Finale|Intro/],[3,"Finale",/Intro|Solo|Local mic/],[1,"Intro",/Solo|Finale|Local mic/]]) {
    picker.selectedIndex=choice;
    picker.dispatchEvent(new Event("change",{bubbles:true}));
    const table = await waitFor(()=>document.querySelector(".event-agenda-table tbody")?.querySelectorAll("tr[data-cue-index]").length===1 &&
      document.querySelector(".event-agenda-table").innerText.includes(expected) && document.querySelector(".event-agenda-table"));
    button("Export my view (CSV)").click();
    for (const out of [table.innerText,await blob.text(),JSON.stringify(agendaPdfRows(table,"Notes"))])
      if (!out.includes(expected) || excluded.test(out)) throw Error("Wrong section " + out);
  }
  sectionNavigator.current.show(4,undefined,"link");
  await waitFor(()=>picker.value==="" && document.activeElement.dataset.cueIndex==="4");
  button("Back to run sheet").click();
  await waitFor(()=>picker.selectedIndex===1 && !document.querySelector(".event-agenda-table").innerText.includes("Finale"));
  const phased = [
    {...heading,title:"Sound check",timing:"before-service"},
    {...rows[0],section:undefined,timing:"before-service"},
    {...rows[1],timing:"service"},
    {...heading,title:"Closing",timing:"service"},
    {...rows[2],timing:"service"}
  ];
  root.render(<EventAgendaGroupNotes navigatorRef={sectionNavigator} key="phased" eventId="service" departmentId="demo" title="Sunday"
    csrfToken="" t={text=>text} rows={phased} noteView={{focus:"",setFocus:()=>{}}} />);
  const phase = await waitFor(()=>document.querySelector(".agenda-phase-filter"));
  await waitFor(()=>document.querySelector(".event-agenda-table")?.innerText.includes("Local mic"));
  phase.value="service";
  phase.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>!document.querySelector(".event-agenda-table").innerText.includes("Intro"));
  const sub = document.querySelector(".agenda-section-filter");
  if (sub.textContent.includes("Sound check") || sub.options.length!==3) throw Error("Wrong phase sections");
  button("Export my view (CSV)").click();
  const csv = await blob.text();
  if (/Sound check|Intro/.test(csv) || !csv.includes("Local mic") || !csv.includes("Finale")) throw Error("Wrong service phase " + csv);
  sub.selectedIndex=2;
  sub.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>!document.querySelector(".event-agenda-table").innerText.includes("Solo"));
  sectionNavigator.current.show(1,undefined,"link");
  await waitFor(()=>phase.value==="" && document.activeElement.dataset.cueIndex==="1");
  button("Back to run sheet").click();
  await waitFor(()=>phase.value==="service" && sub.selectedIndex===2);
  phase.value="before-service";
  phase.dispatchEvent(new Event("change",{bubbles:true}));
  await waitFor(()=>document.querySelector(".event-agenda-table").innerText.includes("Intro"));
  if (/Finale|Local mic/.test(document.querySelector(".event-agenda-table").innerText)) throw Error("Service notes in preparation");
}
check().then(checkSections).then(() => { document.body.textContent = "PASS agenda exports"; })
  .catch(error => { document.body.textContent = "FAIL " + error; });
