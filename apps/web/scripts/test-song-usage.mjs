import assert from "node:assert/strict";
import { songTemplateIndex, affectedSongTemplates, buildWorshipSongUsage, matchingArrangementUsage, songOccurrenceRows, songUsageRows } from "../src/worship-song-usage.ts";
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
assert.deepEqual(history.get("a")[0].cues.map(cue => cue.index), [0, 1, 2, 3]);
const bandOnly = matchingArrangementUsage(history, new Map([["a", new Set(["1"])]]));
assert.deepEqual(bandOnly.get("a").map(event => event.cues.map(cue => cue.index)), [[0, 1], [0, 1]]);
assert.deepEqual(songOccurrenceRows([song], bandOnly).map(row => [row[3], row[7], row[8]]),
  [[2, "Band", 1], [2, "Band", 2], [2, "Band", 1], [2, "Band", 2]]);
const rows = songUsageRows([song, { id: "b", title: "Unused" }], history);
assert.deepEqual(rows, [
  ["Song", "Writer", "123", 2, "2026-03-02", "", "=Fixture", "Band · Acoustic"],
  ["Song", "Writer", "123", 2, "2026-03-01", "10:30", "=Fixture", "Band · Acoustic"],
  ["Unused", "", "", 0, "", "", "", ""],
]);
assert.equal(csvCell(rows[0][6]), '"\'=Fixture"');
assert.deepEqual(buildWorshipSongUsage(events, today, { from: event.eventDate, to: event.eventDate }).get("a").map(item => item.id), ["first"]);
const future = [
  ...events, { ...event, id: "early", eventDate: today, startTime: "07:00" },
  { ...event, id: "last", eventDate: "2026-04-01" },
  { ...event, id: "outside", eventDate: "2026-04-02" },
  { ...event, id: "cancelledFuture", cancelledAt: today, eventDate: "2026-03-04" },
];
const combined = buildWorshipSongUsage(future, today, { from: "2026-03-02", to: "2026-04-01", includeUpcoming: true });
assert.deepEqual(combined.get("a").map(row => row.id), ["last", "today", "early", "later"]);
assert.deepEqual(songUsageRows([song], combined).map(row => row.slice(3, 5)), [
  [4, "2026-04-01"], [4, today], [4, today], [4, "2026-03-02"],
]);
assert.deepEqual(buildWorshipSongUsage(future, today, { from: "2026-04-02", includeUpcoming: true }).get("a").map(row => row.id), ["outside"]);
const planned = buildWorshipSongUsage([
  { ...event, id: "past", timePlan: [{ songId: "a" }] },
  { ...event, id: "implicit", eventDate: today, timePlan: [{ songId: "a" }, { songId: "a", arrangementId: "2" }] },
  { ...event, id: "future", eventDate: "2026-03-04", timePlan: [{ songId: "a" }] },
  { ...event, id: "lost", eventDate: today, timePlan: [{ songId: "a", arrangementUnavailable: true }] },
  { ...event, id: "explicit", eventDate: today, timePlan: [{ songId: "a", arrangementId: "1" }] },
], today, { includeUpcoming: true }, false, new Map([["a", "2"]]));
const selectionEvents = [
  { ...event, id: "history", timePlan: [{ songId: "a" }] },
  { ...event, id: "explicit", eventDate: today, timePlan: [{ songId: "a", arrangementId: "2" }] },
  { ...event, id: "implicit", eventDate: today, timePlan: [{ songId: "a" }, { songId: "a" }, { songId: "a", arrangementId: "1" }] },
  { ...event, id: "missing", eventDate: today, timePlan: [{ songId: "a", arrangementUnavailable: true }, { songId: "a", arrangementId: "1" }] },
  { ...event, id: "hidden", eventDate: today, timePlan: [{ songId: "a", songRestricted: true, arrangementUnavailable: true }] },
];
const selectedUsage = mode => buildWorshipSongUsage(selectionEvents, today, { includeUpcoming: true }, false, new Map([["a", "2"]]), mode);
assert.deepEqual(selectedUsage("default").get("a").map(row => [row.id, row.arrangements]), [["implicit", ["2"]]]);
assert.deepEqual(selectedUsage("unavailable").get("a").map(row => [row.id, row.arrangements]), [["missing", [undefined]]]);
assert.equal(buildWorshipSongUsage(selectionEvents, today, null, true, new Map(), "default").size, 0);
const template = { id: "plan", name: "Weekly", active: true, items: [
  { songId: "a", isSectionHeading: true }, { songId: "a", title: "Opening" },
  { songId: "a", arrangementId: "1", title: "Finale" }, { songId: "a", arrangementUnavailable: true },
  { songId: "a", songRestricted: true }, { songId: "b" }, { songId: "a", arrangementId: "2" },
] };
const references = songTemplateIndex([template, { ...template, active: false }]);
assert.deepEqual(references.get("a").map(entry => entry.indices), [[1, 2, 3, 6]]);
assert.deepEqual(references.get("b")[0].indices, [5]);
const affected = (changed, ids) => affectedSongTemplates([template, { ...template, active: false }], "a", changed, new Set(ids));
assert.deepEqual(affected(true, []).map(plan => plan.items.map(item => item.number)), [[2]]);
assert.deepEqual(affected(false, ["1"]).map(plan => plan.items.map(item => item.number)), [[3]]);
assert.deepEqual(affected(true, ["1"]).map(plan => plan.items.map(item => item.number)), [[2, 3]]);
assert.deepEqual(affected(false, []), []);
const matchingDefault = matchingArrangementUsage(planned, new Map([["a", new Set(["2"])]]));
assert.deepEqual(matchingDefault.get("a").map(item => item.id), ["future", "implicit"]);
assert.deepEqual(songUsageRows([song], matchingDefault).map(row => row[7]), ["Acoustic", "Acoustic"]);
assert.deepEqual(planned.get("a").find(item => item.id === "implicit").arrangements, ["2"]);
assert.deepEqual(planned.get("a").find(item => item.id === "explicit").arrangements, ["1"]);
assert.equal(planned.get("a").length, 5);
const mixed = buildWorshipSongUsage([...events,
  { ...event, id: "unknown", timePlan: [{ songId: "a" }] },
  { ...event, id: "band", timePlan: [{ songId: "a", arrangementId: "1" }] },
], today, null);
const exact = matchingArrangementUsage(mixed, new Map([["a", new Set(["2"])]]));
assert.deepEqual(exact.get("a").map(row => row.id), ["later", "first"]);
assert.deepEqual(songUsageRows([song], exact).map(row => [row[3], row[7]]), [[2, "Acoustic"], [2, "Acoustic"]]);
assert.equal(matchingArrangementUsage(mixed, new Map([["a", new Set(["3"])]])).has("a"), false);
assert.equal(mixed.get("a").find(row => row.id === "first").arrangements.length, 3);
const upcoming = period => buildWorshipSongUsage(future, today, period, true).get("a")?.map(row => row.id);
assert.deepEqual(upcoming(30), ["early", "today", "last"]);
assert.deepEqual(upcoming(null), ["early", "today", "last", "outside"]);
assert.deepEqual(upcoming({ from: "2026-04-01", to: "2026-04-01" }), ["last"]);
assert.equal(upcoming({ to: "2026-03-02" }), undefined);
console.log("PASS upcoming periods, today ordering and cancelled events");
console.log("PASS song history, event counts, ranges, arrangement grouping, restrictions and CSV escaping");
