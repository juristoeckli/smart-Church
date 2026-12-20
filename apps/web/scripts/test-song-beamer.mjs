import assert from "node:assert/strict";
import { songBeamerSchedule, songBeamerTextOnlySongs } from "../src/song-beamer-schedule.ts";
import { savedProjectionFiles } from "../src/worship-projection-files.ts";

const song = { id:"s", title:"Hymn", defaultArrangementId:"a", arrangements:[
  { id:"a", active:true, name:"Band" }, { id:"b", active:true, name:"Choir" },
] };
const plan = [
  {title:"Heading",isSectionHeading:true},
  {title:"Welcome"},
  {title:"Opening",songId:"s"},
  {title:"Repeat",songId:"s",arrangementId:"a"},
  {title:"Closing",songId:"s",arrangementId:"b"},
  {title:"Missing",songId:"s",arrangementUnavailable:true},
  {title:"Private",section:"Secret",songId:"s",songRestricted:true},
];
assert.deepEqual(songBeamerTextOnlySongs(plan,[song],false),["Opening","Repeat","Closing","Missing"]);
assert.doesNotMatch(songBeamerSchedule(plan,[song]),/FileName|Private|Secret/);
assert.deepEqual(songBeamerTextOnlySongs(plan.slice(0,4),[song],false),[]);
assert.deepEqual(songBeamerTextOnlySongs(plan,[song],true),["Missing"]);
const schedule = songBeamerSchedule(plan,[song],true);
assert.match(schedule,/Hymn - Band.sng/);
assert.match(schedule,/Hymn - Choir.sng/);
assert.doesNotMatch(schedule,/Private|Secret/);
const fetchBefore = globalThis.fetch;
try {
  const requests = [];
  globalThis.fetch = async url => { requests.push(url); return new Response("#Title=Hymn"); };
  const files = await savedProjectionFiles({timePlan:plan},[song],"dept","songbeamer",true,[new File(["#Title=Hymn"],"Hymn.sng")]);
  assert.deepEqual(files.map(file=>file.name),["Hymn.sng","Hymn - Band.sng","Hymn - Choir.sng"]);
  assert.equal(requests.length,2);
} finally { globalThis.fetch = fetchBefore; }
console.log("PASS SongBeamer repeated songs, filename collisions, unavailable arrangements and restricted cues");
