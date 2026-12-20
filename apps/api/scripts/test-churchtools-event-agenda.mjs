import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const hook = registerHooks({
  resolve(specifier, context, next) {
    try { return next(specifier, context); }
    catch (error) {
      if (error.code === "ERR_MODULE_NOT_FOUND" && specifier.startsWith(".") && specifier.endsWith(".js")) return next(specifier.slice(0, -3) + ".ts", context);
      throw error;
    }
  },
});
const { normalizeChurchToolsAgenda, resolveChurchToolsAgendaSongs } = await import("../src/modules/churchtools-sync/event-agenda.ts");
hook.deregister();
const fixture = { data: { items: [
  { type: "header", title: "Welcome", calculatedDuration: 300, duration: 300, startTimes: { 1: "2026-10-25T08:00:00Z" } },
  { type: "song", title: "", song: { title: "Morning Song", songId: 17, arrangementId: 19 }, duration: 61,
    start: "2026-10-25T06:00:00Z", startTimes: { 1: "2026-10-25T08:05:00Z", 2: "2026-10-26T08:05:00Z" },
    note: "<p>Opening line</p>", responsible: { persons: [{ service: "[Leader]" }, { service: "[Leader]" }] },
    serviceGroupNotes: [{ note: "visible to one source group" }] },
  { type: "text", title: "Hidden source item", start: "2026-10-25T08:08:00Z", startTimes: { 1: null } },
  { type: "text", title: "Prayer", duration: 15,
    responsible: { text: "<p>[Leader], [Band], and guest</p>", persons: [{ service: "[Leader]" }, { service: "[Band]" }] } },
  { type: "text", title: "Remaining announcements", responsible: { persons: [{ service: "[Leader]?" }] } },
  { type: "unknown", title: "Unknown future type" },
] } };
const agenda = normalizeChurchToolsAgenda(fixture, "1", "Europe/Zurich", ["Leader", "Band"]);
assert.equal(agenda.locked, false);
assert.equal(normalizeChurchToolsAgenda({ data: { items: [], isLocked: true } }, "1", "Europe/Zurich", []).locked, true);
assert.equal(normalizeChurchToolsAgenda({ data: { items: [], isLocked: false, isFinal: true } }, "1", "Europe/Zurich", []).locked, false);
assert.equal(normalizeChurchToolsAgenda({ data: { items: [], isFinal: true } }, "1", "Europe/Zurich", []).locked, true);
assert.deepEqual(agenda.items.map((item) => item.plan), [
  { title: "Welcome", isSectionHeading: true, sectionDurationSeconds: 300 },
  { title: "Morning Song", startTime: "09:05", durationMinutes: 2, notes: "Opening line", position: "Leader", responsiblePositions: ["Leader"] },
  { title: "Prayer", durationMinutes: 1, responsiblePositions: ["Leader", "Band"], responsibilityText: "<p>[Leader], [Band], and guest</p>" },
  { title: "Remaining announcements", position: "Leader", responsiblePositions: ["Leader"] },
]);
assert.deepEqual([agenda.items[1].sourceSongId, agenda.items[1].sourceArrangementId], ["17", "19"]);
assert.equal(agenda.hidden, 1);
assert.equal(agenda.unsupported, 1);
assert.deepEqual(agenda.unmappedFields, ["agenda.serviceGroupNotes"]);
assert.doesNotMatch(JSON.stringify(agenda), /visible to one source group|Hidden source item/);
assert.throws(() => normalizeChurchToolsAgenda({ data: [] }, "1", "Europe/Zurich", []), /invalid event agenda/);
assert.deepEqual(normalizeChurchToolsAgenda({ data: { items: [] } }, "1", "Europe/Zurich", []).items, []);

const sectionSource = (items, eventStartPosition = 0) =>
  normalizeChurchToolsAgenda({ data: { items, eventStartPosition } }, "1", "Europe/Zurich", []);
