import assert from "node:assert/strict";
import { indexTeamCues, teamFocus, noteChoices, teamIds, teamSelection, readTeamPreference } from "../src/agenda-note-view.ts";

const choices = noteChoices([{key:"audio",label:"Audio"},{key:"band",label:"Band"}],["Audio","Video, main"]);
const cueLocal = {itemId:"1", category:"audio", note:"Local"};
const cueImported = {itemId:"1", category:"Audio", note:"Imported"};
const cues = (filter) => indexTeamCues(choices,filter,[cueLocal,{...cueLocal,note:"  "},{...cueLocal,itemId:"2"}],[cueImported]);
assert.deepEqual(cues("").get("1").map(c => c.category), ["Audio","Audio · ChurchTools"]);
assert.deepEqual(cues("local:audio").get("1").map(c => c.note), ["Local"]);
assert.deepEqual(cues("import:Audio").get("1").map(c => c.note), ["Imported"]);
assert.equal(cues("import:Audio").has("2"),false);
assert.equal(cues("local:missing").size,0);
assert.equal(cueImported.category,"Audio");
const focus = "teams:" + JSON.stringify(["local:audio","import:Video, main"]);
const incomplete = teamSelection(choices, 'teams:["local:audio","import:Audio","local:gone"]');
assert.equal(incomplete.missing,true);
const recovered = teamFocus(choices.filter(c => incomplete.includes(c.id)));
assert.deepEqual(teamIds(recovered),["local:audio","import:Audio"]);
assert.equal(teamSelection(choices,recovered).missing,false);
assert.equal(teamFocus(choices.slice(0,1)),"local:audio");
const selected = teamSelection(choices,focus);
assert.equal(selected.label, "Audio + Video, main · ChurchTools");
assert.equal(selected.missing,false);
assert.deepEqual(choices.filter(c=>selected.includes(c.id)).map(c=>c.id),teamIds(focus));
assert.equal(teamSelection(choices,"import:Audio").includes("local:audio"),false);
assert.equal(teamSelection(choices,"").includes("local:band"),true);
const partial = teamSelection(choices.slice(0,3),focus);
assert.equal(partial.missing,true);
assert.equal(partial.includes("import:Audio"),false);
for (const bad of ['teams:', 'teams:[]', 'teams:[null]', 'teams:["local:audio","unknown"]']) {
  const invalid = teamSelection(choices,bad);
  assert.equal(invalid.missing,true);
  assert.equal(choices.some(c=>invalid.includes(c.id)),false);
}
globalThis.window = {sessionStorage:{getItem: key=>key==="team"?focus:"teams:bad"}};
assert.equal(readTeamPreference("team"),focus);
assert.equal(readTeamPreference("invalid"),"");
console.log("PASS combined run-sheet team filters, session preferences and unavailable columns");

const { registerHooks } = await import("node:module");
const hook = registerHooks({
  resolve(specifier, context, next) {
    return next(specifier === "./service-exports" ? "./service-exports.ts" : specifier, context);
  }
});
const { agendaPdfRows } = await import("../src/print-agenda-view.ts");
hook.deregister();
const row = (...values) => ({ cells: values.map(innerText => ({ innerText, colSpan: 1, querySelectorAll: () => [] })) });
const cue = "Check the platform monitor before the reading.";
const long = Array(58).fill(cue).join(" ");
const header = row("Time","Duration","Item","Responsible","Audio","Video");
const sheet = agendaPdfRows({rows:[header,row("10:00","5 min","Reading","Sam",long,"Close shot")]}, "Team notes");
assert.equal(sheet.keepRows,true);
assert.equal(sheet.headings.length,5);
assert.equal(sheet.rows.filter(r=>r.cells[1]).length,1);
for (const {cells} of sheet.rows) {
  assert.equal(cells[0],"10:00");
  assert.equal(cells[2],"Reading");
  assert.equal(cells[3],"Sam");
}
assert.equal(sheet.rows.slice(0,-1).map(r=>r.cells[4].detail[0]).join(" "),long);
assert.deepEqual(sheet.rows.at(-1).cells[4],{main:"Video",detail:["Close shot"]});
assert.equal(agendaPdfRows({rows:[header,row("10:00","5 min","Reading","Sam",cue,"Cut")]}, "Notes").headings.length,6);
console.log("PASS long cues retain time, item, people and all sentences without duplicating duration");
