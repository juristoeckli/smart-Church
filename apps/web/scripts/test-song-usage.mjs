import assert from "node:assert/strict";
import { buildWorshipSongUsage, songUsageRows } from "../src/worship-song-usage.ts";
import { csvCell } from "../src/service-exports.ts";

const song = { id: "a", title: "Song", authors: "Writer", ccliNumber: "123", arrangements: [
  { id: "1", name: "Band" }, { id: "2", name: "Acoustic" },
] };
const event = { id: "first", title: "=Fixture", eventDate: "2026-03-01", startTime: "10:30", timePlan: [
  ...["1", "1", "2", "missing"].map(arrangementId => ({ songId: "a", arrangementId })),
  { songId: "b", songRestricted: true }, { songId: "c", isSectionHeading: true },
] };
const today = "2026-03-03";
const events = [event, event, { ...event, id: "later", eventDate: "2026-03-02", isAllDay: true },
  { ...event, id: "cancelled", cancelledAt: today }, { ...event, id: "today", eventDate: today }];
const history = buildWorshipSongUsage(events, today, 2);
assert.deepEqual([...history.keys()], ["a"]);
const rows = songUsageRows([song, { id: "b", title: "Unused" }], history);
assert.deepEqual(rows, [
  ["Song", "Writer", "123", 2, "2026-03-02", "", "=Fixture", "Band · Acoustic"],
  ["Song", "Writer", "123", 2, "2026-03-01", "10:30", "=Fixture", "Band · Acoustic"],
  ["Unused", "", "", 0, "", "", "", ""],
]);
assert.equal(csvCell(rows[0][6]), '"\'=Fixture"');
assert.deepEqual(buildWorshipSongUsage(events, today, { from: event.eventDate, to: event.eventDate }).get("a").map(item => item.id), ["first"]);
console.log("PASS song history, event counts, ranges, arrangement grouping, restrictions and CSV escaping");