const header = (title, fields = {}) => ({ type: "header", title, ...fields });
const speech = (title, fields = {}) => ({ type: "text", title, ...fields });
const start = "2026-10-25T08:00:00Z";
const heading = sectionSource([
  speech("Preparation"),
  header("Gathering", { startTimes: { 1: start }, duration: 0 }),
  { type: "song", song: { title: "Morning Song", songId: 17, arrangementId: 19 }, startTimes: { 1: start } },
  header("Hidden heading", { startTimes: { 1: null } }),
  speech("Welcome", { startTimes: { 1: "2026-10-25T08:05:00Z" } }),
  header("Blessing"),
  speech("Closing prayer"),
]);
assert.deepEqual(heading.items.map(({ plan: { timing, ...plan } }) => plan), [
  { title: "Preparation" },
  { title: "Gathering", isSectionHeading: true },
  { title: "Morning Song", startTime: "09:00" },
  { title: "Welcome", startTime: "09:05" },
  { title: "Blessing", isSectionHeading: true },
  { title: "Closing prayer" },
]);
assert.deepEqual([heading.items[2].sourceSongId, heading.items[2].sourceArrangementId], ["17", "19"]);
assert.equal(heading.hidden, 1);
assert.deepEqual(heading.unmappedFields, []);

const repeated = sectionSource([
  header("Empty"), header("Reading"), speech("First reading"), header("Reading"), speech("Second reading"),
  header("Standalone", { note: "<p>Unsupported heading note</p>", duration: 91 }), speech("More"),
  header("L".repeat(81)), speech("Long heading item"), header("No following item", { duration: 86_401 }),
]);
assert.deepEqual(repeated.items.map(({ plan: { timing, ...plan } }) => plan), [
  { title: "Empty", isSectionHeading: true },
  { title: "Reading", isSectionHeading: true }, { title: "First reading" },
  { title: "Reading", isSectionHeading: true }, { title: "Second reading" },
  { title: "Standalone", isSectionHeading: true, sectionDurationSeconds: 91 }, { title: "More" },
  { title: "L".repeat(81), isSectionHeading: true }, { title: "Long heading item" }, { title: "No following item", isSectionHeading: true },
]);
assert.deepEqual(repeated.unmappedFields, ["agenda.headingContent", "agenda.duration"]);
assert.deepEqual(sectionSource([
  header("Before start"), speech("Soundcheck"), speech("Opening"), header("Closing"), speech("Prayer"),
], 2).items.map(({ plan }) => plan), [
  { title: "Before start", isSectionHeading: true, timing: "before-service" }, { title: "Soundcheck", timing: "before-service" },
  { title: "Opening", timing: "service" }, { title: "Closing", isSectionHeading: true, timing: "service" }, { title: "Prayer", timing: "service" },
]);
assert.deepEqual(sectionSource([
  header("Before start"), speech("Opening"), header("Empty"), { type: "new_item" }, speech("Other"),
], 1).items.map(({ plan }) => plan), [
  { title: "Before start", isSectionHeading: true, timing: "before-service" }, { title: "Opening", timing: "service" },
  { title: "Empty", isSectionHeading: true, timing: "service" }, { title: "Other", timing: "service" },
]);

assert.ok(heading.items.every(({ plan }) => plan.timing === "service"));
const timingItems = [
  header("Soundcheck", { duration: 0, isBeforeEvent: true, startTimes: { 1: "2026-10-24T21:55:00Z" } }),
  speech("Mic check", { duration: 600, isBeforeEvent: true, startTimes: { 1: "2026-10-24T21:55:00Z" } }),
  speech("Hidden prep", { duration: 600, isBeforeEvent: true, startTimes: { 1: null } }),
  speech("Opening", { isBeforeEvent: false, startTimes: { 1: "2026-10-24T22:05:00Z" } }),
];
const midnight = normalizeChurchToolsAgenda({ data: { items: timingItems, eventStartPosition: 3 } }, "1", "Europe/Zurich", [], { date: "2026-10-25", time: "00:05" });
assert.deepEqual(midnight.items.map(({ plan }) => plan), [
  { title: "Soundcheck", isSectionHeading: true, timing: "before-service" },
  { title: "Mic check", durationMinutes: 10, timing: "before-service", startTime: "23:55", sourceOffsetMinutes: -10 },
  { title: "Opening", timing: "service", startTime: "00:05", sourceOffsetMinutes: 0 },
]);
assert.equal(midnight.hidden, 1);
const inferredBoundary = normalizeChurchToolsAgenda({ data: { items: timingItems } }, "1", "Europe/Zurich", [], { date: "2026-10-25", time: "00:05" });
assert.deepEqual(inferredBoundary.items, midnight.items);
const conflictingBoundary = sectionSource(timingItems, 1);
assert.ok(conflictingBoundary.unmappedFields.includes("agenda.eventStartPosition"));
assert.ok(conflictingBoundary.items.every(({ plan }) => plan.timing === undefined && plan.sourceOffsetMinutes === undefined));

