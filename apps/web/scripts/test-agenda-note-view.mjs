import assert from "node:assert/strict";
import { noteChoices, teamIds, teamSelection, readTeamPreference } from "../src/agenda-note-view.ts";

const choices = noteChoices([{key:"audio",label:"Audio"},{key:"band",label:"Band"}],["Audio","Video, main"]);
const focus = "teams:" + JSON.stringify(["local:audio","import:Video, main"]);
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
