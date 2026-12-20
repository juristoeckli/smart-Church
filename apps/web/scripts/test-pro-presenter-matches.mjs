import assert from "node:assert/strict";
import { nativeArrangement, presentationMatches, presentationKey } from "../src/pro-presenter-matches.ts";

const song = {id:"a",title:"Hymn",defaultArrangementId:"1",arrangements:[
  {id:"1",name:"Band",active:true},{id:"2",name:"Choir",active:true},{id:"3",name:"Old",active:false},
]};
const open = {songId:"a"}, close = {songId:"a",arrangementId:"2"};
const hidden = {songId:"a",songRestricted:true};
const invalid = [{songId:"a",arrangementUnavailable:true},{songId:"a",arrangementId:"3"},{songId:"a",arrangementId:"4"}];
for (const extension of [".pro",".pro6"]) {
  const base = new File(["base"],"HYMN"+extension);
  const choir = new File(["choir"],"Hymn - Choir"+extension);
  const files = new Map([base,choir].map(file=>[presentationKey(file.name),file]));
  const plan = [open,close,hidden,...invalid];
  const matches = presentationMatches(plan,[song],files,extension);
  assert.equal(matches.get(open).file,base);
  assert.equal(matches.get(close).file,choir);
  assert.equal(matches.has(hidden),false);
  for (const entry of invalid) assert.equal(matches.get(entry).file,undefined);
  const duplicate = {songId:"b"};
  const ambiguous = presentationMatches([open,duplicate],[song,{...song,id:"b"}],files,extension);
  assert.equal(ambiguous.get(open).file,undefined);
  assert.equal(ambiguous.get(duplicate).file,undefined);
  files.delete(presentationKey(choir.name));
  const shared = presentationMatches(plan,[song],files,extension);
  assert.equal(shared.get(close).file,extension === ".pro" ? base : undefined);
  if (extension === ".pro") {
    const metadata = {selected:"a",arrangements:[{id:"a",name:"Band"}]};
    assert.equal(nativeArrangement(shared.get(close),true,metadata),null);
    assert.equal(nativeArrangement(shared.get(open),false,metadata).id,"a");
    assert.equal(nativeArrangement(shared.get(close),true,{arrangements:[]}),null);
    assert.equal(nativeArrangement(matches.get(close),true,metadata).id,"a");
    metadata.arrangements.push({id:"b",name:" CHOIR "});
    assert.equal(nativeArrangement(shared.get(close),true,metadata).id,"b");
    metadata.arrangements.push({id:"c",name:"Choir"});
    assert.equal(nativeArrangement(shared.get(close),true,metadata),null);
  }
}
console.log("PASS ProPresenter file matching, unavailable selections, restricted cues and duplicate titles");