const responsibilityOnly = normalizeChurchToolsAgenda({ data: { items: [
  { type: "text", title: "Unassigned roles", responsible: { text: "[Band]; [Leader]" } },
  { type: "text", title: "Unknown role", responsible: { text: "[Missing]" } },
  { type: "text", title: "Free text", responsible: { text: "Guest\n  speaker " + "x".repeat(1000) } },
] } }, "1", "Europe/Zurich", ["Leader", "Band"]);
assert.deepEqual(responsibilityOnly.items[0].plan, { title: "Unassigned roles", responsiblePositions: ["Band", "Leader"] });
assert.equal(responsibilityOnly.items[1].plan.responsibilityText, "[Missing]");
assert.equal(responsibilityOnly.items[2].plan.responsibilityText.length, 1000);
assert.ok(responsibilityOnly.items[2].plan.responsibilityText.startsWith("Guest\n  speaker "));
assert.deepEqual(responsibilityOnly.unmappedFields, ["agenda.responsible"]);

const plainServices = normalizeChurchToolsAgenda({ data: { items: [
  { type: "text", title: "Music", responsible: { persons: [{ service: " band " }, { service: "[Band]" }, { service: "Ton" }] } },
  { type: "text", title: "Talk", responsible: { persons: [{ service: "U\u0308bersetzung" }] } },
  { type: "text", title: "Free text", responsible: { text: "Band" } },
] } }, "1", "Europe/Zurich", ["Band", "Ton", "Übersetzung"]);
assert.deepEqual(plainServices.items.map(row => row.plan), [
  { title: "Music", responsiblePositions: ["Band", "Ton"] },
  { title: "Talk", position: "Übersetzung", responsiblePositions: ["Übersetzung"] },
  { title: "Free text", responsibilityText: "Band" },
]);
assert.deepEqual(plainServices.unmappedFields, []);
const ambiguousServices = normalizeChurchToolsAgenda({ data: { items: [
  { type: "text", title: "Talk", responsible: { persons: [{ service: "audio" }, { service: "Band leader" }, { service: "[Band" }] } },
] } }, "1", "Europe/Zurich", ["Audio", "AUDIO", "Band"]);
assert.deepEqual(ambiguousServices.items[0].plan, { title: "Talk" });
assert.deepEqual(ambiguousServices.unmappedFields, ["agenda.responsible"]);

