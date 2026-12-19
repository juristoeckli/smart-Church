import assert from "node:assert/strict";
import { collectAgendaSongs, availableSongArrangements } from "../src/worship-song-filters.ts";
const planned = collectAgendaSongs([
  { songId: "one", arrangementId: "normal" },
  { songId: "one", arrangementId: "acoustic" },
  { songId: "one", songRestricted: true },
  { songId: "two", songRestricted: true },
  { title: "Reading" },
]);
assert.deepEqual([...planned.keys()], ["one"]);
assert.deepEqual([...planned.get("one")], ["normal", "acoustic"]);
const song = { arrangements: ["normal", "acoustic", "other"].map(id => ({ id, active: id !== "acoustic" })) };
assert.deepEqual(availableSongArrangements(song, planned.get("one")).map(a => a.id), ["normal", "acoustic"]);
assert.deepEqual(availableSongArrangements(song).map(a => a.id), ["normal", "other"]);
console.log("PASS planned song variants and restricted item isolation");