const restrictedAgenda = normalizeChurchToolsAgenda({ data: { id: 52, items: [
  { id: 1, type: "text", title: "Visible", serviceGroupNotes: [
    { serviceGroupId: 14, note: "  Run monitor check\n" },
    { serviceGroupId: 15, note: "duplicate first note" },
    { serviceGroupId: 15, note: "duplicate second note" },
    { serviceGroupId: "17", note: "invalid group ID" },
    { serviceGroupId: 18, note: "x".repeat(4001) },
  ] },
  { id: 2, type: "text", title: "Hidden", startTimes: { 1: null }, serviceGroupNotes: [{ serviceGroupId: 14, note: "hidden note" }] },
  { id: 3, type: "text", title: "Ambiguous", serviceGroupNotes: [{ serviceGroupId: 14, note: "ambiguous note" }] },
  { id: 3, type: "text", title: "Hidden duplicate item", startTimes: { 1: null } },
  { id: 4, type: "text", title: "Visible footer", serviceGroupNotes: [{ serviceGroupId: 19, note: "Footer note" }] },
  { id: 5, type: "header", title: "Explicit section", serviceGroupNotes: [{ serviceGroupId: 14, note: "heading note omitted" }] },
  { id: 6, type: "text", title: "No notes" },
] } }, "1", "Europe/Zurich", []);
assert.deepEqual(restrictedAgenda.groupNotes, [
  { sourceAgendaId: "52", sourceItemId: "1", sourceGroupId: "14", note: "  Run monitor check\n", planIndex: 0 },
  { sourceAgendaId: "52", sourceItemId: "4", sourceGroupId: "19", note: "Footer note", planIndex: 2 },
]);
assert.deepEqual(restrictedAgenda.sourceItemIds, [
  { sourceAgendaId: "52", sourceItemId: "1", planIndex: 0 },
  { sourceAgendaId: "52", sourceItemId: "4", planIndex: 2 },
  { sourceAgendaId: "52", sourceItemId: "5", planIndex: 3 },
  { sourceAgendaId: "52", sourceItemId: "6", planIndex: 4 },
]);
assert.equal(restrictedAgenda.groupNotesSkipped, 6);
assert.deepEqual(restrictedAgenda.unmappedFields, ["agenda.serviceGroupNotes"]);
assert.doesNotMatch(JSON.stringify(restrictedAgenda.items), /monitor check|Footer note|hidden note|ambiguous note|heading note omitted/);
assert.deepEqual(agenda.groupNotes, []);

const location = "location";
const base = "https://catalog.church.tools";
const songKey = base + "#17";
const arrangementKey = songKey + "/19";
const database = (arrangementSongId) => ({ query: async (sql, args) => {
  assert.equal(args[0], location);
  if (sql.includes("area='song'")) {
    assert.deepEqual(args[1], [songKey]);
    return { rows: [{ source_id: songKey, id: "local-song", title: "Catalog title" }] };
  }
  assert.deepEqual(args[1], [arrangementKey]);
  return { rows: [{ source_id: arrangementKey, id: "local-arrangement", song_id: arrangementSongId }] };
} });
const nameless = sectionSource([
  { type: "song", song: { songId: 17, arrangementId: 19 }, duration: 120, startTimes: { 1: start } },
  { type: "song", song: { songId: 17 }, startTimes: { 1: null } },
  { type: "song", title: "Song", song: { songId: 17 } },
]);
assert.equal(nameless.hidden, 1);
const linked = await resolveChurchToolsAgendaSongs(database("local-song"), location, base, nameless.items);
assert.deepEqual(linked.map(item => item.title), ["Catalog title", "Song"]);
assert.equal(linked[0].startTime, "09:00");
assert.equal(linked[0].durationMinutes, 2);
assert.equal(linked[0].arrangementId, "local-arrangement");
assert.ok(!("needsCatalogTitle" in linked[0]));
const absent = await resolveChurchToolsAgendaSongs({ query: async () => ({ rows: [] }) }, location, base, nameless.items);
assert.equal(absent[0].title, "Song");
assert.equal(absent[0].songId, undefined);
const resolved = await resolveChurchToolsAgendaSongs(database("local-song"), location, base, agenda.items);
assert.equal(resolved[1].songId, "local-song");
assert.equal(resolved[1].arrangementId, "local-arrangement");
assert.ok(!("sourceSongId" in resolved[1]));
const foreign = await resolveChurchToolsAgendaSongs(database("unrelated-song"), location, base, agenda.items);
assert.equal(foreign[1].songId, "local-song");
assert.equal(foreign[1].arrangementId, undefined);
assert.equal(foreign[1].arrangementUnavailable, true);
assert.equal(resolved[1].arrangementUnavailable, undefined);
const unresolved = await resolveChurchToolsAgendaSongs({ query: async () => ({ rows: [] }) }, location, base, agenda.items);
assert.deepEqual(unresolved, agenda.items.map((item) => item.plan));
console.log("ChurchTools agenda timing, visibility, responsibility, and link tests passed.");
